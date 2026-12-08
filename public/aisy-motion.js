// Finite page-edge motion. Controls and screen content are visible before animations run.
export function installAisyMotion({ document: documentRef, registerRouteHook }) {
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  let scrollFrame = 0;
  const allowed = () => !media.matches && !documentRef.hidden;
  function stop() { animations.forEach(animation => animation.cancel()); animations.clear(); }
  function move(element, frames, duration = 260) {
    if (!element?.animate || !allowed()) return;
    const animation = element.animate(frames, { duration, easing:'cubic-bezier(.16,1,.3,1)' });
    animations.add(animation);
    animation.finished.then(() => animations.delete(animation), () => animations.delete(animation));
  }
  registerRouteHook((screenId, previous) => {
    stop();
    if (!previous || previous === screenId || screenId === 'scr16') return;
    const screen = documentRef.getElementById(screenId);
    if (!screen || screen.matches('[data-first-launch-screen]')) return;
    const forward = !['scr1','aisy-practice','aisy-ege','scr10','scr11'].includes(screenId);
    move(screen,forward
      ?[{opacity:.78,transform:'translateX(12px)'},{opacity:1,transform:'translateX(0)'}]
      :[{opacity:.78},{opacity:1}],forward?300:220);
  });
  documentRef.addEventListener('toggle', event => {
    const details = event.target;
    if (!details?.matches?.('details[open]') || !details.closest('.screen.on')) return;
    if (details.closest('#scr16, #adaptive_diagnostic, #privacySheet, dialog')) return;
    const surface = [...details.children].find(node => node.tagName !== 'SUMMARY');
    move(surface, [{ opacity:.6, transform:'translateY(-7px)' }, { opacity:1, transform:'none' }], 320);
  }, true);
  documentRef.addEventListener('scroll', event => {
    if (scrollFrame || !allowed() || !event.target?.matches?.('#scr1.on, #scr1.on .today, #aisy-practice.on')) return;
    const screen = event.target;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const art = screen.querySelector('.aisy-illustration--hero');
      if (art) art.style.setProperty('--asya-depth-offset', `${Math.min(6, screen.scrollTop * .018)}px`);
    });
  }, { capture:true, passive:true });
  const suspend = () => { if (!allowed()) { stop(); cancelAnimationFrame(scrollFrame); scrollFrame=0; } };
  media.addEventListener?.('change', suspend);
  documentRef.addEventListener('visibilitychange', suspend);
}
