// Temporary CI146 failure evidence; remove after the written transition cause is established.
// No successful transition invokes this function.
export async function captureWrittenNavigationFailure(page, expectedPosition, pageErrors = []) {
  let deadline;
  try {
    const dom = await Promise.race([
      page.evaluate((expected) => {
        const visible = (node) => Boolean(node && node.getClientRects().length
          && getComputedStyle(node).visibility !== 'hidden'
          && getComputedStyle(node).display !== 'none');
        const taskPosition = (node) => {
          const candidate = Number(node?.getAttribute('data-ege-position'));
          return Number.isInteger(candidate) && candidate >= 1 && candidate <= 42 ? candidate : null;
        };
        const ariaState = (node, name) => {
          const value = node?.getAttribute(name);
          return ['true', 'false', 'page', 'step', 'location', 'date', 'time'].includes(value) ? value : null;
        };
        const active = document.activeElement;
        const area = document.querySelector('#scr16.on #ege_mock_area');
        const headings = [...(area?.querySelectorAll('h1,h2,h3,[role="heading"]') || [])]
          .filter(visible).slice(0, 5).map((node) => {
            const label = String(node.textContent || '').trim();
            return /^Задание (?:[1-9]|[1-3][0-9]|4[0-2])$/u.test(label) ? label : '<other heading>';
          });
        const buttons = [...document.querySelectorAll('.ege-mock__review [data-ege-position]')]
          .filter((node) => taskPosition(node) === expected || node === active
            || (ariaState(node, 'aria-current') && ariaState(node, 'aria-current') !== 'false'))
          .slice(0, 5).map((node) => ({
            position: taskPosition(node), visible: visible(node), focused: node === active,
            connected: node.isConnected, disabled: Boolean(node.disabled),
            ariaCurrent: ariaState(node, 'aria-current'), ariaPressed: ariaState(node, 'aria-pressed'),
          }));
        return {
          expectedPosition: expected,
          screens: [...document.querySelectorAll('.screen.on')].slice(0, 5).map((node) => (
            /^(?:scr[0-9]+|aisy-[a-z-]+)$/u.test(node.id) ? node.id : '<other screen>'
          )),
          mockVisible: visible(document.querySelector('#scr16.on')),
          headings,
          focus: {
            tag: active?.tagName || null, position: taskPosition(active),
            inMock: Boolean(active?.closest('#scr16')),
            connected: Boolean(active?.isConnected),
          },
          buttons,
        };
      }, expectedPosition),
      new Promise((resolve) => {
        deadline = setTimeout(() => resolve({ unavailable: 'diagnostic-deadline' }), 750);
      }),
    ]);
    return {
      ...dom,
      pageErrors: {
        count: pageErrors.length,
        // Error strings can contain request tokens or answer text. Emit only stable categories.
        recentCategories: pageErrors.slice(-5).map((message) => (
          /^(?:Uncaught )?(TypeError|ReferenceError|SyntaxError|RangeError)\b/u.exec(String(message))?.[1]
          || 'uncategorized'
        )),
      },
    };
  } catch {
    return { unavailable: 'diagnostic-read-failed', pageErrorCount: pageErrors.length };
  } finally {
    clearTimeout(deadline);
  }
}

// Keep the exact failure branch testable without requiring a browser in the unit suite.
export async function rethrowWrittenNavigationFailure(error, page, position, pageErrors, write = console.error) {
  try {
    const diagnostic = await captureWrittenNavigationFailure(page, position, pageErrors);
    write('[DEBUG-ci146-written-navigation]', JSON.stringify(diagnostic));
  } catch {
    // Evidence collection or publication must never replace the original transition failure.
  }
  throw error;
}
