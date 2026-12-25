import { loadStickyState, state, setActiveTab } from './state.js';
import { RuntimeEvents } from '../contracts/runtime-events.js';
import { emit, on } from './event-bus.js';
import { hideLoading } from './loading.js';
import { keep, readKept } from '../stage/files/FormerName.js';
import { initDevDebugWindow } from '../debug/dev-debug-window.js';

export const STANDALONE_APP = Object.freeze({
  id: 'plant-viewer',
  name: '3D Plant Viewer',
  subtitle: 'UXML, RVM and staged JSON',
  defaultTab: 'viewer3d-json',
});

const APP_ICON_URL = new URL('../assets/app-icon.svg?v=20261225-plant-viewer-1', import.meta.url).href;
const ACTIVE_TAB_KEY = 'activeTabId';
// The tabs "3D Viewer" and "3D RVM Viewer" are gone. A browser that remembers one of them opens this one.
const TAB_ID_ALIASES = new Map([
  ['viewer3d', 'viewer3d-json'],
  ['viewer3d-rvm', 'viewer3d-json'],
]);
const TAB_ICON_SVGS = Object.freeze({
  cube: '<path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  elbow: '<path d="M3 5.5v7M6 6.5h4.5a7 7 0 0 1 7 7V18M6 11.5h4.5a2 2 0 0 1 2 2V18M11.5 21h7M3 6.5h3M3 11.5h3M12.5 18v3M17.5 18v3"/>',
});

export const STANDALONE_TABS = Object.freeze([
  { id: 'viewer3d-json', label: '3D Plant Viewer', icon: 'elbow', load: () => import('../tabs/viewer3d-json-tab-renderer.js?v=standalone-1').then((module) => pickRenderer(module, 'renderViewer3DJson', 'viewer3d-json')) }
]);
const TAB_GROUPS = Object.freeze([
  { label: 'Viewers', ids: ['viewer3d-json'] }
]);
let activeTabDestroy = null;
let appDestroy = null;

function cleanupActiveTab() {
  if (!activeTabDestroy) return;
  try { activeTabDestroy(); } catch (error) { console.warn('Tab cleanup failed', error); }
  activeTabDestroy = null;
}

function hideStartupOverlay() {
  try { hideLoading(); } catch {}
  const overlay = document.getElementById('app-loading-overlay');
  if (!overlay) return;
  overlay.classList.remove('is-visible');
  overlay.setAttribute('aria-hidden', 'true');
}

function pickRenderer(module, exportName, tabId) {
  const renderer = module?.[exportName];
  if (typeof renderer !== 'function') throw new Error(`Tab ${tabId} did not export renderer ${exportName}`);
  return renderer;
}

function createAppShell(root) {
  root.innerHTML = '';
  const shell = document.createElement('div');
  shell.className = 'app-shell';
  const nav = document.createElement('nav');
  nav.className = 'app-nav';
  nav.setAttribute('aria-label', 'Application tabs');
  const content = document.createElement('main');
  content.className = 'app-content';
  shell.append(nav, content);
  root.appendChild(shell);
  return { nav, content };
}

function tabGroupFor(tabId) {
  return TAB_GROUPS.find((group) => group.ids.includes(tabId))?.label || '';
}

function createBrandRail() {
  const brand = document.createElement('div');
  brand.className = 'app-brand-rail';
  brand.setAttribute('aria-label', STANDALONE_APP.name);
  const icon = document.createElement('img');
  icon.className = 'app-brand-icon';
  icon.src = APP_ICON_URL;
  icon.alt = '';
  icon.decoding = 'async';
  icon.loading = 'eager';
  icon.setAttribute('aria-hidden', 'true');
  const copy = document.createElement('div');
  copy.className = 'app-brand-copy';
  const title = document.createElement('div');
  title.className = 'app-brand-title';
  title.textContent = STANDALONE_APP.name;
  const sub = document.createElement('div');
  sub.className = 'app-brand-subtitle';
  sub.textContent = STANDALONE_APP.subtitle;
  copy.append(title, sub);
  brand.append(icon, copy);
  return brand;
}

function createTabIcon(tab) {
  const iconKey = tab.icon || 'cube';
  const span = document.createElement('span');
  span.className = `app-tab-icon app-tab-icon-${iconKey}`;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" focusable="false" role="img"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${TAB_ICON_SVGS[iconKey] || TAB_ICON_SVGS.cube}</g></svg>`;
  return span;
}

function renderNav(nav, tabs, content) {
  nav.innerHTML = '';
  nav.appendChild(createBrandRail());
  const groups = [];
  for (const tab of tabs) {
    const label = tabGroupFor(tab.id);
    let group = groups.find((entry) => entry.label === label);
    if (!group) {
      group = { label, tabs: [] };
      groups.push(group);
    }
    group.tabs.push(tab);
  }
  groups.forEach((group) => {
    const section = document.createElement('section');
    section.className = 'app-nav-group';
    if (group.label) {
      const heading = document.createElement('div');
      heading.className = 'app-nav-group-label';
      heading.textContent = group.label;
      section.appendChild(heading);
    }
    group.tabs.forEach((tab) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'app-tab';
      button.dataset.tab = tab.id;
      button.dataset.group = group.label || '';
      button.appendChild(createTabIcon(tab));
      const label = document.createElement('span');
      label.textContent = tab.label;
      button.appendChild(label);
      button.addEventListener('click', () => requestTabSwitch(tab.id));
      section.appendChild(button);
    });
    nav.appendChild(section);
  });
  updateActiveTabButton(nav, state.activeTabId);
  content.setAttribute('data-active-tab', state.activeTabId || '');
}

function updateActiveTabButton(nav, tabId) {
  nav.querySelectorAll('.app-tab').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === tabId));
}

function normalizeTabId(value) {
  const text = String(value || '').trim();
  return TAB_ID_ALIASES.get(text) || text;
}

function persistActiveTab(tabId) {
  try { keep(ACTIVE_TAB_KEY, tabId); } catch {}
}

function readPersistedActiveTab(tabs) {
  try {
    const stored = normalizeTabId(readKept(ACTIVE_TAB_KEY));
    if (stored && tabs.some((tab) => tab.id === stored)) return stored;
  } catch {}
  return null;
}

function requestTabSwitch(tabId) {
  const normalized = normalizeTabId(tabId);
  if (!normalized) return;
  setActiveTab(normalized);
}

async function renderActiveTab(content, nav, tabs) {
  cleanupActiveTab();
  const active = tabs.find((tab) => tab.id === state.activeTabId) || tabs[0];
  if (!active) return;
  if (state.activeTabId !== active.id) state.activeTabId = active.id;
  persistActiveTab(active.id);
  updateActiveTabButton(nav, active.id);
  content.setAttribute('data-active-tab', active.id);
  content.innerHTML = '<div class="tab-loading">Loading...</div>';
  try {
    const renderer = await active.load();
    content.innerHTML = '';
    const maybeDestroy = renderer(content, { state, emit, on, setActiveTab: requestTabSwitch });
    activeTabDestroy = typeof maybeDestroy === 'function' ? maybeDestroy : null;
    emit(RuntimeEvents.TAB_RENDERED, { id: active.id });
  } catch (error) {
    console.error(`Failed to render tab ${active.id}`, error);
    content.innerHTML = `<div class="tab-error"><h2>Could not load ${active.label}</h2><pre>${String(error?.message || error)}</pre></div>`;
  }
}

export async function init(root) {
  if (!root) throw new Error('App root is required');
  loadStickyState();
  const { nav, content } = createAppShell(root);
  const tabs = STANDALONE_TABS;
  const persisted = readPersistedActiveTab(tabs);
  if (persisted) state.activeTabId = persisted;
  if (!state.activeTabId || !tabs.some((tab) => tab.id === state.activeTabId)) state.activeTabId = tabs[0]?.id || STANDALONE_APP.defaultTab;
  renderNav(nav, tabs, content);
  hideStartupOverlay();
  initDevDebugWindow();
  const offChanged = on(RuntimeEvents.TAB_CHANGED, (payload = {}) => {
    const tabId = normalizeTabId(payload?.tabId || payload?.id);
    if (tabId && tabs.some((tab) => tab.id === tabId)) state.activeTabId = tabId;
    renderActiveTab(content, nav, tabs);
  });
  const offRequested = on(RuntimeEvents.TAB_CHANGE_REQUESTED, (payload = {}) => requestTabSwitch(payload?.tabId || payload?.id));
  const onWindowSwitch = (event) => requestTabSwitch(event?.detail?.tabId || event?.detail?.id);
  window.addEventListener('app:switch-tab', onWindowSwitch);
  appDestroy = () => {
    offChanged?.();
    offRequested?.();
    window.removeEventListener('app:switch-tab', onWindowSwitch);
    cleanupActiveTab();
  };
  await renderActiveTab(content, nav, tabs);
}

export function destroy() {
  appDestroy?.();
  appDestroy = null;
}
