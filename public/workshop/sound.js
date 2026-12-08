/* An original, repeating electric-piano score. Times in the score are beats; pitches are MIDI. */
const bars = [
  { bass: 50, chord: [57, 61, 64, 66], lead: [[1.5, 69, .65], [2.5, 73, 1.2]] },
  { bass: 47, chord: [54, 57, 62, 64], lead: [[.5, 71, 1.25], [2.3, 69, .6], [3, 66, 1.4]] },
  { bass: 43, chord: [54, 57, 59, 62], lead: [[1.75, 66, .55], [2.5, 69, 1.35]] },
  { bass: 45, chord: [52, 59, 61, 66], lead: [[.4, 68, .65], [1.4, 64, 1.8]] },
  { bass: 42, chord: [54, 57, 61, 64], lead: [[.8, 69, 1.25], [2.5, 73, .62], [3.35, 76, .85]] },
  { bass: 47, chord: [54, 57, 61, 62], lead: [[.25, 74, 1.4], [2, 71, 1.35]] },
  { bass: 43, chord: [55, 59, 62, 66], lead: [[1.25, 69, .85], [2.5, 66, 1.6]] },
  { bass: 45, chord: [55, 59, 62, 64], lead: [[.5, 64, 1.1], [2.15, 62, 1.45]] }
];
const reply = [
  [[.8, 66, .8], [2.05, 69, 1.3]], [[1.2, 71, .6], [2, 69, 1.2]],
  [[.75, 74, 1.1], [2.6, 71, 1.3]], [[1.6, 69, 1.6]],
  [[1, 66, 1.2], [2.6, 64, 1.1]], [[.9, 62, .8], [2, 66, 1.4]],
  [[1.5, 67, .6], [2.3, 66, 1.25]], [[.5, 64, 1.05], [2.15, 61, 1.35]]
];
const beatTime = 60 / 76;
const preference = 'aisy.workshop.music.v1';

export function createWorkshopMusic(onChange) {
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  let enabled = false;
  try { enabled = Boolean(AudioEngine && localStorage.getItem(preference) === 'on'); } catch {}
  let quiet = false;
  let entered = false;
  let disposed = false;
  let context = null;
  let wave = null;
  let phrase = null;
  let nextBar = 0;
  let revision = 0;
  let lastNotice = '';

  function getState() {
    return { supported: Boolean(AudioEngine), enabled, quiet, playing: Boolean(phrase && context?.state === 'running') };
  }

  function notify() {
    const state = getState();
    const key = [state.enabled, state.quiet, state.playing].join('/');
    if (key !== lastNotice) {
      lastNotice = key;
      if (typeof onChange === 'function') onChange(state);
    }
  }

  function wanted() {
    return !disposed && entered && enabled && !quiet && !document.hidden;
  }

  function stopPhrase() {
    if (!phrase) return;
    const old = phrase;
    phrase = null;
    clearInterval(old.timer);
    const now = context.currentTime;
    // The final gain includes the echo return, so no tail leaks into a listening prompt.
    old.output.gain.cancelScheduledValues(now);
    if (quiet || document.hidden || disposed) {
      old.output.gain.setValueAtTime(0, now);
    } else {
      old.output.gain.setValueAtTime(old.output.gain.value, now);
      old.output.gain.linearRampToValueAtTime(0, now + .045);
    }
    for (const source of old.sources) {
      try { source.stop(now + .05); } catch {}
    }
    setTimeout(() => { for (const node of old.nodes) node.disconnect(); }, 80);
  }

  function makePhrase() {
    const output = context.createGain();
    const tone = context.createBiquadFilter();
    const echo = context.createDelay(1);
    const echoLevel = context.createGain();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    tone.Q.value = .5;
    output.gain.value = .68;
    echo.delayTime.value = beatTime * .63;
    echoLevel.gain.value = .105;
    tone.connect(output);
    tone.connect(echo).connect(echoLevel).connect(output);
    output.connect(context.destination);
    return { output, tone, sources: new Set(), nodes: [tone, echo, echoLevel, output], timer: 0, start: context.currentTime + .04 };
  }

  function note(pitch, when, duration, level, bass = false) {
    const active = phrase;
    const voice = context.createOscillator();
    const envelope = context.createGain();
    const end = when + duration;
    const attack = bass ? .075 : .029;
    if (bass) voice.type = 'sine';
    else voice.setPeriodicWave(wave);
    voice.frequency.value = 440 * Math.pow(2, (pitch - 69) / 12);
    envelope.gain.setValueAtTime(.00003, when);
    envelope.gain.linearRampToValueAtTime(level, when + attack);
    envelope.gain.exponentialRampToValueAtTime(level * .41, when + Math.min(.34, duration * .55));
    envelope.gain.exponentialRampToValueAtTime(.00005, end + .4);
    voice.connect(envelope).connect(active.tone);
    active.sources.add(voice);
    voice.onended = () => { active.sources.delete(voice); voice.disconnect(); envelope.disconnect(); };
    voice.start(when);
    voice.stop(end + .45);
  }

  function schedule() {
    if (!phrase || phrase.start > context.currentTime + .28) return;
    const at = Math.max(phrase.start, context.currentTime + .015);
    const index = nextBar % bars.length;
    const bar = bars[index];
    const answering = Math.floor(nextBar / bars.length) % 2;
    note(bar.bass, at, beatTime * 2.7, .095, true);
    bar.chord.forEach((pitch, i) => {
      const rolled = i * (answering ? .019 : .026);
      note(pitch, at + beatTime * (index % 2 ? .52 : .12) + rolled, beatTime * 2.35, .034 - i * .002);
    });
    const melody = answering ? reply[index] : bar.lead;
    for (const [offset, pitch, length] of melody) note(pitch, at + offset * beatTime, length * beatTime, .076);
    phrase.start = at + 4 * beatTime;
    nextBar++;
  }

  function beginIfReady() {
    if (!phrase && wanted() && context?.state === 'running') {
      phrase = makePhrase();
      schedule();
      phrase.timer = setInterval(schedule, 110);
    }
    notify();
  }

  async function reconcile() {
    const token = ++revision;
    if (!wanted()) {
      stopPhrase();
      notify();
      return;
    }
    try {
      if (!context) {
        context = new AudioEngine();
        const real = new Float32Array(8);
        const imag = new Float32Array([0, 1, .27, .13, .065, .034, .018, .009]);
        wave = context.createPeriodicWave(real, imag);
        context.onstatechange = () => {
          if (disposed) return;
          if (context.state !== 'running') { stopPhrase(); notify(); }
          else beginIfReady();
        };
      }
      if (context.state !== 'running') await context.resume();
      if (token === revision) beginIfReady();
    } catch {
      if (token !== revision || disposed) return;
      stopPhrase();
      enabled = false;
      notify();
    }
  }

  function toggle() {
    if (disposed || !AudioEngine) return;
    entered = true;
    enabled = !enabled;
    try { localStorage.setItem(preference, enabled ? 'on' : 'off'); } catch {}
    return reconcile();
  }

  function acceptGesture() {
    if (disposed) return;
    entered = true;
    return reconcile();
  }

  function setQuiet(value) {
    const next = Boolean(value);
    if (quiet === next || disposed) return;
    quiet = next;
    if (!wanted()) { ++revision; stopPhrase(); notify(); }
    else return reconcile();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    ++revision;
    document.removeEventListener('visibilitychange', reconcile);
    stopPhrase();
    if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
    }
    notify();
  }

  document.addEventListener('visibilitychange', reconcile);
  notify();
  return { acceptGesture, toggle, setQuiet, dispose };
}
