import { isAdaptiveLaunchDescriptor } from './adaptive-activity-contract.js';
import { nav } from './router.js';

async function consumeDescriptor(launch, contentRef, options = {}) {
  if (typeof options.authorityCurrent === 'function' && options.authorityCurrent() !== true) return false;
  switch (launch.kind) {
    case 'vocabulary_practice':
      return typeof window.launchVocabularyPractice === 'function'
        && await window.launchVocabularyPractice(launch.mode, launch.topicId, options) === true;
    case 'grammar_practice':
      return typeof window.launchGrammarPractice === 'function'
        && await window.launchGrammarPractice(launch.topicId, contentRef, options) === true;
    case 'grammar_mission': {
      const screen = await import('./screens/grammar.js');
      const mission = await import('./grammar-mission-view.js');
      if (typeof screen.gMap !== 'function' || launch.topicId !== 3) return false;
      screen.gMap();
      // The adaptive runtime holds the owner lock until this launch returns. The mission
      // journal uses that same lock, so issue work must begin on the next task.
      setTimeout(async () => {
        const originalVisit = () => (typeof options.navigationCurrent !== 'function'
          || options.navigationCurrent() === true)
          && (typeof options.ownerAuthorized !== 'function' || options.ownerAuthorized() === true);
        try {
          if (!originalVisit()) return;
          await mission.refreshEntry({ fromPlan: true });
          if (!originalVisit()) return;
          document.querySelector('#scr3 [data-gm-entry] .gm-entry-button')?.click();
        } catch (_) { /* The grammar entry remains available for an explicit retry. */ }
      }, 0);
      return true;
    }
    case 'exam_workflow':
      return typeof window.launchGrammarExam === 'function'
        && await window.launchGrammarExam(contentRef, options) === true;
    case 'reading_mode':
      return typeof window.launchReadingPractice === 'function'
        && await window.launchReadingPractice(launch.mode, launch.cefr, contentRef, options) === true;
    case 'listening_mode':
      return typeof window.launchListeningPractice === 'function'
        && await window.launchListeningPractice(launch.mode, contentRef, options) === true;
    case 'writing_task':
      return typeof window.launchWritingTask === 'function'
        && window.launchWritingTask(launch.taskType, launch.taskId, options) === true;
    case 'speaking_task':
      return typeof window.launchSpeakingTask === 'function'
        && await window.launchSpeakingTask(launch.taskNumber, contentRef, options) === true;
    case 'voice_tutor_recovery': {
      const screen = document.getElementById(launch.screenId);
      if (!screen) return false;
      screen.dataset.adaptiveRecoverySkillId = launch.skillId;
      screen.dataset.adaptiveRecoveryRepeatId = launch.repeatId;
      screen.dataset.adaptiveRecoveryTaskId = launch.taskId;
      window.dispatchEvent(new CustomEvent('adaptive-recovery-launch', {
        detail: { skillId: launch.skillId, repeatId: launch.repeatId, taskId: launch.taskId },
      }));
      return true;
    }
    default:
      return false;
  }
}

export function launchAdaptiveActivity(launch, contentRef, authorityCurrent = null, { adaptiveBinding = null } = {}) {
  if (!isAdaptiveLaunchDescriptor(launch) || typeof contentRef !== 'string') {
    return Promise.resolve(false);
  }
  const grammarMission = launch.kind === 'grammar_mission';
  const ownerAuthorized = () => {
    try { return typeof authorityCurrent !== 'function' || authorityCurrent() === true; } catch { return false; }
  };
  if (!ownerAuthorized()) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const controller = new AbortController();
    let navigation = null;
    const authorized = () => !settled && !controller.signal.aborted && ownerAuthorized();
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        controller.abort();
        if (navigation && typeof navigation.cancel === 'function') navigation.cancel();
        resolve(false);
      }
    }, grammarMission ? 20_000 : 8_000);
    const cancel = () => {
      controller.abort();
      clearTimeout(timeout);
      if (!settled) { settled = true; resolve(false); }
    };
    navigation = nav(launch.screenId, async (navigationCurrent) => {
      const commitAllowed = () => authorized()
        && (typeof navigationCurrent !== 'function' || navigationCurrent() === true);
      if (!commitAllowed()) {
        clearTimeout(timeout);
        settled = true;
        resolve(false);
        return;
      }
      let launched = false;
      try { launched = await consumeDescriptor(launch, contentRef, { signal: controller.signal, authorityCurrent: commitAllowed, ownerAuthorized, navigationCurrent, adaptiveBinding }); } catch { launched = false; }
      if (!commitAllowed()) launched = false;
      if (launched) {
        const screen = document.getElementById(launch.screenId);
        if (screen) {
          screen.dataset.adaptiveLaunchKind = launch.kind;
          screen.dataset.adaptiveLaunchContentRef = contentRef;
        }
      }
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve(launched);
      }
    }, { beforeCommit: grammarMission ? ownerAuthorized : authorized, onCancel: cancel, signal: controller.signal });
  });
}
