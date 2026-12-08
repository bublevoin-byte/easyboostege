import { createSpeakingLocalRecorder } from './speaking-local-recording.js';

function flowError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function createSpeakingTask1BrowserFlow(options = {}) {
  const api = options.api;
  let session = null;
  let phase = 'idle';
  let recording = null;
  const localRecorder = createSpeakingLocalRecorder({
    ...options,
    onRecordingReady(nextRecording) {
      releaseRecording();
      recording = nextRecording;
      phase = 'review';
    },
    onRecordingInterrupted(error) {
      phase = recording ? 'review' : 'assigned';
      options.onRecordingInterrupted?.(error);
    },
  });

  function state() {
    const mic = localRecorder.microphoneState();
    return Object.freeze({
      phase,
      sessionId: session?.id || null,
      task: session?.task || null,
      micCheck: mic.status,
      micLevel: mic.level,
      recording: recording ? { url: recording.url, durationSeconds: recording.durationSeconds } : null,
      localPlayback: recording?.localPlayback === true,
      pronunciationAssessment: session?.pronunciationAssessment || {
        available: false,
        reason: 'provider_not_connected',
        message: 'Оценка произношения пока не подключена.',
      },
    });
  }

  async function loadAssignment() {
    if (!api || typeof api.post !== 'function') throw flowError('SPEAKING_API_UNAVAILABLE', 'Speaking API is unavailable');
    session = await api.post('/api/v1/speaking/task-1/sessions', {});
    phase = 'assigned';
    return session;
  }

  async function restoreSession(sessionId) {
    if (!api || typeof api.get !== 'function') throw flowError('SPEAKING_API_UNAVAILABLE', 'Speaking API is unavailable');
    session = await api.get('/api/v1/speaking/task-1/sessions/' + sessionId);
    phase = session.status === 'completed' ? 'completed' : 'assigned';
    return session;
  }

  const checkMicrophone = () => localRecorder.checkMicrophone();

  function releaseRecording() {
    localRecorder.revoke(recording);
    recording = null;
  }

  async function startRecording() {
    if (!session) throw flowError('SPEAKING_ASSIGNMENT_REQUIRED', 'Load an assignment first');
    await localRecorder.start(session.task.responseSeconds);
    phase = 'recording';
    return state();
  }

  const stopRecording = () => localRecorder.stop();

  function restoreRecordings(saved) {
    if (saved.has(1)) {
      releaseRecording();
      recording = localRecorder.restoreRecording(saved.get(1));
      if (phase !== 'completed') phase = 'review';
    }
    return recording;
  }

  async function playRecording() {
    await localRecorder.play(recording);
    return true;
  }

  async function complete(selfRating) {
    if (!session || !recording) throw flowError('LOCAL_RECORDING_UNAVAILABLE', 'Record an answer first');
    session = await api.post(`/api/v1/speaking/task-1/sessions/${session.id}/complete`, {
      recordingDurationSeconds: recording.durationSeconds,
      micCheck: recording.micCheck,
      localPlayback: recording.localPlayback,
      selfRating,
    });
    phase = 'completed';
    return session;
  }

  function dispose() {
    localRecorder.dispose();
    releaseRecording();
    session = null;
    phase = 'idle';
  }

  return Object.freeze({
    state, loadAssignment, restoreSession, checkMicrophone, startRecording,
    stopRecording, playRecording, complete, restoreRecordings, releaseRecording,
    interrupt: localRecorder.interrupt, dispose,
  });
}
