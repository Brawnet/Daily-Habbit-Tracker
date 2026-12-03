/**
 * Shared bottom formatting toolbar for full-page writing canvases
 * (Journal Entry & Book Chapter).
 */

export const LIST_BULLET_SVG = `
<svg class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M4 6h.01M4 12h.01M4 18h.01M8 6h12M8 12h12M8 18h12" />
</svg>
`.trim();

export const LIST_NUMBER_SVG = `
<svg class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M4 6h1v4m-1 0h2m-2 4h2a1 1 0 011 1v1a1 1 0 01-1 1h-2v2h3M10 6h10M10 12h10M10 18h10" />
</svg>
`.trim();

const ACCENT_HOVER_CLASSES = {
  rose: 'hover:text-[#B56565] hover:border-[#B56565]',
  slate: 'hover:text-[#4A607A] hover:border-[#4A607A]',
};

/**
 * Builds a sticky/flex-pinned bottom formatting & action bar for distraction-free writing.
 *
 * @param {{
 *   accent?: 'rose' | 'slate',
 *   bulletId: string,
 *   numberId: string,
 *   wordCountId: string,
 *   wordCountText?: string,
 *   statusId?: string,
 *   statusText?: string,
 *   primaryAction?: { id: string, label: string, className?: string, onClick: () => void },
 *   onBullet?: () => void,
 *   onNumber?: () => void,
 * }} options
 */
export function createWritingFormatToolbar({
  accent = 'rose',
  bulletId,
  numberId,
  wordCountId,
  wordCountText = '0 words',
  statusId = '',
  statusText = '',
  primaryAction,
  onBullet,
  onNumber,
}) {
  const bar = document.createElement('div');
  bar.className =
    'flex items-center justify-between gap-2 px-3 py-2 border-t border-[#E6E4DF] dark:border-[#33302C] bg-[#FFFFFF] dark:bg-[#22201E] shrink-0';
  bar.style.paddingBottom = 'max(8px, env(safe-area-inset-bottom, 8px))';

  const leftTools = document.createElement('div');
  leftTools.className = 'flex items-center gap-1.5 shrink-0';

  const hoverClass = ACCENT_HOVER_CLASSES[accent] || ACCENT_HOVER_CLASSES.rose;
  const toolBtnBase = `btn-secondary-surface min-h-[44px] min-w-[44px] px-3 py-2 rounded-lg text-xs font-mono font-semibold border border-[#E6E4DF] dark:border-[#33302C] text-[#68655F] dark:text-[#A39E93] ${hoverClass} transition cursor-pointer inline-flex items-center justify-center gap-1.5 active:scale-95 tactile-spring`;

  const bulletBtn = document.createElement('button');
  bulletBtn.type = 'button';
  bulletBtn.id = bulletId;
  bulletBtn.title = 'Bullet list';
  bulletBtn.setAttribute('aria-label', 'Bullet list');
  bulletBtn.className = toolBtnBase;
  bulletBtn.innerHTML = `${LIST_BULLET_SVG} <span class="hidden sm:inline">Bullet</span>`;
  bulletBtn.addEventListener('click', (e) => {
    e?.preventDefault?.();
    onBullet?.();
  });

  const numberBtn = document.createElement('button');
  numberBtn.type = 'button';
  numberBtn.id = numberId;
  numberBtn.title = 'Numbered list';
  numberBtn.setAttribute('aria-label', 'Numbered list');
  numberBtn.className = toolBtnBase;
  numberBtn.innerHTML = `${LIST_NUMBER_SVG} <span class="hidden sm:inline">Numbered</span>`;
  numberBtn.addEventListener('click', (e) => {
    e?.preventDefault?.();
    onNumber?.();
  });

  leftTools.appendChild(bulletBtn);
  leftTools.appendChild(numberBtn);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'flex items-center gap-2 min-w-0';

  const wordCountEl = document.createElement('span');
  wordCountEl.id = wordCountId;
  wordCountEl.className = 'font-mono text-xs text-[#68655F] dark:text-[#A39E93] whitespace-nowrap';
  wordCountEl.textContent = wordCountText;
  rightGroup.appendChild(wordCountEl);

  let statusEl = null;
  if (statusId) {
    statusEl = document.createElement('span');
    statusEl.id = statusId;
    statusEl.className = 'text-xs text-[#68655F] dark:text-[#A39E93] font-mono hidden min-[380px]:inline';
    statusEl.textContent = statusText;
    rightGroup.appendChild(statusEl);
  }

  let primaryBtn = null;
  if (primaryAction) {
    primaryBtn = document.createElement('button');
    primaryBtn.type = 'button';
    primaryBtn.id = primaryAction.id;
    primaryBtn.className =
      primaryAction.className ||
      'btn-terracotta min-h-[44px] min-w-[44px] px-4 py-2 text-xs font-mono font-semibold rounded-lg transition cursor-pointer active:scale-95 tactile-spring whitespace-nowrap';
    primaryBtn.textContent = primaryAction.label;
    primaryBtn.addEventListener('click', primaryAction.onClick);
    rightGroup.appendChild(primaryBtn);
  }

  bar.appendChild(leftTools);
  bar.appendChild(rightGroup);

  return { bar, bulletBtn, numberBtn, wordCountEl, statusEl, primaryBtn };
}
