import { currentOwnerBinding } from '../app.js';
import { cur, nav } from '../router.js';

// Profile can open the album before the pupil has ever opened Words.
export function wShowAchievements() {
  const authority = currentOwnerBinding();
  if (!authority) return;
  const origin = cur();
  return nav('scr17', null, {
    backToPreviousLabel: origin === 'scr11' ? 'Назад к профилю' : 'Назад к словам',
    beforeCommit: () => {
      const owner = currentOwnerBinding();
      return cur() === origin && owner?.username === authority.username && owner.generation === authority.generation;
    },
  });
}
