// A short, readable English text stays plain text for touch readers. Keyboard
// users get one entry point instead of a Tab stop for every word.
const WORDS = /\b(?:take\s+care\s+of|be\s+keen\s+on|look\s+after|put\s+off|take\s+off|give\s+up|save\s+up|bring\s+up)\b|[A-Za-z]+(?:['’-][A-Za-z]+)*/giu;
const installed = new WeakSet();

export function englishTextHelpMarkup(value, escapeHtml, {
  context = value, visibleText = true, showToggle = true, displayHtml = null,
} = {}) {
  const text = String(value || '');
  const matches = [...text.matchAll(WORDS)].filter((match) => match[0].length <= 64);
  if (!matches.length) return visibleText ? escapeHtml(text) : '';
  const encoded = escapeHtml(encodeURIComponent(String(context || text)));
  const distinct = [...new Set(matches.map((match) => match[0]))];
  const encodedWords = escapeHtml(encodeURIComponent(JSON.stringify(distinct)));
  return (visibleText ? `<span class="aisy-help-text" tabindex="-1" data-context="${encoded}">${displayHtml ?? escapeHtml(text)}</span>` : '')
    + (showToggle ? '<button type="button" class="aisy-help-toggle" aria-expanded="false">Помощь с текстом</button>'
      + `<span class="aisy-help-choices" data-context="${encoded}" data-words="${encodedWords}" hidden></span>` : '');
}

function wordAtPoint(event, host) {
  const selection = document.getSelection();
  if (selection?.toString() && host.contains(selection.anchorNode)) return null;
  const absoluteOffset=(node,offset)=>{const range=document.createRange();range.selectNodeContents(host);
    range.setEnd(node,offset);return range.toString().length};
  const point = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  let offset = point && host.contains(point.offsetNode) ? absoluteOffset(point.offsetNode,point.offset) : null;
  if (offset == null) {
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (range && host.contains(range.startContainer)) offset = absoluteOffset(range.startContainer,range.startOffset);
  }
  if (offset == null) return null;
  const words = [...(host.textContent || '').matchAll(WORDS)];
  return words.find((match) => offset >= match.index && offset <= match.index + match[0].length)?.[0]
    || words.filter((match) => match.index < offset).at(-1)?.[0] || null;
}

export function attachEnglishTextHelp(root, onLookup) {
  if (!root || installed.has(root)) return;
  installed.add(root);
  root.addEventListener('click', (event) => {
    const toggle = event.target.closest?.('.aisy-help-toggle');
    if (toggle && root.contains(toggle)) {
      const choices = toggle.nextElementSibling;
      if (!choices?.classList.contains('aisy-help-choices')) return;
      choices.hidden = !choices.hidden;
      toggle.setAttribute('aria-expanded', String(!choices.hidden));
      if (choices.hidden) choices.replaceChildren();
      else {
        let words=[];
        try { words=JSON.parse(decodeURIComponent(choices.dataset.words||'')); } catch { return; }
        choices.replaceChildren(...words.map((word) => {
          const button=document.createElement('button');button.type='button';button.className='aisy-help-choice';
          button.dataset.word=word;button.setAttribute('aria-label',`Перевести ${word}`);button.textContent=word;
          return button;
        }));
        choices.querySelector('button')?.focus();
      }
      return;
    }
    const choice = event.target.closest?.('.aisy-help-choice');
    if (choice && root.contains(choice)) {
      onLookup(choice.dataset.word, choice.parentElement.dataset.context);
      return;
    }
    const text = event.target.closest?.('.aisy-help-text');
    if (!text || !root.contains(text)) return;
    const word = wordAtPoint(event, text);
    if (!word) return;
    text.focus({ preventScroll: true });
    onLookup(word, text.dataset.context);
  });
}
