/**
 * Functionality: shows a long list by making only the rows in view, plus some above and below. The others are empty space.
 * Parameters: the scrolling element, the list of rows with a key each, and a function that makes the element of a row.
 * Outputs: { setRows, redraw, scrollTo, indexOf, elementOf, focus }.
 * Fallback: rows may differ in height. A row counts as ROW_HEIGHT until it was in view; what is in view stays where it is
 * when the rows above it turn out to be higher.
 */

const ROW_HEIGHT = 27, EXTRA = 400, HEIGHT_UNKNOWN = 800;

export function createRowWindow(target, makeRow) {
  const above = space(), below = space(), heights = new Map();
  let rows = [], places = new Map(), tops = new Float64Array(1), from = 0, to = 0, made = new Map(), focusKey = '', width = 0;

  const locate = () => {
    tops = new Float64Array(rows.length + 1);
    for (let i = 0; i < rows.length; i += 1) tops[i + 1] = tops[i] + (heights.get(rows[i].key) ?? ROW_HEIGHT);
  };
  // The last row that starts at or above y.
  const rowAt = (y) => { let low = 0, high = rows.length - 1; while (low < high) { const middle = (low + high + 1) >> 1; if (tops[middle] <= y) low = middle; else high = middle - 1; } return low; };
  const viewHeight = () => target.clientHeight || HEIGHT_UNKNOWN;

  function draw(renew) {
    const top = target.scrollTop, end = top + viewHeight();
    if (!renew && from <= rowAt(top) && (to >= rows.length || tops[to] >= end)) return;
    const active = document.activeElement, hadFocus = active === target || (target.contains(active) && active !== document.body);
    if (hadFocus && active !== target) focusKey = active.closest('[data-row-key]')?.dataset.rowKey || '';
    if (renew) made = new Map();
    for (let tries = 0; tries < 3; tries += 1) {
      from = rows.length ? rowAt(Math.max(0, target.scrollTop - EXTRA)) : 0;
      to = rows.length ? Math.min(rows.length, rowAt(target.scrollTop + viewHeight() + EXTRA) + 1) : 0;
      const next = new Map();
      for (const row of rows.slice(from, to)) next.set(row.key, made.get(row.key) || makeRow(row));
      made = next;
      above.style.height = `${tops[from]}px`; below.style.height = `${tops[rows.length] - tops[to]}px`;
      target.replaceChildren(above, ...made.values(), below);
      if (!measure()) break;
    }
    if (hadFocus && focusKey) focus(focusKey);
  }

  // Takes the real heights over. True when that changed the place of something.
  function measure() {
    if (!target.clientHeight) return false;
    const anchor = rows.length ? rowAt(target.scrollTop) : 0, inside = target.scrollTop - tops[anchor];
    let changed = false;
    for (const [key, element] of made) { const height = element.offsetHeight; if (height && height !== (heights.get(key) ?? ROW_HEIGHT)) { heights.set(key, height); changed = true; } }
    if (!changed) return false;
    locate();
    above.style.height = `${tops[from]}px`; below.style.height = `${tops[rows.length] - tops[to]}px`;
    if (Math.abs(target.scrollTop - tops[anchor] - inside) > 0.5) target.scrollTop = tops[anchor] + inside;
    return tops[to] < target.scrollTop + viewHeight() && to < rows.length;
  }

  // Keeps the focus with its row. When that row is out of view, the list has it, so that the arrow keys go on from there.
  function focus(key) {
    focusKey = key;
    const button = made.get(key)?.querySelector('[role="treeitem"]');
    (button || target).focus({ preventScroll: true });
  }

  const onScroll = () => draw(false);
  target.addEventListener('scroll', onScroll, { passive: true });
  // In a panel of another width the names break elsewhere.
  new ResizeObserver(() => { if (target.clientWidth !== width) { width = target.clientWidth; heights.clear(); locate(); draw(true); } else draw(false); }).observe(target);
  target.tabIndex = -1;

  return {
    setRows(list) { rows = list; places = new Map(list.map((row, i) => [row.key, i])); locate(); draw(true); },
    // For another model: its rows start at the top, and nothing is known of their heights.
    reset() { heights.clear(); focusKey = ''; target.scrollTop = 0; },
    rows: () => rows,
    indexOf: (key) => places.get(key) ?? -1,
    elementOf: (key) => made.get(key) || null,
    focusKey: () => focusKey,
    focus,
    // Brings a row into view: to the middle, or as little as needed. A row that is in view already stays where it is.
    scrollTo(key, middle = true) {
      const i = places.get(key);
      if (i === undefined) return false;
      for (let tries = 0; tries < 3; tries += 1) { // The heights on the way there may still be guesses.
        const top = target.scrollTop, height = viewHeight();
        if (tops[i] >= top && tops[i + 1] <= top + height) break;
        target.scrollTop = middle ? (tops[i] + tops[i + 1] - height) / 2 : tops[i] < top ? tops[i] : tops[i + 1] - height;
        draw(false);
      }
      return true;
    },
  };
}

function space() { const element = document.createElement('div'); element.className = 'json-viewer-tree-space'; element.setAttribute('aria-hidden', 'true'); return element; }
