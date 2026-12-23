/**
 * Functionality: keeps the command ribbon on one row by moving groups that do not fit into a More menu.
 * Parameters: the ribbon element, with its command groups as children in priority order.
 * Outputs: a dispose function. Groups keep their elements, so listeners delegated on the ribbon still work.
 * Fallback: with enough width every group stays on the ribbon and the More button is hidden.
 */

export function attachToolbarOverflow(ribbon) {
  const groups = [...ribbon.children];
  const more = document.createElement('div');
  more.className = 'json-viewer-more';
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.className = 'json-viewer-more-toggle'; toggle.textContent = 'More ▾';
  toggle.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div');
  menu.className = 'json-viewer-more-menu'; menu.hidden = true;
  more.append(toggle, menu);
  ribbon.append(more);

  const setOpen = (open) => { menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); };
  let width = -1;
  const layout = () => {
    if (ribbon.clientWidth === width) return;
    width = ribbon.clientWidth;
    more.hidden = true;
    for (const group of groups) more.before(group);
    if (ribbon.scrollWidth <= width) return setOpen(false);
    more.hidden = false;
    for (let i = groups.length - 1; i > 0 && ribbon.scrollWidth > width; i -= 1) menu.prepend(groups[i]);
    toggle.title = `More tools: ${[...menu.children].map((group) => group.firstElementChild.textContent).join(', ')}`;
  };
  const onClick = (event) => {
    if (event.target === toggle) setOpen(menu.hidden);
    else if (event.target.closest('.json-viewer-more-menu [data-action]:not([data-action^="explode"])')) setOpen(false);
  };
  const onKeyDown = (event) => { if (event.key === 'Escape' && !menu.hidden) { event.stopPropagation(); setOpen(false); toggle.focus(); } };
  const onOutside = (event) => { if (!more.contains(event.target)) setOpen(false); };
  ribbon.addEventListener('click', onClick);
  more.addEventListener('keydown', onKeyDown);
  document.addEventListener('pointerdown', onOutside);
  const observer = new ResizeObserver(layout);
  observer.observe(ribbon);
  return () => { observer.disconnect(); document.removeEventListener('pointerdown', onOutside); };
}
