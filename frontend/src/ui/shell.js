/**
 * Habbit Master UI Shell (SPEC §8, §10)
 * Builds header, sync status indicator, tab container, bottom nav, and floating toasts.
 */

import { getSyncStatus, onSyncStatus, syncNow } from '../data/sync.js';
import { today, msUntilNextDay } from '../domain/day.js';
import { computeAppHeight, isIOSStandalone } from './viewport.js';

/**
 * @typedef {{ title: string, icon: string, activeIcon?: string, mount: (el: HTMLElement) => (() => void) | void }} TabDescriptor
 */

/** @type {Record<string, TabDescriptor>} */
const registeredTabs = {};

let currentTab = null;
let currentCleanup = null;
let lastRenderedDay = null;
let midnightTimeout = null;

let shellMounted = false;
let rootElement = null;
let shellLayoutElement = null;
let headerElement = null;
let tabContentElement = null;
let bottomNavElement = null;
let syncDotElement = null;
let syncTextElement = null;
let syncBadgeElement = null;
let syncButtonElement = null;

let appHeightListenersAttached = false;
let writingFocusActive = false;
let detachWritingViewport = null;

const DEFAULT_TAB_CONTENT_CLASS =
  'flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 animate-stagger-in';
const WRITING_TAB_CONTENT_CLASS = 'flex-1 min-h-0 flex flex-col overflow-hidden';

/**
 * Dynamically synchronizes --app-height based on iOS standalone mode and orientation
 * to guarantee the entire viewport (including bottom-nav) fits full physical screen.
 */
export function syncAppHeight() {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const isStandalone = isIOSStandalone(window, navigator);
    if (!isStandalone) {
      return;
    }

    const winH = window.innerHeight || 0;
    const winW = window.innerWidth || 0;
    const screenH = (window.screen && window.screen.height) || winH;
    const screenW = (window.screen && window.screen.width) || winW;
    const isPortrait = winH >= winW;

    const appHeight = computeAppHeight({
      innerHeight: winH,
      screenHeight: screenH,
      screenWidth: screenW,
      isStandalone: true,
      isPortrait,
    });

    if (appHeight && document.documentElement && document.documentElement.style) {
      document.documentElement.style.setProperty('--app-height', appHeight);
    }
  } catch {}
}

function attachAppHeightListeners() {
  if (appHeightListenersAttached) return;
  appHeightListenersAttached = true;

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', syncAppHeight, { passive: true });
    window.addEventListener('orientationchange', syncAppHeight, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncAppHeight, { passive: true });
    }
  }
}

function getCurrentDayString() {
  try {
    return today();
  } catch {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

const UNCONFIGURED_SYNC_LABEL = 'Offline / Local';
const TOAST_POSITIONS = {
  bottom: {
    containerId: 'toast-container',
    styleProp: 'bottom',
    offset: 'calc(max(12px, env(safe-area-inset-bottom, 12px)) + 84px)',
    exitClass: 'translate-y-2',
  },
  top: {
    containerId: 'top-toast-container',
    styleProp: 'top',
    offset: 'calc(env(safe-area-inset-top, 0px) + 12px)',
    exitClass: '-translate-y-2',
  },
};

function getToastPositionConfig(position) {
  return position === 'top' ? TOAST_POSITIONS.top : TOAST_POSITIONS.bottom;
}

const TOAST_TONES = {
  neutral: {
    borderClass: 'border-[#E6E4DF] dark:border-[#33302C]',
    badgeClass: '',
  },
  rose: {
    borderClass: 'border-[#B56565] dark:border-[#C67878]',
    badgeClass: 'badge-rose',
  },
};

const TOAST_CHECK_SVG = `
<svg class="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M5 13l4 4L19 7" />
</svg>
`.trim();

/**
 * Updates header sync indicator UI
 * @param {import('../shared/contracts.js').SyncStatus} status
 */
function updateSyncIndicator(status) {
  if (!syncDotElement || !syncTextElement || !syncBadgeElement) return;

  const state = status?.state || 'not-configured';
  const pending = status?.pending || 0;

  // Reset dot styling classes
  syncDotElement.className = 'inline-block w-2.5 h-2.5 rounded-full shrink-0 transition-all';
  switch (state) {
    case 'not-configured':
      syncDotElement.classList.add('bg-zinc-400', 'dark:bg-zinc-600');
      syncTextElement.className = 'hidden min-[380px]:inline truncate max-w-[120px]';
      syncTextElement.textContent = UNCONFIGURED_SYNC_LABEL;
      break;
    case 'idle':
      syncDotElement.classList.add('bg-emerald-500', 'pulse-dot-active');
      syncTextElement.className = 'inline truncate max-w-[120px]';
      syncTextElement.textContent = 'Synced';
      break;
    case 'syncing':
      syncDotElement.classList.add('bg-amber-400', 'animate-pulse');
      syncTextElement.className = 'inline truncate max-w-[120px]';
      syncTextElement.textContent = 'Syncing...';
      break;
    case 'offline':
      syncDotElement.classList.add('bg-zinc-500');
      syncTextElement.className = 'inline truncate max-w-[120px]';
      syncTextElement.textContent = 'Offline';
      break;
    case 'error':
      syncDotElement.classList.add('bg-rose-500');
      syncTextElement.className = 'inline truncate max-w-[120px]';
      syncTextElement.textContent = 'Error';
      break;
    default:
      syncDotElement.classList.add('bg-zinc-400');
      syncTextElement.className = 'inline truncate max-w-[120px]';
      syncTextElement.textContent = state;
  }

  // Update pending badge
  if (pending > 0) {
    syncBadgeElement.textContent = pending > 99 ? '99+' : String(pending);
    syncBadgeElement.classList.remove('hidden');
  } else {
    syncBadgeElement.textContent = '';
    syncBadgeElement.classList.add('hidden');
  }
}

function getTabIconMarkup(tab, isActive) {
  return isActive && tab?.activeIcon ? tab.activeIcon : (tab?.icon || '');
}

function updateBottomNavSelection() {
  if (!bottomNavElement) return;

  const buttons = bottomNavElement.querySelectorAll('button[data-tab]');
  for (const btn of buttons) {
    const name = btn.dataset.tab;
    const isSelected = name === currentTab;
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    const iconSpan = btn.querySelector('.tab-icon');
    if (iconSpan) {
      iconSpan.innerHTML = getTabIconMarkup(registeredTabs[name], isSelected);
    }
  }
}

function renderBottomNavButtons() {
  if (!bottomNavElement) return;
  bottomNavElement.innerHTML = '';

  const track = document.createElement('div');
  track.className = 'floating-bottom-nav-track';

  const tabKeys = Object.keys(registeredTabs);
  for (const name of tabKeys) {
    const tab = registeredTabs[name];
    const label = tab.title || name;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.id = `tab-btn-${name}`;
    btn.dataset.tab = name;
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('aria-controls', 'tab-content');
    btn.className =
      'floating-bottom-nav-tab relative z-10 flex flex-col items-center justify-center flex-1 min-w-[44px] min-h-[48px] py-1 px-1 rounded-full cursor-pointer select-none';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'tab-icon flex items-center justify-center pointer-events-none w-6 h-6';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'tab-title text-[11px] leading-tight mt-0.5 pointer-events-none';
    labelSpan.textContent = label;

    btn.appendChild(iconSpan);
    btn.appendChild(labelSpan);

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(name);
    });

    track.appendChild(btn);
  }

  bottomNavElement.appendChild(track);
  updateBottomNavSelection();
}

function handleDayChangeCheck() {
  const currentDay = getCurrentDayString();
  if (lastRenderedDay && currentDay !== lastRenderedDay) {
    lastRenderedDay = currentDay;
    if (currentTab && registeredTabs[currentTab]) {
      navigate(currentTab, false);
    }
  } else {
    lastRenderedDay = currentDay;
  }
}

function scheduleMidnightCheck() {
  if (midnightTimeout) {
    clearTimeout(midnightTimeout);
    midnightTimeout = null;
  }

  let ms = 60000;
  try {
    ms = msUntilNextDay();
  } catch {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 100);
    ms = midnight.getTime() - now.getTime();
  }

  const delay = Math.max(ms + 200, 1000);
  midnightTimeout = setTimeout(() => {
    handleDayChangeCheck();
    scheduleMidnightCheck();
  }, delay);
}

/**
 * Registers a tab descriptor into the master shell.
 * @param {string} name
 * @param {TabDescriptor} config
 */
export function registerTab(name, { title, icon, activeIcon, mount }) {
  registeredTabs[name] = { title, icon, activeIcon: activeIcon || null, mount };
  if (shellMounted) {
    renderBottomNavButtons();
  }
}

/**
 * Switches the active tab, executes previous cleanup, and mounts new tab.
 * @param {string} name
 * @param {boolean} [updateUrl=true]
 */
export function navigate(name, updateUrl = true) {
  if (!registeredTabs[name]) {
    return;
  }

  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch (err) {
      console.error('Error during tab cleanup:', err);
    }
    currentCleanup = null;
  }

  setWritingFocusMode(false);

  currentTab = name;

  // Update Bottom Nav active state
  updateBottomNavSelection();

  // Update URL parameter
  if (updateUrl && typeof window !== 'undefined' && window.location && window.history) {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('tab') !== name) {
        url.searchParams.set('tab', name);
        window.history.replaceState({ tab: name }, '', url.toString());
      }
    } catch {}
  }

  // Mount tab content
  if (tabContentElement) {
    tabContentElement.innerHTML = '';
    try {
      const cleanup = registeredTabs[name].mount(tabContentElement);
      if (typeof cleanup === 'function') {
        currentCleanup = cleanup;
      }
    } catch (err) {
      console.error(`Error mounting tab "${name}":`, err);
      tabContentElement.innerHTML = `
        <div class="flex flex-col items-center justify-center h-full p-6 text-center text-zinc-500">
          <p class="text-sm font-medium">Unable to display ${registeredTabs[name].title || name}</p>
        </div>
      `;
    }
  }
}

function applyDefaultTabContentLayout() {
  if (!tabContentElement) return;
  tabContentElement.className = DEFAULT_TAB_CONTENT_CLASS;
  tabContentElement.style.paddingTop = '';
  tabContentElement.style.paddingLeft = 'max(16px, env(safe-area-inset-left, 0px))';
  tabContentElement.style.paddingRight = 'max(16px, env(safe-area-inset-right, 0px))';
  tabContentElement.style.paddingBottom = 'calc(max(12px, env(safe-area-inset-bottom, 12px)) + 88px)';
}

function syncWritingKeyboardInset() {
  if (!writingFocusActive || !tabContentElement) return;
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) {
    tabContentElement.style.paddingBottom = '0px';
    return;
  }
  const layoutHeight =
    (shellLayoutElement && shellLayoutElement.clientHeight) ||
    (typeof window !== 'undefined' ? window.innerHeight : 0) ||
    0;
  const inset = Math.max(0, Math.round(layoutHeight - vv.height - (vv.offsetTop || 0)));
  tabContentElement.style.paddingBottom = inset >= 80 ? `${inset}px` : '0px';
}

/**
 * Toggles distraction-free full-page writing mode by hiding shell header & bottom nav
 * and docking the editor canvas cleanly above any open virtual keyboard via visualViewport.
 * @param {boolean} active
 */
export function setWritingFocusMode(active) {
  const nextActive = Boolean(active);
  if (typeof detachWritingViewport === 'function') {
    detachWritingViewport();
    detachWritingViewport = null;
  }

  writingFocusActive = nextActive;

  if (shellLayoutElement) {
    if (nextActive) {
      shellLayoutElement.setAttribute('data-writing-focus', 'true');
    } else {
      shellLayoutElement.removeAttribute('data-writing-focus');
    }
  }

  if (headerElement) {
    if (nextActive) headerElement.classList.add('hidden');
    else headerElement.classList.remove('hidden');
  }
  if (bottomNavElement) {
    if (nextActive) bottomNavElement.classList.add('hidden');
    else bottomNavElement.classList.remove('hidden');
  }

  if (!tabContentElement) return;

  if (nextActive) {
    tabContentElement.className = WRITING_TAB_CONTENT_CLASS;
    tabContentElement.style.paddingTop = 'env(safe-area-inset-top, 0px)';
    tabContentElement.style.paddingLeft = 'env(safe-area-inset-left, 0px)';
    tabContentElement.style.paddingRight = 'env(safe-area-inset-right, 0px)';
    tabContentElement.style.paddingBottom = '0px';

    syncWritingKeyboardInset();
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (vv && typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', syncWritingKeyboardInset);
      vv.addEventListener('scroll', syncWritingKeyboardInset);
      detachWritingViewport = () => {
        vv.removeEventListener('resize', syncWritingKeyboardInset);
        vv.removeEventListener('scroll', syncWritingKeyboardInset);
      };
    }
  } else {
    applyDefaultTabContentLayout();
  }
}

function createToastContainer(position = 'bottom') {
  const cfg = getToastPositionConfig(position);
  const container = document.createElement('div');
  container.id = cfg.containerId;
  container.setAttribute('aria-live', 'polite');
  container.setAttribute('aria-atomic', 'true');
  container.className =
    'fixed left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 pointer-events-none w-full max-w-sm px-4';
  container.style[cfg.styleProp] = cfg.offset;
  return container;
}

/**
 * Displays an accessible floating toast notification.
 * @param {string} message
 * @param {{ action?: { label: string, onClick: () => void }, position?: 'top' | 'bottom', duration?: number, tone?: 'neutral' | 'rose' }} [options]
 * @returns {() => void} dismiss function
 */
export function showToast(message, { action, position = 'bottom', duration = 4000, tone = 'neutral' } = {}) {
  const cfg = getToastPositionConfig(position);
  const toneCfg = TOAST_TONES[tone] || TOAST_TONES.neutral;
  let container = document.getElementById(cfg.containerId);
  if (!container && rootElement) {
    container = createToastContainer(position);
    rootElement.appendChild(container);
  }

  if (!container) return () => {};

  const toast = document.createElement('div');
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.className =
    `pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-[0_8px_24px_-4px_rgba(28,27,24,0.08)] dark:shadow-[0_8px_24px_-4px_rgba(0,0,0,0.45)] bg-[#FFFFFF] dark:bg-[#22201E] text-[#1C1B18] dark:text-[#F4F1EA] border ${toneCfg.borderClass} text-sm font-medium transition-all duration-200 transform translate-y-0 opacity-100`;

  if (toneCfg.badgeClass) {
    const iconBadge = document.createElement('span');
    iconBadge.className = `w-6 h-6 rounded-full ${toneCfg.badgeClass} inline-flex items-center justify-center shrink-0`;
    iconBadge.innerHTML = TOAST_CHECK_SVG;
    toast.appendChild(iconBadge);
  }

  const textSpan = document.createElement('span');
  textSpan.className = 'flex-1 text-xs sm:text-sm';
  textSpan.textContent = message;
  toast.appendChild(textSpan);

  let timer = null;
  const dismiss = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    toast.classList.remove('opacity-100', 'translate-y-0');
    toast.classList.add('opacity-0', cfg.exitClass);
    setTimeout(() => {
      try {
        toast.remove();
      } catch {}
    }, 200);
  };

  if (action && action.label && typeof action.onClick === 'function') {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className =
      'min-h-[36px] min-w-[44px] px-3 py-1 text-xs font-bold font-mono text-[#C86D51] dark:text-[#D97E63] hover:underline cursor-pointer tactile-spring';
    actionBtn.textContent = action.label;
    actionBtn.addEventListener('click', (e) => {
      e.preventDefault();
      try {
        action.onClick();
      } finally {
        dismiss();
      }
    });
    toast.appendChild(actionBtn);
  }

  container.appendChild(toast);
  const timeoutMs = typeof duration === 'number' && duration > 0 ? duration : 4000;
  timer = setTimeout(dismiss, timeoutMs);

  return dismiss;
}

/**
 * Builds and mounts the master shell DOM inside rootEl.
 * @param {HTMLElement} rootEl
 */
export function mountShell(rootEl) {
  if (!rootEl) {
    throw new Error('mountShell requires a valid root element');
  }

  rootElement = rootEl;
  rootEl.innerHTML = '';

  // Initial and reactive standalone viewport height synchronization
  syncAppHeight();
  attachAppHeightListeners();

  const shellLayout = document.createElement('div');
  shellLayoutElement = shellLayout;
  shellLayout.className = 'shell-layout relative flex flex-col bg-[#F6F5F2] text-[#1C1B18] dark:bg-[#161514] dark:text-[#F4F1EA] antialiased select-none';
  // --- Header ---
  const header = document.createElement('header');
  headerElement = header;
  header.className =
    'editorial-header flex items-center justify-between px-4 pb-3 shrink-0';
  header.style.paddingTop = 'calc(env(safe-area-inset-top, 0px) + 12px)';
  header.style.paddingLeft = 'max(16px, env(safe-area-inset-left, 0px))';
  header.style.paddingRight = 'max(16px, env(safe-area-inset-right, 0px))';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'flex items-center gap-2';
  const title = document.createElement('h1');
  title.className = 'text-xl font-semibold font-serif tracking-tight text-[#1C1B18] dark:text-[#F4F1EA] flex items-center gap-1.5';
  title.innerHTML = 'Habbit<span class="w-1.5 h-1.5 rounded-full bg-[#C86D51] inline-block"></span>';
  titleWrap.appendChild(title);

  const headerRight = document.createElement('div');
  headerRight.className = 'flex items-center gap-2.5';

  // Sync indicator
  const syncWrap = document.createElement('div');
  syncWrap.id = 'sync-status';
  syncWrap.className = 'flex items-center gap-1.5 text-xs text-[#68655F] dark:text-[#A39E93] font-mono';
  syncWrap.setAttribute('aria-live', 'polite');

  syncDotElement = document.createElement('span');
  syncDotElement.id = 'sync-dot';
  syncDotElement.className = 'inline-block w-2.5 h-2.5 rounded-full bg-zinc-400 dark:bg-zinc-600 shrink-0';

  syncTextElement = document.createElement('span');
  syncTextElement.id = 'sync-text';
  syncTextElement.className = 'hidden min-[380px]:inline truncate max-w-[120px]';
  syncTextElement.textContent = UNCONFIGURED_SYNC_LABEL;

  syncBadgeElement = document.createElement('span');
  syncBadgeElement.id = 'sync-badge';
  syncBadgeElement.className =
    'hidden px-2 py-0.5 text-[10px] font-semibold font-mono bg-[#FDF2EE] dark:bg-[#2C2926] text-[#C86D51] dark:text-[#D97E63] rounded-full leading-none border border-[#E6E4DF] dark:border-[#33302C]';
  syncWrap.appendChild(syncDotElement);
  syncWrap.appendChild(syncTextElement);
  syncWrap.appendChild(syncBadgeElement);

  // Sync now button
  syncButtonElement = document.createElement('button');
  syncButtonElement.id = 'sync-now-btn';
  syncButtonElement.type = 'button';
  syncButtonElement.setAttribute('aria-label', 'Sync now');
  syncButtonElement.title = 'Sync now';
  syncButtonElement.className =
    'p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#2C2926] active:scale-95 transition text-[#68655F] dark:text-[#A39E93] hover:text-[#C86D51] dark:hover:text-[#D97E63] cursor-pointer tactile-spring';
  syncButtonElement.innerHTML = `
    <svg class="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
      <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </svg>
  `;

  syncButtonElement.addEventListener('click', async () => {
    try {
      syncButtonElement.disabled = true;
      syncButtonElement.classList.add('opacity-50');
      await syncNow();
    } catch (err) {
      showToast('Sync failed: ' + (err?.message || 'Error'));
    } finally {
      syncButtonElement.disabled = false;
      syncButtonElement.classList.remove('opacity-50');
    }
  });

  headerRight.appendChild(syncWrap);
  headerRight.appendChild(syncButtonElement);

  header.appendChild(titleWrap);
  header.appendChild(headerRight);

  // --- Main Tab Content Container ---
  tabContentElement = document.createElement('main');
  tabContentElement.id = 'tab-content';
  tabContentElement.setAttribute('role', 'tabpanel');
  applyDefaultTabContentLayout();

  // --- Floating Toast Containers ---
  const toastContainer = createToastContainer('bottom');
  const topToastContainer = createToastContainer('top');

  // --- Bottom Navigation Bar ---
  bottomNavElement = document.createElement('nav');
  bottomNavElement.id = 'bottom-nav';
  bottomNavElement.setAttribute('role', 'tablist');
  bottomNavElement.setAttribute('aria-label', 'Main Navigation');
  bottomNavElement.className = 'floating-bottom-nav absolute z-30';
  bottomNavElement.style.bottom = 'max(12px, env(safe-area-inset-bottom, 12px))';
  bottomNavElement.style.left = 'max(16px, env(safe-area-inset-left, 0px))';
  bottomNavElement.style.right = 'max(16px, env(safe-area-inset-right, 0px))';

  shellLayout.appendChild(header);
  shellLayout.appendChild(tabContentElement);
  shellLayout.appendChild(toastContainer);
  shellLayout.appendChild(topToastContainer);
  shellLayout.appendChild(bottomNavElement);
  rootEl.appendChild(shellLayout);

  shellMounted = true;
  lastRenderedDay = getCurrentDayString();

  // Populate nav tabs
  renderBottomNavButtons();

  // Initialize sync status
  try {
    const initialStatus = getSyncStatus();
    if (initialStatus) updateSyncIndicator(initialStatus);
  } catch {}

  try {
    onSyncStatus((status) => {
      updateSyncIndicator(status);
    });
  } catch {}

  // Midnight & Visibility listeners (SPEC §10)
  scheduleMidnightCheck();

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleDayChangeCheck();
        scheduleMidnightCheck();
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab') || 'today';
        if (tab !== currentTab && registeredTabs[tab]) {
          navigate(tab, false);
        }
      } catch {}
    });
  }

  // If a tab was requested or default to today
  if (!currentTab) {
    let initialTab = 'today';
    if (typeof window !== 'undefined' && window.location) {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlTab = params.get('tab');
        if (urlTab && registeredTabs[urlTab]) {
          initialTab = urlTab;
        }
      } catch {}
    }
    if (registeredTabs[initialTab]) {
      navigate(initialTab, false);
    }
  } else if (registeredTabs[currentTab]) {
    navigate(currentTab, false);
  }
}
