import { randomUUID } from 'node:crypto';
import { digestText, writingProviderIdempotencyKey, writingProviderClaimId } from './identity.mjs';
import { classifyDeferredCreateFailure } from '../ai/xai-deferred-client.mjs';
const fail = code => Object.assign(new Error(code), { code });
const live = ['dispatching','accepted','retrieving','raw_saved','parse_invalid','dispatch_ambiguous','retrieval_ambiguous','expired'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
const preDispatchFailure=new Set(['SUBSCRIPTION_REQUIRED','PRIVACY_CONSENT_REQUIRED','AI_BUDGET_EXHAUSTED','RATE_LIMITED','WRITING_PENDING_LIMIT_REACHED','WRITING_DEFERRED_DISABLED']);
const failureCode=code=>preDispatchFailure.has(code)||/^AI_RESPONSE_[A-Z_]{1,64}$/u.test(code)?code:'AI_RESPONSE_INVALID_SCHEMA';
const canonical = value => Array.isArray(value) ? '['+value.map(canonical).join(',')+']'
  : value && typeof value==='object' ? '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}' : JSON.stringify(value);
export class PostgresWritingDeferredStore {
  constructor({ pool, consentPolicyVersion, requestsPerHour, dailyLimit, maxPending = 4, leaseMs = 30000, faults = null }) {
    if (!pool?.connect || !pool?.query || !consentPolicyVersion || !Number.isInteger(requestsPerHour) || requestsPerHour < 1
      || !Number.isInteger(dailyLimit) || dailyLimit < 1 || !Number.isInteger(maxPending) || maxPending < 1
      || !Number.isInteger(leaseMs)||leaseMs<1||leaseMs>90000) throw fail('WRITING_DEFERRED_STORE_INVALID');
    Object.assign(this, { pool, consentPolicyVersion, requestsPerHour, dailyLimit, maxPending, leaseMs, faults });
    this.kind = 'postgresql';
  }
  async getPhase(id) { return (await this.pool.query('SELECT * FROM writing_deferred_provider_phases WHERE id=$1', [id])).rows[0] ?? null; }
  async listKnownPendingPhases() {
    return(await this.pool.query(`SELECT * FROM writing_deferred_provider_phases
      WHERE state IN ('dispatching','accepted','retrieving','raw_saved') ORDER BY id`)).rows;
  }
  async phaseByAttempt(username, attemptId, phase = 'primary') {
    return (await this.pool.query('SELECT * FROM writing_deferred_provider_phases WHERE username=$1 AND attempt_id=$2 AND phase=$3', [username, attemptId, phase])).rows[0] ?? null;
  }
  async tx(label, action, confirm) {
    const client = await this.pool.connect(); let committing = false, result, released = false;
    try {
      await client.query('BEGIN'); result = await action(client); committing = true;
      await client.query('COMMIT'); if (this.faults?.afterCommit) await this.faults.afterCommit(label, result);
      return result?.deleted ? { kind: 'deleted' } : { kind: 'confirmed', ...result };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* COMMIT may already have applied */ }
      if (!committing || !confirm) throw error;
      client.release(error); released = true; // Confirmation must use a fresh connection, even with pool.max=1.
      try { return await confirm(result); } catch { return { kind: 'unknown' }; }
    } finally { if (!released) client.release(); }
  }
  async lockAttempt(client, username, attemptId) {
    const owner = (await client.query('SELECT username,subscription_until FROM users WHERE username=$1 FOR UPDATE', [username])).rows[0];
    if (!owner) return null;
    const attempt = (await client.query('SELECT * FROM writing_attempts WHERE username=$1 AND id=$2 FOR UPDATE', [username, attemptId])).rows[0];
    return attempt ? { owner, attempt } : null;
  }
  async lockPhase(client, id) {
    const identity = (await client.query('SELECT username,attempt_id FROM writing_deferred_provider_phases WHERE id=$1', [id])).rows[0];
    if (!identity) return null;
    const locked = await this.lockAttempt(client, identity.username, identity.attempt_id); if (!locked) return null;
    const phase = (await client.query('SELECT * FROM writing_deferred_provider_phases WHERE id=$1 FOR UPDATE', [id])).rows[0];
    return phase ? { ...locked, phase } : null;
  }
  async authorize(client, owner, policy) {
    const now = (await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
    if (!owner.subscription_until || new Date(owner.subscription_until) <= new Date(now)) throw fail('SUBSCRIPTION_REQUIRED');
    const consent = (await client.query('SELECT text_processing,policy_version FROM privacy_consents WHERE username=$1 FOR UPDATE', [owner.username])).rows[0];
    if (consent?.text_processing !== true || consent.policy_version !== policy) throw fail('PRIVACY_CONSENT_REQUIRED');
    return new Date(now);
  }
  async enqueueInTransaction(client, { username, attemptId, phase = 'primary', requestBody }) {
    if (!['primary','repair'].includes(phase) || !requestBody || !['grok-4.5','grok-4.7'].includes(requestBody.model)
      || requestBody.temperature !== 0.3 || requestBody.max_tokens !== 1800 || !Array.isArray(requestBody.messages)
      || Object.hasOwn(requestBody,'deferred') || Object.hasOwn(requestBody,'background') || Object.hasOwn(requestBody,'apiKey')) throw fail('WRITING_DEFERRED_BODY_INVALID');
    const locked = await this.lockAttempt(client, username, attemptId);
    if (!locked || locked.attempt.task_type !== 'writing_37' || locked.attempt.status !== 'pending') throw fail('WRITING_ATTEMPT_NOT_FOUND');
    if (locked.attempt.prompt_version !== 'writing-v9') throw fail('WRITING_DEFERRED_PROMPT_VERSION_UNSUPPORTED');
    await this.authorize(client, locked.owner, this.consentPolicyVersion);
    const body = JSON.stringify(requestBody), sha = digestText(body);
    const existing = (await client.query('SELECT * FROM writing_deferred_provider_phases WHERE attempt_id=$1 AND phase=$2 FOR UPDATE', [attemptId,phase])).rows[0];
    if (existing) {
      if (existing.username !== username || existing.request_body_sha256 !== sha) throw fail('WRITING_DEFERRED_PHASE_CONFLICT');
      return existing;
    }
    if(phase==='primary') {
      const pending=(await client.query("SELECT COUNT(*)::int AS count FROM writing_attempts WHERE username=$1 AND status='pending'",[username])).rows[0].count;
      if(Number(pending)>this.maxPending)throw fail('WRITING_PENDING_LIMIT_REACHED');
    }
    let primary;
    if (phase === 'repair') {
      primary = (await client.query("SELECT * FROM writing_deferred_provider_phases WHERE attempt_id=$1 AND phase='primary' FOR UPDATE", [attemptId])).rows[0];
      if (!primary || primary.state !== 'parse_invalid' || !primary.raw_result) throw fail('WRITING_DEFERRED_REPAIR_NOT_READY');
      if (requestBody.model !== primary.model) throw fail('WRITING_DEFERRED_BODY_INVALID');
    }
    const actualPhase = phase === 'primary' ? 'provider' : 'repair';
    const context = { owner: username, attemptId: Number(attemptId), requestFingerprint: locked.attempt.request_fingerprint, phase: actualPhase, attempt: 1 };
    const key = writingProviderIdempotencyKey(context), claimId = writingProviderClaimId({ ...context, provider: 'grok' });
    const input = primary?.input_snapshot??{ taskType: 'writing_37', assignment: locked.attempt.assignment, answer: locked.attempt.answer };
    return (await client.query(`INSERT INTO writing_deferred_provider_phases
      (attempt_id,username,phase,request_fingerprint,prompt_version,input_snapshot,request_body,request_body_sha256,provider,model,provider_idempotency_key,budget_claim_id,consent_policy_version)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,'grok',$9,$10,$11,$12) RETURNING *`,
    [attemptId,username,phase,locked.attempt.request_fingerprint,locked.attempt.prompt_version,JSON.stringify(input),body,sha,requestBody.model,key,claimId,this.consentPolicyVersion])).rows[0];
  }
  async enqueue(options) {
    return this.tx('enqueue', async client => ({ phase: await this.enqueueInTransaction(client, options) }), async result => {
      const phase = await this.phaseByAttempt(options.username, options.attemptId, options.phase ?? 'primary');
      return !phase ? { kind:'unknown' } : phase.request_body_sha256 === result.phase.request_body_sha256 ? { kind:'confirmed',phase } : { kind:'unknown' };
    });
  }
  async reserveBudget(client, phase, now) {
    // Transaction-aware equivalent of D884 claimAiOperationSlot; same owner lock, limits and claim key.
    const previous = (await client.query('SELECT id,username,operation,status FROM ai_requests WHERE claim_key=$1', [phase.budget_claim_id])).rows[0];
    if (previous) throw fail('AI_OPERATION_REPLAY_UNSAFE');
    const day = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())), hour = new Date(now.getTime()-3600000);
    const daily = (await client.query('SELECT COUNT(*)::int AS count FROM ai_requests WHERE created_at >= $1',[day])).rows[0].count;
    if (daily >= this.dailyLimit) throw fail('AI_BUDGET_EXHAUSTED');
    const hourly = (await client.query('SELECT COUNT(*)::int AS count FROM ai_requests WHERE username=$1 AND operation=$2 AND created_at >= $3',[phase.username,'writing_37',hour])).rows[0].count;
    if (hourly >= this.requestsPerHour) throw fail('RATE_LIMITED');
    return (await client.query(`INSERT INTO ai_requests(username,operation,prompt_version,context_fingerprint,status,claim_key,created_at)
      VALUES($1,'writing_37',$2,$3,'in_progress',$4,$5) RETURNING id`,
    [phase.username,phase.prompt_version,'sha256:'+phase.request_fingerprint,phase.budget_claim_id,now])).rows[0].id;
  }
  async failLocked(client,phase,attempt,code) {
    const outcome=attempt.status==='pending'?'failed':'reconciliation';
    if(attempt.status==='pending')await client.query(`UPDATE writing_attempts SET status='failed',error_code=$2,
      evaluated_at=clock_timestamp() WHERE id=$1 AND status='pending'`,[attempt.id,code]);
    if(phase.phase==='repair')await this.closeInvalidPrimary(client,phase.attempt_id);
    return(await client.query(`UPDATE writing_deferred_provider_phases SET state=$2,error_code=$3,
      lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[phase.id,outcome,code])).rows[0];
  }
  async closeInvalidPrimary(client,attemptId) {
    await client.query(`UPDATE writing_deferred_provider_phases SET state='failed',error_code=parser_error_code,
      lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()
      WHERE attempt_id=$1 AND phase='primary' AND state='parse_invalid'`,[attemptId]);
  }
  async failQueued(id,code) {
    if(!preDispatchFailure.has(code))throw fail('WRITING_DEFERRED_FAILURE_INVALID');
    return this.mutate(id,'fail-queued',async(client,phase,attempt)=>{
      if(phase.state!=='queued'||phase.dispatch_token||phase.ai_request_id)throw fail('WRITING_DEFERRED_FENCED');
      return this.failLocked(client,phase,attempt,code);
    },phase=>['failed','reconciliation'].includes(phase.state)&&phase.error_code===code);
  }
  async failInvalid(id,leaseToken,code='AI_RESPONSE_INVALID_SCHEMA') {
    code=failureCode(code);
    return this.mutate(id,'fail-invalid',async(client,phase,attempt)=>{
      if(phase.state!=='parse_invalid'||phase.lease_token!==leaseToken)throw fail('WRITING_DEFERRED_FENCED');
      if(phase.phase==='primary'&&(await client.query("SELECT 1 FROM writing_deferred_provider_phases WHERE attempt_id=$1 AND phase='repair'",[phase.attempt_id])).rowCount)throw fail('WRITING_DEFERRED_FENCED');
      return this.failLocked(client,phase,attempt,code);
    },phase=>['failed','reconciliation'].includes(phase.state)&&phase.error_code===code);
  }
  async claimNextWork({ allowNewDispatch = true, cancelUndispatched = false, allowRetrieval = true } = {}) {
    if (typeof allowNewDispatch !== 'boolean' || typeof cancelUndispatched !== 'boolean' || typeof allowRetrieval !== 'boolean'
      || (allowNewDispatch && cancelUndispatched)) throw fail('WRITING_DEFERRED_WORK_SELECTION_INVALID');
    let intended;
    return this.tx('claim-work', async client => {
      const candidate = (await client.query(`SELECT p.id,p.username,p.attempt_id FROM writing_deferred_provider_phases p
        WHERE state IN ('queued','accepted','raw_saved','parse_invalid')
          AND ($1::boolean OR $2::boolean OR state IN ('accepted','raw_saved') OR (state='parse_invalid' AND phase='repair'))
          AND ($3::boolean OR state <> 'accepted' OR provider_expires_at <= clock_timestamp())
          AND (state<>'parse_invalid' OR phase='repair' OR NOT EXISTS(SELECT 1 FROM writing_deferred_provider_phases r WHERE r.attempt_id=p.attempt_id AND r.phase='repair'))
          AND (lease_expires_at IS NULL OR lease_expires_at <= clock_timestamp())
          AND (next_poll_at IS NULL OR next_poll_at <= clock_timestamp())
        ORDER BY CASE state WHEN 'raw_saved' THEN 0 WHEN 'accepted' THEN 1 WHEN 'parse_invalid' THEN 2 ELSE 3 END,id LIMIT 1`,[allowNewDispatch,cancelUndispatched,allowRetrieval])).rows[0];
      if (!candidate) return { phase:null };
      const locked = await this.lockAttempt(client,candidate.username,candidate.attempt_id); if (!locked) return { phase:null };
      await client.query('SELECT pg_advisory_xact_lock($1)',[824209028]);
      const phase = (await client.query(`SELECT * FROM writing_deferred_provider_phases WHERE id=$1
        AND state IN ('queued','accepted','raw_saved','parse_invalid') AND (lease_expires_at IS NULL OR lease_expires_at <= clock_timestamp()) FOR UPDATE SKIP LOCKED`,[candidate.id])).rows[0];
      if (!phase) return { phase:null };
      if (phase.state === 'accepted' && !allowRetrieval && new Date(phase.provider_expires_at) > new Date()) return { phase:null };
      if (phase.state === 'queued' && !allowNewDispatch && !cancelUndispatched) return { phase:null };
      const token = randomUUID(); let state = phase.state, aiId = phase.ai_request_id;
      if (state === 'queued') {
        if (locked.attempt.status !== 'pending') return { phase:null };
        if (!allowNewDispatch && cancelUndispatched) {
          if (phase.dispatch_token || phase.ai_request_id) throw fail('WRITING_DEFERRED_FENCED');
          return {phase:await this.failLocked(client,phase,locked.attempt,'WRITING_DEFERRED_DISABLED'),action:'terminal'};
        }
        let now;
        try{now=await this.authorize(client,locked.owner,phase.consent_policy_version);}
        catch(error){if(!preDispatchFailure.has(error?.code))throw error;
          return {phase:await this.failLocked(client,phase,locked.attempt,error.code),action:'terminal'};}
        const active = await client.query('SELECT COUNT(DISTINCT attempt_id)::int AS count FROM writing_deferred_provider_phases WHERE state=ANY($1)',[live]);
        const ownActive = (await client.query('SELECT 1 FROM writing_deferred_provider_phases WHERE attempt_id=$1 AND state=ANY($2) LIMIT 1',[phase.attempt_id,live])).rowCount;
        if (!ownActive && Number(active.rows[0].count) >= this.maxPending) return { phase:null,limited:true };
        const physicalActive = (await client.query("SELECT COUNT(*)::int AS count FROM ai_requests WHERE status='in_progress'")).rows[0].count;
        if (Number(physicalActive) >= this.maxPending) return { phase:null,limited:true };
        const ownerPending = (await client.query("SELECT COUNT(*)::int AS count FROM writing_attempts WHERE username=$1 AND status='pending'",[phase.username])).rows[0].count;
        if (Number(ownerPending) > this.maxPending)return {phase:await this.failLocked(client,phase,locked.attempt,'WRITING_PENDING_LIMIT_REACHED'),action:'terminal'};
        try{aiId=await this.reserveBudget(client,phase,now);}
        catch(error){if(!preDispatchFailure.has(error?.code))throw error;
          return {phase:await this.failLocked(client,phase,locked.attempt,error.code),action:'terminal'};}
        state = 'dispatching';
      } else if (state === 'accepted' && new Date(phase.provider_expires_at) <= new Date()) {
        await client.query("UPDATE writing_deferred_provider_phases SET state='expired',error_code='DEFERRED_RESULT_EXPIRED' WHERE id=$1",[phase.id]);
        await client.query("UPDATE writing_attempts SET provider_result_ambiguous_at=COALESCE(provider_result_ambiguous_at,clock_timestamp()) WHERE id=$1 AND status='pending'",[phase.attempt_id]);
        return { phase:null,expired:true };
      }
      intended = { id:phase.id,token };
      const updated = (await client.query(`UPDATE writing_deferred_provider_phases SET state=$2::varchar,lease_token=$3,
        lease_expires_at=clock_timestamp()+($4::int*interval '1 millisecond'), ai_request_id=$5,
        dispatch_token=CASE WHEN $2::varchar='dispatching' THEN $3 ELSE dispatch_token END,
        dispatch_started_at=CASE WHEN $2::varchar='dispatching' THEN clock_timestamp() ELSE dispatch_started_at END,
        provider_expires_at=CASE WHEN $2::varchar='dispatching' THEN clock_timestamp()+interval '24 hours' ELSE provider_expires_at END,
        updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[phase.id,state,token,this.leaseMs,aiId])).rows[0];
      return { phase:updated,action:state==='dispatching'?'dispatch':state==='accepted'?'retrieve':state==='parse_invalid'?'invalid':'parse' };
    },async result => {
      if(result?.action==='terminal') {const phase=await this.getPhase(result.phase.id);return !phase?{kind:'deleted'}:
        phase.state===result.phase.state&&phase.error_code===result.phase.error_code?{kind:'confirmed',phase,action:'terminal'}:{kind:'unknown'};}
      if (!intended) return { kind:'unknown' };
      const phase=await this.getPhase(intended.id); if(!phase) return {kind:'deleted'};
      return phase.lease_token===intended.token ? {kind:'confirmed',phase,action:result.action} : {kind:'unknown',phase};
    });
  }
  async mutate(id,label,action,matches) {
    return this.tx(label,async client=>{
      const locked=await this.lockPhase(client,id); if(!locked) return {deleted:true};
      return {phase:await action(client,locked.phase,locked.attempt)};
    },async()=>{const phase=await this.getPhase(id);return !phase?{kind:'deleted'}:matches(phase)?{kind:'confirmed',phase}:{kind:'unknown',phase};});
  }
  async accept(id,dispatchToken,requestId) {
    if(!uuid.test(requestId)) throw fail('DEFERRED_REQUEST_ID_INVALID');
    requestId=requestId.toLowerCase();
    return this.mutate(id,'accept',async(client,phase)=>{
      if(phase.dispatch_token!==dispatchToken)throw fail('WRITING_DEFERRED_FENCED');
      if(phase.provider_request_id&&phase.provider_request_id!==requestId)throw fail('WRITING_DEFERRED_PHASE_CONFLICT');
      if(phase.provider_request_id===requestId)return phase;
      if(!['dispatching','dispatch_ambiguous'].includes(phase.state))throw fail('WRITING_DEFERRED_FENCED');
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state='accepted',provider_request_id=$2,
        accepted_at=COALESCE(accepted_at,clock_timestamp()),lease_token=NULL,lease_expires_at=NULL,error_code=NULL,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,requestId])).rows[0];
    },phase=>phase.dispatch_token===dispatchToken&&phase.provider_request_id===requestId);
  }
  async failDispatch(id,dispatchToken,error) {
    const rejection=classifyDeferredCreateFailure(error);
    if(!rejection||!uuid.test(dispatchToken))throw fail('WRITING_DEFERRED_FAILURE_INVALID');
    const code=rejection.code;let outcome='failed';
    return this.mutate(id,'fail-dispatch',async(client,phase,attempt)=>{
      if(phase.dispatch_token!==dispatchToken||phase.provider_request_id||phase.accepted_at
        ||phase.raw_result!==null||phase.raw_result_sha256!==null||phase.raw_saved_at
        ||phase.retrieval_token||phase.completed_at||attempt.username!==phase.username)throw fail('WRITING_DEFERRED_FENCED');
      const request=(await client.query('SELECT * FROM ai_requests WHERE id=$1 FOR UPDATE',[phase.ai_request_id])).rows[0];
      if(!request||request.username!==phase.username||request.operation!=='writing_37'
        ||request.claim_key!==phase.budget_claim_id)throw fail('WRITING_DEFERRED_FENCED');
      const repeated=attempt.status==='failed'&&attempt.error_code==='WRITING_EVALUATION_REPEAT_ACKNOWLEDGED';
      outcome=repeated?'reconciliation':'failed';
      if(phase.state===outcome&&phase.error_code===code
        &&(repeated||(attempt.status==='failed'&&attempt.error_code===code))
        &&request.status==='failed'&&request.error_code===code&&request.settled_at)return phase;
      if(!['dispatching','dispatch_ambiguous'].includes(phase.state)||(!repeated&&attempt.status!=='pending')
        ||request.status!=='in_progress'||request.settled_at)throw fail('WRITING_DEFERRED_FENCED');
      // Keep the budget row and unknown billing/cost. Failed admission releases
      // only the active-work slot; hourly/daily request accounting still counts it.
      const settled=await client.query(`UPDATE ai_requests SET status='failed',error_code=$4,provider=$5,model=$6,settled_at=clock_timestamp()
        WHERE id=$1 AND username=$2 AND claim_key=$3 AND status='in_progress' RETURNING id`,
      [phase.ai_request_id,phase.username,phase.budget_claim_id,code,phase.provider,phase.model]);
      if(settled.rowCount!==1)throw fail('WRITING_DEFERRED_FENCED');
      // An explicit acknowledged repeat already closed the original attempt.
      // Settle its original dispatch only; never rewrite it or the replacement.
      if(!repeated) {
        const failed=await client.query(`UPDATE writing_attempts SET status='failed',error_code=$3,evaluated_at=clock_timestamp()
          WHERE id=$1 AND username=$2 AND status='pending' RETURNING id`,[attempt.id,phase.username,code]);
        if(failed.rowCount!==1)throw fail('WRITING_DEFERRED_FENCED');
      }
      if(phase.phase==='repair')await this.closeInvalidPrimary(client,phase.attempt_id);
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state=$2,error_code=$3,
        lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,outcome,code])).rows[0];
    },phase=>phase.dispatch_token===dispatchToken&&phase.state===outcome&&phase.error_code===code);
  }
  async beginRetrieval(id,leaseToken) {
    const retrievalToken=randomUUID();
    return this.mutate(id,'retrieval-intent',async(client,phase)=>{
      if(phase.state!=='accepted'||phase.lease_token!==leaseToken)throw fail('WRITING_DEFERRED_FENCED');
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state='retrieving',retrieval_token=$2,
        retrieval_started_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,retrievalToken])).rows[0];
    },phase=>phase.state==='retrieving'&&phase.retrieval_token===retrievalToken);
  }
  async pending(id,retrievalToken,delayMs=1000) {
    if(!Number.isInteger(delayMs)||delayMs<0||delayMs>60000)throw fail('WRITING_DEFERRED_POLL_DELAY_INVALID');
    return this.mutate(id,'pending',async(client,phase)=>{
      if(phase.state!=='retrieving'||phase.retrieval_token!==retrievalToken)throw fail('WRITING_DEFERRED_FENCED');
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state='accepted',lease_token=NULL,lease_expires_at=NULL,
        next_poll_at=clock_timestamp()+($2::int*interval '1 millisecond'),updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,delayMs])).rows[0];
    },phase=>phase.state==='accepted'&&phase.retrieval_token===retrievalToken);
  }
  async saveRaw(id,retrievalToken,raw) {
    if(typeof raw!=='string'||!raw||Buffer.byteLength(raw)>1048576)throw fail('WRITING_DEFERRED_RAW_INVALID');
    const sha=digestText(raw);let cost=null,usage={};try{usage=JSON.parse(raw)?.usage??{};const ticks=usage?.cost_in_usd_ticks;if(Number.isSafeInteger(ticks)&&ticks>=0)cost=ticks;}catch{/* retained raw is still authoritative */}
    const tokens=value=>Number.isSafeInteger(value)&&value>=0&&value<=2147483647?value:null;
    return this.mutate(id,'raw-save',async(client,phase)=>{
      if(phase.retrieval_token!==retrievalToken)throw fail('WRITING_DEFERRED_FENCED');
      if(phase.raw_result){if(phase.raw_result_sha256!==sha)throw fail('WRITING_DEFERRED_RAW_CONFLICT');return phase;}
      if(!['retrieving','retrieval_ambiguous'].includes(phase.state))throw fail('WRITING_DEFERRED_FENCED');
      await client.query(`UPDATE ai_requests SET provider=$2,model=$3,prompt_tokens=$4,completion_tokens=$5,
        duration_ms=LEAST(2147483647,GREATEST(0,ROUND(EXTRACT(EPOCH FROM(clock_timestamp()-$6::timestamptz))*1000)))::int
        WHERE id=$1 AND status='in_progress'`,[phase.ai_request_id,phase.provider,phase.model,
        tokens(usage?.prompt_tokens),tokens(usage?.completion_tokens),phase.dispatch_started_at]);
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state='raw_saved',raw_result=$2,raw_result_sha256=$3,
        raw_saved_at=clock_timestamp(),native_cost_usd_ticks=$4,billing_status=$5,lease_token=NULL,lease_expires_at=NULL,error_code=NULL,
        updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,raw,sha,cost,cost===null?'unknown':'known'])).rows[0];
    },phase=>phase.retrieval_token===retrievalToken&&phase.raw_result_sha256===sha);
  }
  async markAmbiguous(id,intentToken,operation) {
    if(!['dispatch','retrieve'].includes(operation))throw fail('WRITING_DEFERRED_INTENT_INVALID');
    const column=operation==='dispatch'?'dispatch_token':'retrieval_token',state=operation==='dispatch'?'dispatch_ambiguous':'retrieval_ambiguous';
    return this.mutate(id,'ambiguous',async(client,phase,attempt)=>{
      if(phase[column]!==intentToken)throw fail('WRITING_DEFERRED_FENCED');
      if(['failed','reconciliation'].includes(phase.state))return phase;
      if(phase.raw_result||phase.state==='completed')return phase;
      if(operation==='dispatch'&&phase.provider_request_id)return phase;
      if(operation==='retrieve'&&phase.state==='accepted')return phase;
      await client.query("UPDATE writing_attempts SET provider_result_ambiguous_at=COALESCE(provider_result_ambiguous_at,clock_timestamp()) WHERE id=$1 AND status='pending'",[attempt.id]);
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state=$2,error_code='PROVIDER_RESULT_AMBIGUOUS',
        lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,state])).rows[0];
    },phase=>phase[column]===intentToken&&(phase.state===state||['failed','reconciliation'].includes(phase.state)||Boolean(phase.raw_result)
      ||(operation==='dispatch'&&Boolean(phase.provider_request_id))||(operation==='retrieve'&&phase.state==='accepted')));
  }
  async recoverExpiredIntents() {
    // Clock expiry fences orchestration only. It NEVER authorizes another POST or destructive GET.
    const rows=(await this.pool.query("SELECT id,dispatch_token,retrieval_token,state FROM writing_deferred_provider_phases WHERE state IN ('dispatching','retrieving') AND lease_expires_at<=clock_timestamp() ORDER BY id")).rows;
    for(const row of rows)await this.markAmbiguous(row.id,row.state==='dispatching'?row.dispatch_token:row.retrieval_token,row.state==='dispatching'?'dispatch':'retrieve');
    return rows.length;
  }
  async purgeTerminalRawBefore(cutoff) {
    const instant=new Date(cutoff);
    if(!Number.isFinite(instant.getTime()))throw fail('WRITING_DEFERRED_RETENTION_INVALID');
    // Caller supplies the approved retention boundary. A consuming GET is never repeated
    // after pruning; authoritative review/snapshot and all dispatch identities remain.
    const result=await this.pool.query(`UPDATE writing_deferred_provider_phases SET raw_result=NULL,
      raw_result_sha256=NULL,raw_saved_at=NULL,updated_at=clock_timestamp()
      WHERE state IN ('completed','reconciliation','failed','expired') AND raw_saved_at < $1 RETURNING id`,[instant]);
    return {deletedRaw:result.rowCount};
  }
  async complete(id,rawSha,leaseToken,review,responseSnapshot) {
    return this.mutate(id,'complete',async(client,phase,attempt)=>{
      if(phase.raw_result_sha256!==rawSha||!['raw_saved','completed'].includes(phase.state)
        ||(phase.state!=='completed'&&phase.lease_token!==leaseToken))throw fail('WRITING_DEFERRED_FENCED');
      if(attempt.status==='completed'&&canonical(attempt.review)!==canonical(review))throw fail('WRITING_DEFERRED_COMPLETION_CONFLICT');
      const outcomeState=['pending','completed'].includes(attempt.status)?'completed':'reconciliation';
      if(attempt.status==='pending')await client.query(`UPDATE writing_attempts SET status='completed',review=$3::jsonb,provider=$4,model=$5,
        error_code=NULL,response_snapshot=$6::jsonb,evaluated_at=clock_timestamp() WHERE id=$1 AND username=$2 AND status='pending'`,
      [attempt.id,attempt.username,JSON.stringify(review),phase.provider,phase.model,JSON.stringify(responseSnapshot)]);
      await client.query(`UPDATE ai_requests SET status='completed',provider=$2,model=$3,settled_at=clock_timestamp() WHERE id=$1 AND status='in_progress'`,[phase.ai_request_id,phase.provider,phase.model]);
      if(phase.phase==='repair')await this.closeInvalidPrimary(client,phase.attempt_id);
      return(await client.query(`UPDATE writing_deferred_provider_phases SET state=$2,parser_decision='valid',completed_at=COALESCE(completed_at,clock_timestamp()),
        lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[id,outcomeState])).rows[0];
    },phase=>['completed','reconciliation'].includes(phase.state)&&phase.raw_result_sha256===rawSha);
  }
  async parseInvalid(id,rawSha,leaseToken,code='AI_RESPONSE_INVALID_SCHEMA') {
    if(!/^AI_RESPONSE_[A-Z_]{1,64}$/u.test(code))code='AI_RESPONSE_INVALID_SCHEMA';
    return this.mutate(id,'parse-invalid',async(client,phase)=>{
      if(phase.state!=='raw_saved'||phase.raw_result_sha256!==rawSha||phase.lease_token!==leaseToken)throw fail('WRITING_DEFERRED_FENCED');
      await client.query("UPDATE ai_requests SET status='failed',error_code=$2,settled_at=clock_timestamp() WHERE id=$1 AND status='in_progress'",[phase.ai_request_id,code]);
      return(await client.query("UPDATE writing_deferred_provider_phases SET state='parse_invalid',parser_decision='invalid',parser_error_code=$2,lease_token=NULL,lease_expires_at=NULL WHERE id=$1 RETURNING *",[id,code])).rows[0];
    },phase=>phase.state==='parse_invalid'&&phase.raw_result_sha256===rawSha);
  }
  async assertRepeatAllowedInTransaction(client,username,attemptId) {
    const rows=(await client.query('SELECT state,provider_request_id FROM writing_deferred_provider_phases WHERE username=$1 AND attempt_id=$2',[username,attemptId])).rows;
    // A transport error or retrieval expiry cannot prove the provider did not run.
    // A legacy explicit acknowledgement cannot bypass the durable dispatch fence.
    if(rows.some(row=>row.state!=='failed'))throw fail('WRITING_EVALUATION_REPEAT_ACK_NOT_READY');
    return true;
  }
  async statusByKey(username,key) {
    const attempt=(await this.pool.query(`SELECT a.* FROM writing_attempts a LEFT JOIN writing_evaluation_idempotency_aliases k
      ON k.attempt_id=a.id AND k.username=a.username AND k.idempotency_key=$2::uuid
      WHERE a.username=$1 AND (a.idempotency_key=$2::uuid OR k.idempotency_key=$2::uuid) LIMIT 1`,[username,key])).rows[0];
    if(!attempt)return null;
    const phases=(await this.pool.query('SELECT id,phase,state,billing_status FROM writing_deferred_provider_phases WHERE username=$1 AND attempt_id=$2 ORDER BY id',[username,attempt.id])).rows;
    return {attempt,phases}; // No provider ID/body/raw and no mutation/claim in the status operation.
  }
}
