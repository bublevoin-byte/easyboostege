// Approved Asya assets. This module renders decoration; it never decides learner results.
const SCENES = new Set(['welcome','route-guide','choose','return-book','words','grammar','reading',
  'listening','writing','speaking','exam-ready','progress-folder','explain','thinking','success',
  'empty','recovery','access','pause','neutral','listen-portrait']);
const SIZES = new Set(['hero','section','small']);
const escape = value => String(value).replace(/[&<>"']/g, char => (
  { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]
));

export function illustrationMarkup(scene, { size = 'section', eager = false, className = '' } = {}) {
  if (!SCENES.has(scene)) return '';
  const resolvedSize = SIZES.has(size) ? size : 'section';
  const classes = String(className).split(/\s+/).filter(name => /^[a-zA-Z][\w-]*$/.test(name)).join(' ');
  const height = scene === 'neutral' ? 960 : scene === 'listen-portrait' ? 598 : 640;
  const sizes = resolvedSize === 'small' ? '(max-width: 640px) 72px, 100px'
    : resolvedSize === 'hero' ? '(max-width: 640px) 190px, 370px' : '(max-width: 640px) 150px, 260px';
  return `<figure class="aisy-illustration aisy-illustration--${resolvedSize}${classes ? ' '+escape(classes) : ''}" data-asya-scene="${scene}" data-asya-size="${resolvedSize}" aria-hidden="true"><img src="/assets/asya/${scene}-320.webp" srcset="/assets/asya/${scene}-320.webp 320w, /assets/asya/${scene}-640.webp 640w" sizes="${sizes}" width="640" height="${height}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" data-asya-image="${scene}" draggable="false"></figure>`;
}

export function setIllustration(host, scene, options = {}) {
  if (!host || typeof host.replaceChildren !== 'function') return null;
  const markup = illustrationMarkup(scene, options);
  if (!markup) { host.replaceChildren(); host.hidden = true; delete host.dataset.asyaKey; return null; }
  host.hidden = false;
  const key = [scene, options.size || 'section', options.className || '', !!options.eager].join(':');
  if (host.dataset.asyaKey === key && host.firstElementChild) return host.firstElementChild;
  host.innerHTML = markup;
  host.dataset.asyaKey = key;
  return host.firstElementChild;
}

export function installIllustrationFallback(documentRef = document) {
  const failed = event => {
    const img = event.target;
    if (!img?.matches?.('img[data-asya-image]')) return;
    if (img.srcset && !img.dataset.asyaRetried) {
      img.dataset.asyaRetried = 'true';
      img.removeAttribute('srcset');
      img.src = `/assets/asya/${img.dataset.asyaImage}-320.webp`;
    } else {
      const figure = img.closest('.aisy-illustration');
      if (figure) figure.hidden = true;
      else img.hidden = true;
    }
  };
  documentRef.addEventListener('error', failed, true);
  return () => documentRef.removeEventListener('error', failed, true);
}
