const MIME_CANDIDATES = Object.freeze(['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']);
const MIN_SIGNAL_LEVEL = 0.02;

function stopStream(stream) {
  try { stream?.getTracks().forEach((track) => track.stop()); } catch {}
}

function preferredMimeType(MediaRecorder) {
  if (typeof MediaRecorder?.isTypeSupported !== 'function') return '';
  return MIME_CANDIDATES.find((type) => {
    try { return MediaRecorder.isTypeSupported(type); } catch { return false; }
  }) || '';
}

async function defaultSampleMicrophone(stream, { AudioContext, setTimeout }) {
  if (!AudioContext) return null;
  const context = new AudioContext();
  try {
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const values = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(values);
    return values.reduce((sum, value) => sum + Math.abs(value - 128), 0) / values.length / 128;
  } finally {
    await context.close().catch(() => {});
  }
}

function recordingError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function createSpeakingLocalRecorder(options = {}) {
  const mediaDevices = options.mediaDevices || globalThis.navigator?.mediaDevices;
  const MediaRecorder = options.MediaRecorder || globalThis.MediaRecorder;
  const Audio = options.Audio || globalThis.Audio;
  const URL = options.URL || globalThis.URL;
  const Blob = options.Blob || globalThis.Blob;
  const AudioContext = options.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext;
  const now = options.now || Date.now;
  const setTimeout = options.setTimeout || globalThis.setTimeout;
  const clearTimeout = options.clearTimeout || globalThis.clearTimeout;
  const sampleMicrophone = options.sampleMicrophone
    || ((stream) => defaultSampleMicrophone(stream, { AudioContext, setTimeout }));
  const onRecordingReady = options.onRecordingReady || (() => {});

  let micCheck = 'skipped';
  let micLevel = null;
  let active = null;
  let checkStream = null;
  let playback = null;
  let lastStop = null;
  let startPromise = null;
  let lifecycleGeneration = 0;
  let disposed = false;

  function microphoneError(error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
      return recordingError('MICROPHONE_PERMISSION_DENIED', 'Microphone permission was not granted');
    }
    if (error?.name === 'NotFoundError' || error?.name === 'NotReadableError') {
      return recordingError('MICROPHONE_UNAVAILABLE', 'Microphone is unavailable');
    }
    return error;
  }

  function liveAudioTracks(stream) {
    return stream.getAudioTracks?.().filter((track) => track.readyState === 'live') || [];
  }

  const microphoneState = () => Object.freeze({ status: micCheck, level: micLevel });

  async function checkMicrophone() {
    if (disposed) throw recordingError('RECORDER_DISPOSED', 'Recorder is disposed');
    if (!mediaDevices?.getUserMedia) throw recordingError('MICROPHONE_UNAVAILABLE', 'Microphone is unavailable');
    const generation = lifecycleGeneration;
    let acquiredStream = null;
    try {
      acquiredStream = await mediaDevices.getUserMedia({ audio: true });
      if (disposed || generation !== lifecycleGeneration) {
        throw recordingError('RECORDING_CANCELLED', 'Microphone check was cancelled');
      }
      checkStream = acquiredStream;
      if (!liveAudioTracks(acquiredStream).length) throw recordingError('MICROPHONE_NO_TRACK', 'No live microphone track');
      const measured = await sampleMicrophone(acquiredStream);
      if (disposed || generation !== lifecycleGeneration) {
        throw recordingError('RECORDING_CANCELLED', 'Microphone check was cancelled');
      }
      micLevel = measured == null ? null : Math.max(0, Math.min(1, Number(measured) || 0));
      micCheck = micLevel == null || micLevel >= MIN_SIGNAL_LEVEL ? 'passed' : 'quiet';
      return microphoneState();
    } catch (error) {
      if (generation === lifecycleGeneration) {
        micCheck = 'skipped';
        micLevel = null;
      }
      throw microphoneError(error);
    } finally {
      if (checkStream === acquiredStream) checkStream = null;
      stopStream(acquiredStream);
    }
  }

  function releaseCapture(capture) {
    if (active === capture) active = null;
    if (capture.timer != null) clearTimeout(capture.timer);
    capture.recorder.ondataavailable = null;
    capture.recorder.onstop = null;
    capture.recorder.onerror = null;
    for (const track of capture.tracks) track.removeEventListener?.('ended', capture.onTrackEnded);
    try { if (capture.recorder.state !== 'inactive') capture.recorder.stop(); } catch {}
    stopStream(capture.stream);
  }

  function failCapture(capture, error, notify = false) {
    if (active !== capture) return;
    releaseCapture(capture);
    capture.reject(error);
    if (notify) options.onRecordingInterrupted?.(error);
  }

  function restoreRecording(snapshot) {
    if (!snapshot?.blob?.size || !Number.isInteger(snapshot.durationSeconds) || snapshot.durationSeconds < 1) {
      throw recordingError('RECORDING_EMPTY', 'No audio was recorded');
    }
    return {
      blob: snapshot.blob, url: URL.createObjectURL(snapshot.blob), durationSeconds: snapshot.durationSeconds,
      clipId: snapshot.clipId || globalThis.crypto.randomUUID(),
      micCheck: ['passed', 'quiet'].includes(snapshot.micCheck) ? snapshot.micCheck : 'skipped',
      localPlayback: snapshot.localPlayback === true,
    };
  }

  async function verifyRecording(blob) {
    if (!blob.size) throw recordingError('RECORDING_EMPTY', 'No audio was recorded');
    if (!AudioContext) throw recordingError('RECORDING_UNREADABLE', 'Recording audio cannot be verified');
    const context = new AudioContext();
    try {
      const decoded = await context.decodeAudioData(await blob.arrayBuffer());
      if (!decoded?.length || !decoded.numberOfChannels) {
        throw recordingError('RECORDING_EMPTY', 'No audio was recorded');
      }
    } catch {
      throw recordingError('RECORDING_UNREADABLE', 'Recording contains no playable audio');
    } finally {
      await context.close?.().catch?.(() => {});
    }
  }

  async function finishCapture(capture) {
    if (active !== capture) return;
    if (!capture.stopping) {
      failCapture(capture, recordingError('RECORDING_INTERRUPTED', 'Recording was interrupted'), true);
      return;
    }
    // Finalization can decode a recording. Release the microphone first, and
    // keep the capture token until the verified blob is ready to replace a dub.
    stopStream(capture.stream);
    let recording;
    try {
      const mimeType = capture.recorder.mimeType || capture.chunks[0]?.type || 'application/octet-stream';
      const blob = new Blob(capture.chunks, { type: mimeType });
      const durationSeconds = Math.max(1, Math.min(
        capture.limitSeconds,
        Math.round((Number(now()) - capture.startedAt) / 1_000),
      ));
      if (options.requirePlayable) await verifyRecording(blob);
      if (active !== capture) return;
      recording = restoreRecording({ blob, durationSeconds, micCheck: capture.micCheck });
      onRecordingReady(recording);
      releaseCapture(capture);
      capture.resolve(recording);
    } catch (error) {
      if (recording) revoke(recording);
      failCapture(capture, error);
    }
  }

  function start(maxSeconds) {
    if (startPromise) return startPromise;
    if (disposed) return Promise.reject(recordingError('RECORDER_DISPOSED', 'Recorder is disposed'));
    if (micCheck === 'skipped') return Promise.reject(recordingError('MIC_CHECK_REQUIRED', 'Check the microphone first'));
    if (!MediaRecorder || !mediaDevices?.getUserMedia) return Promise.reject(recordingError('RECORDER_UNAVAILABLE', 'Recording is unavailable'));
    if (active) return Promise.reject(recordingError('RECORDING_ACTIVE', 'Recording is already active'));
    const limitSeconds = Number(maxSeconds);
    if (!Number.isFinite(limitSeconds) || limitSeconds <= 0) {
      return Promise.reject(recordingError('RECORDING_LIMIT_INVALID', 'Recording limit is invalid'));
    }
    const generation = ++lifecycleGeneration;
    lastStop = null;
    const attempt = (async () => {
      let acquiredStream = null;
      let capture = null;
      try {
        acquiredStream = await mediaDevices.getUserMedia({ audio: true });
        if (disposed || generation !== lifecycleGeneration || options.canRecord?.() === false) {
          throw recordingError('RECORDING_CANCELLED', 'Recording start was cancelled');
        }
        const tracks = liveAudioTracks(acquiredStream);
        if (!tracks.length) throw recordingError('MICROPHONE_NO_TRACK', 'No live microphone track');
        const mimeType = preferredMimeType(MediaRecorder);
        const recorder = mimeType ? new MediaRecorder(acquiredStream, { mimeType }) : new MediaRecorder(acquiredStream);
        capture = { recorder, stream: acquiredStream, tracks, chunks: [], limitSeconds, startedAt: Number(now()), stopping: false, micCheck };
        lastStop = new Promise((resolve, reject) => {
          capture.resolve = resolve;
          capture.reject = reject;
        });
        void lastStop.catch(() => {});
        active = capture;
        capture.onTrackEnded = () => {
          micCheck = 'skipped';
          micLevel = null;
          failCapture(capture, recordingError('MICROPHONE_DISCONNECTED', 'Microphone was disconnected'), true);
        };
        for (const track of tracks) track.addEventListener?.('ended', capture.onTrackEnded);
        recorder.ondataavailable = (event) => {
          if (active === capture && event.data?.size) capture.chunks.push(event.data);
        };
        recorder.onstop = () => { void finishCapture(capture); };
        recorder.onerror = () => failCapture(capture, recordingError('RECORDER_FAILED', 'Recording failed'), true);
        playback?.pause?.();
        recorder.start();
        capture.timer = setTimeout(() => {
          void stop().catch((error) => options.onRecordingInterrupted?.(error));
        }, limitSeconds * 1_000);
      } catch (error) {
        if (capture) failCapture(capture, error);
        else stopStream(acquiredStream);
        throw microphoneError(error);
      }
    })();
    startPromise = attempt;
    attempt.then(
      () => { if (startPromise === attempt) startPromise = null; },
      () => { if (startPromise === attempt) startPromise = null; },
    );
    return attempt;
  }

  function stop() {
    const capture = active;
    if (!capture) return lastStop || Promise.reject(recordingError('RECORDING_NOT_ACTIVE', 'Recording is not active'));
    if (capture.stopping) return lastStop;
    capture.stopping = true;
    if (capture.timer != null) clearTimeout(capture.timer);
    capture.timer = null;
    try { capture.recorder.stop(); } catch (error) { failCapture(capture, error); }
    return lastStop;
  }

  function interrupt() {
    playback?.pause?.();
    if (!active) return false;
    failCapture(active, recordingError('RECORDING_INTERRUPTED', 'Recording was interrupted'), true);
    return true;
  }

  async function play(recording, position = 1) {
    if (!recording?.url || !Audio) throw recordingError('LOCAL_RECORDING_UNAVAILABLE', 'Local recording is unavailable');
    playback?.pause?.();
    playback = new Audio(recording.url);
    await playback.play();
    recording.localPlayback = true;
    await options.onRecordingPlayed?.(recording, position);
    return true;
  }

  function revoke(recording) {
    if (!recording?.url) return;
    if (playback?.src === recording.url) playback.pause?.();
    URL?.revokeObjectURL?.(recording.url);
  }

  function dispose() {
    disposed = true;
    lifecycleGeneration += 1;
    playback?.pause?.();
    if (active) failCapture(active, recordingError('RECORDING_CANCELLED', 'Recording was cancelled'));
    stopStream(checkStream);
    checkStream = null;
    lastStop = null;
  }

  return Object.freeze({ microphoneState, checkMicrophone, start, stop, interrupt, restoreRecording, play, revoke, dispose });
}
