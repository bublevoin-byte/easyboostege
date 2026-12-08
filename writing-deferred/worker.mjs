import { digestText } from './identity.mjs';
import { classifyDeferredCreateFailure } from '../ai/xai-deferred-client.mjs';
const fail = code => Object.assign(new Error(code), { code });
export function createWritingDeferredSlice({ enabled = false, drainExisting = false, repository, transport, parseReview, responseSnapshot,
  prepareRepair,acquirePermit,allowRetrieval=true,attemptClaimHooksWired = false, pollDelayMs = 1000 }) {
  if(typeof enabled!=='boolean'||typeof drainExisting!=='boolean'||typeof allowRetrieval!=='boolean')throw fail('WRITING_DEFERRED_CONFIGURATION_INVALID');
  if (!enabled && !drainExisting) return { enabled: false, worker: null };
  if (repository?.kind !== 'postgresql') throw fail('WRITING_DEFERRED_STORAGE_UNSUPPORTED');
  if (enabled && (!attemptClaimHooksWired||typeof prepareRepair!=='function')) throw fail('WRITING_DEFERRED_INTEGRATION_INCOMPLETE');
  return { enabled, worker: new WritingDeferredWorker({ repository, transport, parseReview, responseSnapshot,prepareRepair,acquirePermit,allowRetrieval,pollDelayMs, allowNewDispatch: enabled }) };
}
export class WritingDeferredWorker {
  constructor({ repository, transport, parseReview, responseSnapshot,prepareRepair,acquirePermit,allowRetrieval=true,pollDelayMs = 1000, allowNewDispatch = true }) {
    if (repository?.kind !== 'postgresql' || !transport?.create || !transport?.retrieve
      || typeof parseReview !== 'function' || typeof responseSnapshot !== 'function' || typeof acquirePermit !== 'function'
      || typeof repository.listKnownPendingPhases !== 'function'
      || typeof allowNewDispatch !== 'boolean' || typeof allowRetrieval !== 'boolean'
      ||!Number.isInteger(pollDelayMs)||pollDelayMs<0||pollDelayMs>60000) throw fail('WRITING_DEFERRED_WORKER_INVALID');
    Object.assign(this, { repository, transport, parseReview, responseSnapshot,prepareRepair,acquirePermit,allowRetrieval,pollDelayMs, allowNewDispatch }); this.running = false;
    this.permits = new Map();
    this.started=false;this.timer=null;this.inFlight=null;
  }
  start({intervalMs=1000,onResult=()=>{},onError=()=>{}}={}) {
    if(!Number.isInteger(intervalMs)||intervalMs<1||intervalMs>60000
      ||typeof onResult!=='function'||typeof onError!=='function')throw fail('WRITING_DEFERRED_LIFECYCLE_INVALID');
    if(this.started)return {started:false};this.started=true;
    const tick=async()=>{
      if(!this.started)return;
      try{const result=await this.runOnce();try{onResult(result);}catch{/* observer cannot change durable work */}}
      catch(error){try{onError({code:/^[A-Z_]{1,80}$/u.test(error?.code??'')?error.code:'WRITING_DEFERRED_WORKER_FAILED'});}catch{/* fail-open observer */}}
      if(this.started){this.timer=setTimeout(tick,intervalMs);this.timer.unref?.();}
    };
    this.timer=setTimeout(tick,0);this.timer.unref?.();return {started:true};
  }
  async stop() {
    this.allowNewDispatch = false;
    this.started=false;if(this.timer!==null)clearTimeout(this.timer);this.timer=null;
    if(this.inFlight)await this.inFlight.catch(()=>{});
    return {stopped:true};
  }
  async restoreKnownPermits(limit) {
    if (!Number.isInteger(limit) || limit < 1 || this.started || this.running || this.permits.size) {
      throw fail('WRITING_DEFERRED_RESTORE_INVALID');
    }
    await this.repository.recoverExpiredIntents();
    const known = (await this.repository.listKnownPendingPhases()).filter(phase => phase.state !== 'raw_saved');
    if (known.length > limit) throw fail('WRITING_DEFERRED_RESTORE_CAPACITY_EXCEEDED');
    try {
      for (const phase of known) {
        const permit = await this.acquirePermit({ wait: false });
        if (!permit || typeof permit.release !== 'function') throw fail('WRITING_DEFERRED_RESTORE_CAPACITY_EXCEEDED');
        this.permits.set(phase.id, permit);
      }
    } catch (error) {
      for (const permit of this.permits.values()) permit.release();
      this.permits.clear(); throw error;
    }
    return { restored: this.permits.size };
  }
  releasePermit(id) { this.permits.get(id)?.release(); this.permits.delete(id); }
  async reconcilePermits() {
    const known = await this.repository.listKnownPendingPhases();
    const active = new Set(known.filter(phase => phase.state !== 'raw_saved').map(phase => phase.id));
    for (const id of this.permits.keys()) if (!active.has(id)) this.releasePermit(id);
  }
  async parse(phase) {
    // This is the EXISTING version-bound Writing parser supplied by the caller, not a new grader.
    if (!phase.raw_result || digestText(phase.raw_result) !== phase.raw_result_sha256) throw fail('WRITING_DEFERRED_RAW_INVALID');
    let review;
    try {
      const envelope = JSON.parse(phase.raw_result), content = envelope?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw fail('AI_RESPONSE_INVALID_JSON');
      review = await this.parseReview(content, phase.input_snapshot, phase.prompt_version);
    } catch (error) {
      const invalid = await this.repository.parseInvalid(phase.id, phase.raw_result_sha256, phase.lease_token, error?.message);
      return { kind: invalid.kind, state: 'parse_invalid',phaseId:phase.id,phase:invalid.phase,
        repairOrchestrationRequired: true };
    }
    const snapshot = await this.responseSnapshot(review, phase);
    const completed = await this.repository.complete(phase.id, phase.raw_result_sha256, phase.lease_token, review, snapshot);
    return { kind: completed.kind, state: completed.phase?.state,
      completed: completed.kind === 'confirmed' && completed.phase?.state === 'completed',
      needsReconciliation: completed.phase?.state === 'reconciliation' };
  }
  async runOnce() {
    if (this.running) return { busy: true }; this.running = true;
    this.inFlight=this.executeOnce();
    try{return await this.inFlight;}finally{this.running=false;this.inFlight=null;}
  }
  async executeOnce() {
      await this.repository.recoverExpiredIntents();
      await this.reconcilePermits();
      // Poll/local settlement gets first choice. A queued request never holds a durable
      // dispatch intent while waiting for the ordinary provider process gate.
      let spare = null;
      let claim = await this.repository.claimNextWork({ allowNewDispatch: false,
        cancelUndispatched: !this.allowNewDispatch, allowRetrieval: this.allowRetrieval });
      if (claim.kind === 'confirmed' && !claim.phase && this.allowNewDispatch) {
        spare = await this.acquirePermit({ wait: false });
        if (!spare) return { kind: 'confirmed', limited: true };
        if (!this.allowNewDispatch) { spare.release(); return { kind: 'confirmed', idle: true }; }
        try { claim = await this.repository.claimNextWork({ allowNewDispatch: true, allowRetrieval: this.allowRetrieval }); }
        catch (error) { spare.release(); throw error; }
      }
      if (claim.action !== 'dispatch' && spare) { spare.release(); spare = null; }
      if (claim.action === 'dispatch' && claim.phase && spare) this.permits.set(claim.phase.id, spare);
      if (claim.kind !== 'confirmed' || !claim.phase) return { kind: claim.kind, idle: !claim.phase };
      const phase = claim.phase;
      if(claim.action==='terminal')return {kind:claim.kind,state:phase.state,errorCode:phase.error_code,phaseId:phase.id};
      if(claim.action==='invalid') {
        if(phase.phase==='repair') {
          const failed=await this.repository.failInvalid(phase.id,phase.lease_token,phase.parser_error_code);
          return {kind:failed.kind,state:failed.phase?.state,errorCode:failed.phase?.error_code,phaseId:phase.id};
        }
        if(!this.allowNewDispatch||typeof this.prepareRepair!=='function') {
          const failed=await this.repository.failInvalid(phase.id,phase.lease_token,phase.parser_error_code);
          return {kind:failed.kind,state:failed.phase?.state,errorCode:failed.phase?.error_code,phaseId:phase.id};
        }
        let body;
        try { body=await this.prepareRepair(phase); }
        catch(error) {
          // The raw was already consumed and saved. A malformed envelope/request cannot
          // be repaired; retrying this local construction forever cannot produce a grade.
          const code=/^AI_RESPONSE_[A-Z_]{1,64}$/u.test(error?.code??'')?error.code:'AI_RESPONSE_INVALID_SCHEMA';
          const failed=await this.repository.failInvalid(phase.id,phase.lease_token,code);
          return {kind:failed.kind,state:failed.phase?.state,errorCode:failed.phase?.error_code,phaseId:phase.id};
        }
        try {
          const queued=await this.repository.enqueue({username:phase.username,attemptId:phase.attempt_id,phase:'repair',requestBody:body});
          return {kind:queued.kind,state:queued.phase?.state,phaseId:queued.phase?.id,repairQueued:queued.kind==='confirmed'};
        } catch(error) {
          if(!['SUBSCRIPTION_REQUIRED','PRIVACY_CONSENT_REQUIRED','AI_BUDGET_EXHAUSTED','RATE_LIMITED'].includes(error?.code))throw error;
          const failed=await this.repository.failInvalid(phase.id,phase.lease_token,error.code);
          return {kind:failed.kind,state:failed.phase?.state,errorCode:failed.phase?.error_code,phaseId:phase.id};
        }
      }
      if (claim.action === 'parse') return await this.parse(phase);
      if (claim.action === 'dispatch') {
        try {
          const accepted = await this.transport.create(JSON.parse(phase.request_body), phase.provider_idempotency_key);
          if (accepted.kind !== 'accepted') throw fail('DEFERRED_ACK_INVALID');
          const saved = await this.repository.accept(phase.id, phase.dispatch_token, accepted.requestId);
          if (saved.kind !== 'confirmed' && saved.kind !== 'deleted') {
            await this.repository.markAmbiguous(phase.id, phase.dispatch_token, 'dispatch');
          }
          await this.reconcilePermits();
          return { kind: saved.kind, state: saved.phase?.state };
        } catch (error) {
          // A budget slot plus durable intent is never permission to repost after an ACK loss.
          const rejection = classifyDeferredCreateFailure(error);
          const saved = rejection
            ? await this.repository.failDispatch(phase.id, phase.dispatch_token, error)
            : await this.repository.markAmbiguous(phase.id, phase.dispatch_token, 'dispatch');
          await this.reconcilePermits();
          return { kind: saved.kind, state: saved.phase?.state, errorCode: rejection?.code ?? error?.code ?? 'DEFERRED_TRANSPORT_LOST' };
        }
      }
      if (!this.permits.has(phase.id)) {
        const permit = await this.acquirePermit({ wait: false });
        if (!permit) return { kind: 'confirmed', limited: true };
        this.permits.set(phase.id, permit);
      }
      const intent = await this.repository.beginRetrieval(phase.id, phase.lease_token);
      if (intent.kind !== 'confirmed' || !intent.phase) return { kind: intent.kind };
      const retrieving = intent.phase;
      try {
        const result = await this.transport.retrieve(retrieving.provider_request_id);
        if (result.kind === 'pending') {
          const pending = await this.repository.pending(phase.id, retrieving.retrieval_token, this.pollDelayMs);
          return { kind: pending.kind, state: pending.phase?.state };
        }
        if (result.kind !== 'completed' || typeof result.raw !== 'string') throw fail('DEFERRED_RESPONSE_INVALID');
        const raw = await this.repository.saveRaw(phase.id, retrieving.retrieval_token, result.raw);
        if (raw.kind === 'unknown') await this.repository.markAmbiguous(phase.id, retrieving.retrieval_token, 'retrieve');
        await this.reconcilePermits();
        // Parsing is a separately claimed local phase. Restart cannot invoke another GET here.
        return { kind: raw.kind, state: raw.phase?.state, localParsePending: raw.kind === 'confirmed' };
      } catch (error) {
        const saved = await this.repository.markAmbiguous(phase.id, retrieving.retrieval_token, 'retrieve');
        await this.reconcilePermits();
        return { kind: saved.kind, state: saved.phase?.state, errorCode: error?.code ?? 'DEFERRED_TRANSPORT_LOST' };
      }
  }
}
