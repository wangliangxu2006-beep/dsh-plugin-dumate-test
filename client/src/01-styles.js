// 设计令牌与全部基础组件样式（R9：仅本文件令牌定义允许字面颜色）。
var ZC_STYLES = `
[data-zc] {
  /* ---- 检定台配色：冷纸、墨、松、赭、砖 ----
     只在纸张/墨线这一层建立识别度，状态色仍保留语义。
     另有 --zc-bg / --zc-text 等旧名做兼容，其它文件继续引用旧名。 */
  --zc-paper: #eceee9; --zc-card: #fafbf8; --zc-paper-2: #f4f6f1;
  --zc-ink: #151a19; --zc-ink-2: #58625b;
  --zc-rule: #d2d7cf; --zc-rule-2: #e2e6de;
  --zc-teal: #0f6b6d; --zc-pine: #1c6b4a; --zc-amber: #8d5a12; --zc-brick: #9c3527;
  --zc-term-bg: #121817; --zc-term-text: #dfe6df;
  --zc-log-bg: #f6f4ed; --zc-log-ink: #2a3632; --zc-log-rule: #d9d5c7;
  --zc-chrome: #e3e6dc; --zc-chrome-2: #d5d9cb; --zc-on-chrome: #1a1f18; --zc-oxide: #b8491b;
  --zc-card-shadow: none;
  /* 兼容层 */
  --zc-bg: var(--zc-paper); --zc-panel-bg: var(--zc-card);
  --zc-text: var(--dsw-alias-label-primary, var(--zc-ink, CanvasText)); --zc-text-2: var(--dsw-alias-label-secondary, var(--zc-ink-2, GrayText));
  --zc-border: var(--zc-rule); --zc-border-2: var(--zc-rule-2);
  --zc-surface: var(--zc-paper); --zc-surface-2: var(--zc-paper-2);
  --zc-accent: var(--zc-teal, #0f6b6d); --zc-ok: var(--zc-pine, #1c6b4a);
  --zc-warn: var(--zc-amber, #8d5a12); --zc-err: var(--zc-brick, #9c3527);
  --zc-accent-soft: color-mix(in srgb, var(--zc-teal) 12%, transparent); --zc-ok-soft: color-mix(in srgb, var(--zc-pine) 12%, transparent);
  --zc-warn-soft: color-mix(in srgb, var(--zc-amber) 13%, transparent); --zc-err-soft: color-mix(in srgb, var(--zc-brick) 12%, transparent);
  /* 形状：近乎直角，靠线不靠影 */
  --zc-radius:    2px;
  --zc-radius-lg: 3px;
  --zc-shadow:    none;
  --zc-transparent: transparent;
  /* 字号与间距 */
  --zc-fs-xs: 12px; --zc-fs-sm: 13px; --zc-fs-md: 14px; --zc-fs-lg: 16px; --zc-fs-xl: 20px;
  --zc-sp-1: 4px; --zc-sp-2: 8px; --zc-sp-3: 12px; --zc-sp-4: 16px; --zc-sp-5: 24px; --zc-sp-6: 32px;
  --zc-mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
  color: var(--zc-text);
  background: var(--zc-bg);
  font-size: var(--zc-fs-md);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  [data-zc] {
    --zc-paper: #0f1312; --zc-card: #161b19; --zc-paper-2: #1b201e;
    --zc-ink: #e6e9e3; --zc-ink-2: #9aa59c;
    --zc-rule: #2a312d; --zc-rule-2: #212723;
    --zc-teal: #4fb3b5; --zc-pine: #57bd8c; --zc-amber: #d3a05a; --zc-brick: #d97767;
    --zc-term-bg: #0a0e0d; --zc-term-text: #dfe6df;
    --zc-log-bg: #131917; --zc-log-ink: #cfd8cf; --zc-log-rule: #2a3330;
    --zc-chrome: #202420; --zc-chrome-2: #2a2f29; --zc-on-chrome: #e9ece2; --zc-oxide: #d9814b;
    --zc-accent: var(--zc-teal, #4fb3b5); --zc-ok: var(--zc-pine, #57bd8c);
    --zc-warn: var(--zc-amber, #d3a05a); --zc-err: var(--zc-brick, #d97767);
  }
}
[data-zc] [class^="zc-"], [data-zc] [class*=" zc-"] { box-sizing: border-box; }
[data-zc] [class^="zc-"]:focus-visible, [data-zc] [class*=" zc-"]:focus-visible {
  outline: 2px solid var(--zc-accent);
  outline-offset: 2px;
}
/* 布局与工具类样式见 02-layout-styles.js，由 ensureStyles() 合并注入。 */
/* ---- 按钮 ---- */
.zc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--zc-sp-1);
  min-height: 32px;
  padding: 0 var(--zc-sp-3);
  border: 1px solid var(--zc-border);
  border-radius: var(--zc-radius);
  background: var(--zc-surface);
  color: var(--zc-text);
  font: inherit;
  font-size: var(--zc-fs-sm);
  line-height: 1.4;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.zc-btn:hover:not(:disabled) { background: var(--zc-surface-2); }
.zc-btn:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; }
.zc-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.zc-btn--primary {
  border-color: var(--zc-accent);
  background: var(--zc-accent);
  color: var(--zc-bg);
}
.zc-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--zc-accent) 88%, var(--zc-text));
}
.zc-btn--danger {
  border-color: var(--zc-err);
  background: var(--zc-err);
  color: var(--zc-bg);
}
.zc-btn--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--zc-err) 88%, var(--zc-text));
}
.zc-btn--text {
  border-color: transparent;
  background: transparent;
  color: var(--zc-accent);
  padding: 0 var(--zc-sp-2);
}
.zc-btn--text:hover:not(:disabled) { background: var(--zc-accent-soft); }
.zc-icon-btn { min-width: 28px; padding: 0 var(--zc-sp-1); font-size: var(--zc-fs-lg); }
/* ---- 字段与输入 ---- */
.zc-field { display: flex; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
.zc-field__label { display: flex; flex-direction: column; gap: var(--zc-sp-1); color: var(--zc-text); font-size: var(--zc-fs-sm); }
.zc-field__label-text { font-weight: 600; }
.zc-field__required { color: var(--zc-text-2); font-weight: 400; }
.zc-field__hint { margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
.zc-field__error { margin: 0; color: var(--zc-err); font-size: var(--zc-fs-xs); }
.zc-input,
.zc-select {
  width: -webkit-fill-available;
  width: -moz-available;
  width: stretch;
  min-height: 32px;
  padding: 0 var(--zc-sp-2);
  border: 1px solid var(--zc-border);
  border-radius: var(--zc-radius);
  background: var(--zc-bg);
  color: var(--zc-text);
  font: inherit;
  font-size: var(--zc-fs-sm);
}
.zc-input::placeholder { color: var(--zc-text-2); }
.zc-input:focus-visible,
.zc-select:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; border-color: var(--zc-accent); }
.zc-input:disabled,
.zc-select:disabled {
  background: var(--zc-surface);
  color: var(--zc-text-2);
  cursor: not-allowed;
}
.zc-check { display: inline-flex; align-items: center; gap: var(--zc-sp-2); font-size: var(--zc-fs-sm); }
.zc-check__input { width: 15px; height: 15px; accent-color: var(--zc-accent); cursor: pointer; }
.zc-check__input:disabled { cursor: not-allowed; }
.zc-check__label { color: var(--zc-text); }
.zc-switch {
  display: inline-flex;
  align-items: center;
  gap: var(--zc-sp-2);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--zc-text);
  font: inherit;
  font-size: var(--zc-fs-sm);
  cursor: pointer;
}
.zc-switch:disabled { opacity: 0.55; cursor: not-allowed; }
.zc-switch:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; }
.zc-switch__track {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: var(--zc-surface-2);
  border: 1px solid var(--zc-border);
  transition: background 0.15s ease;
}
.zc-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--zc-text-2);
  transition: transform 0.15s ease, background 0.15s ease;
}
.zc-switch[aria-checked="true"] .zc-switch__track { background: var(--zc-accent-soft); border-color: var(--zc-accent); }
.zc-switch[aria-checked="true"] .zc-switch__thumb { transform: translateX(16px); background: var(--zc-accent); }
.zc-switch__label { color: var(--zc-text); }
/* ---- 状态芯片（7.2 状态映射表） ---- */
.zc-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: var(--zc-fs-xs);
  line-height: 1.7;
  white-space: nowrap;
}
.zc-chip--not_run { color: var(--zc-text-2); background: var(--zc-surface-2); }
.zc-chip--running { color: var(--zc-accent); background: var(--zc-accent-soft); }
.zc-chip--passed { color: var(--zc-ok); background: var(--zc-ok-soft); }
.zc-chip--conditional { color: var(--zc-warn); background: var(--zc-warn-soft); }
.zc-chip--failed { color: var(--zc-err); background: var(--zc-err-soft); }
.zc-chip--skipped { color: var(--zc-text-2); background: transparent; border-style: dashed; border-color: var(--zc-border); }
.zc-chip--blocked { color: var(--zc-err); background: transparent; border-color: var(--zc-err); }
.zc-chip__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: zc-pulse 1.2s ease-in-out infinite;
}
.zc-chip__text { color: inherit; }
/* ---- 阶段徽章（7.2 阶段映射表） ---- */
.zc-stage {
  display: inline-flex;
  align-items: center;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--zc-radius);
  font-size: var(--zc-fs-xs);
  line-height: 1.7;
  white-space: nowrap;
}
.zc-stage--locked { color: var(--zc-text-2); border-style: dashed; border-color: var(--zc-border); }
.zc-stage--todo { color: var(--zc-text-2); }
.zc-stage--in_progress { color: var(--zc-accent); background: var(--zc-accent-soft); }
.zc-stage--done { color: var(--zc-ok); background: var(--zc-ok-soft); }
.zc-stage--stale { color: var(--zc-warn); background: var(--zc-warn-soft); }
/* ---- 进度条 ---- */
.zc-progress { display: flex; flex-direction: column; gap: var(--zc-sp-1); min-width: 120px; }
.zc-progress__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--zc-sp-2); font-size: var(--zc-fs-xs); }
.zc-progress__label { color: var(--zc-text); }
.zc-progress__count { color: var(--zc-text-2); font-variant-numeric: tabular-nums; }
.zc-progress__track {
  position: relative;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--zc-surface-2);
}
.zc-progress__bar {
  position: absolute;
  inset-block: 0;
  left: 0;
  border-radius: inherit;
  background: var(--zc-accent);
  transition: width 0.2s ease;
}

/* ---- 空状态 / 错误框 / 提示条 ---- */
.zc-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--zc-sp-2);
  padding: var(--zc-sp-5);
  color: var(--zc-text-2);
  text-align: center;
}
.zc-empty__title { color: var(--zc-text); font-size: var(--zc-fs-md); font-weight: 600; }
.zc-empty__desc { margin: 0; max-width: 420px; font-size: var(--zc-fs-sm); }
.zc-empty__action { margin-top: var(--zc-sp-1); }

.zc-errorbox {
  display: flex;
  flex-direction: column;
  gap: var(--zc-sp-2);
  padding: var(--zc-sp-3);
  border: 1px solid var(--zc-err);
  border-radius: var(--zc-radius);
  background: var(--zc-err-soft);
  color: var(--zc-text);
}
.zc-errorbox__title { color: var(--zc-err); font-weight: 600; }
.zc-errorbox__message { margin: 0; font-size: var(--zc-fs-sm); line-height: 1.6; }

.zc-notice {
  display: flex;
  align-items: flex-start;
  gap: var(--zc-sp-2);
  padding: var(--zc-sp-2) var(--zc-sp-3);
  border: 1px solid var(--zc-border);
  border-left-width: 3px;
  border-radius: var(--zc-radius);
  background: var(--zc-surface);
  color: var(--zc-text);
  font-size: var(--zc-fs-sm);
}
.zc-notice--info { border-left-color: var(--zc-accent); background: var(--zc-accent-soft); }
.zc-notice--ok { border-left-color: var(--zc-ok); background: var(--zc-ok-soft); }
.zc-notice--warn { border-left-color: var(--zc-warn); background: var(--zc-warn-soft); }
.zc-notice--err { border-left-color: var(--zc-err); background: var(--zc-err-soft); }
.zc-notice__content { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
.zc-notice__title { font-weight: 600; line-height: 1.4; }
.zc-notice__body { min-width: 0; font-size: var(--zc-fs-sm); line-height: 1.5; }
.zc-notice__body p { margin: 0; }
.zc-notice__action { flex: 0 0 auto; align-self: center; }

/* ---- Toast ---- */
.zc-toast-viewport {
  position: fixed;
  right: var(--zc-sp-4);
  bottom: var(--zc-sp-4);
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: var(--zc-sp-2);
  width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}
.zc-toast {
  display: flex;
  align-items: flex-start;
  gap: var(--zc-sp-2);
  padding: var(--zc-sp-2) var(--zc-sp-3);
  border: 1px solid var(--zc-border);
  border-left-width: 3px;
  border-radius: var(--zc-radius);
  background: var(--zc-bg);
  color: var(--zc-text);
  box-shadow: var(--zc-shadow);
  font-size: var(--zc-fs-sm);
  pointer-events: auto;
  animation: zc-rise 0.16s ease-out;
}
.zc-toast--info { border-left-color: var(--zc-accent); }
.zc-toast--ok { border-left-color: var(--zc-ok); }
.zc-toast--warn { border-left-color: var(--zc-warn); }
.zc-toast--err { border-left-color: var(--zc-err); }
.zc-toast__text { flex: 1 1 auto; min-width: 0; }

/* ---- 遮罩、对话框、抽屉、菜单 ---- */
.zc-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: var(--zc-sp-4); background: color-mix(in srgb, var(--zc-text) 32%, transparent); }
.zc-overlay__panel {
  display: flex;
  flex-direction: column;
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  border: 1px solid var(--zc-border);
  border-radius: var(--zc-radius-lg);
  background: var(--zc-bg);
  color: var(--zc-text);
  box-shadow: var(--zc-shadow);
  outline: none;
  animation: zc-rise 0.16s ease-out;
}
.zc-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zc-sp-3);
  padding: var(--zc-sp-3) var(--zc-sp-4);
  border-bottom: 1px solid var(--zc-border-2);
}
.zc-dialog__title { margin: 0; font-size: var(--zc-fs-lg); font-weight: 600; }
.zc-dialog__body { flex: 1 1 auto; overflow: auto; padding: var(--zc-sp-4); }
.zc-dialog__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--zc-sp-2);
  padding: var(--zc-sp-3) var(--zc-sp-4);
  border-top: 1px solid var(--zc-border-2);
}
.zc-drawer {
  align-self: stretch;
  max-height: 100vh;
  max-width: calc(100vw - 32px);
  margin-left: auto;
  border-radius: 0;
  border-top: 0;
  border-bottom: 0;
  border-right: 0;
  animation: zc-slide-in 0.18s ease-out;
}

.zc-menu {
  position: absolute;
  z-index: 1100;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: var(--zc-sp-1);
  border: 1px solid var(--zc-border);
  border-radius: var(--zc-radius);
  background: var(--zc-bg);
  box-shadow: var(--zc-shadow);
}
.zc-menu__item {
  display: block;
  align-self: stretch;
  padding: var(--zc-sp-1) var(--zc-sp-2);
  border: 0;
  border-radius: calc(var(--zc-radius) - 2px);
  background: transparent;
  color: var(--zc-text);
  font: inherit;
  font-size: var(--zc-fs-sm);
  text-align: left;
  cursor: pointer;
}
.zc-menu__item.zc-is-active { background: var(--zc-accent-soft); color: var(--zc-accent); }
.zc-menu__item--danger { color: var(--zc-err); }
.zc-menu__item:disabled { color: var(--zc-text-2); cursor: not-allowed; opacity: 0.7; }

/* ---- 表格 ---- */
.zc-table-wrap {
  overflow: auto;
  border: 1px solid var(--zc-border);
  border-radius: var(--zc-radius);
  background: var(--zc-bg);
}
.zc-table { width: -webkit-fill-available; width: -moz-available; width: stretch; border-collapse: collapse; font-size: var(--zc-fs-sm); }
.zc-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: var(--zc-sp-2) var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-border);
  background: var(--zc-surface);
  color: var(--zc-text-2);
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
}
.zc-table__cell {
  padding: var(--zc-sp-2) var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-border-2);
  color: var(--zc-text);
  vertical-align: middle;
}
.zc-table__cell--check { width: 44px; text-align: center; }
.zc-table__cell--num { text-align: right; font-variant-numeric: tabular-nums; }
.zc-table tbody tr:nth-child(even) .zc-table__cell { background: var(--zc-surface); }
.zc-table__row.zc-is-selected .zc-table__cell { background: var(--zc-accent-soft); }
.zc-table__row.zc-is-clickable { cursor: pointer; }
.zc-table__row.zc-is-clickable:hover .zc-table__cell { background: var(--zc-surface-2); }
.zc-table__row.zc-is-clickable:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: -2px; }
.zc-table__sort {
  display: inline-flex;
  align-items: center;
  gap: var(--zc-sp-1);
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: inherit;
  cursor: pointer;
}
.zc-table__sort-mark { color: var(--zc-accent); font-size: var(--zc-fs-xs); }
.zc-table__empty-cell { padding: var(--zc-sp-4); }
.zc-table__skeleton-row .zc-table__cell { background: transparent; }
.zc-skeleton {
  display: block;
  height: 12px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--zc-surface) 25%, var(--zc-surface-2) 37%, var(--zc-surface) 63%);
  background-size: 400% auto;
  animation: zc-shimmer 1.4s ease infinite;
}
.zc-skeleton--check { width: 14px; height: 14px; }

@keyframes zc-pulse {
  from, to { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.8); }
}
@keyframes zc-shimmer {
  from { background-position: right 50%; }
  to { background-position: left 50%; }
}
@keyframes zc-rise {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes zc-slide-in {
  from { opacity: 0; transform: translateX(16px); }
  to { opacity: 1; transform: translateX(0); }
}

@media (prefers-reduced-motion: reduce) {
  [data-zc] *, [data-zc] *::before, [data-zc] *::after {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
`;

var zcStylesInserted = false;

/** 注入样式与根标记；重复调用只生效一次。 */
function ensureStyles() {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-zc', '');
  if (zcStylesInserted) return;
  const existing = document.querySelector('style[data-zc-styles]');
  if (existing) {
    zcStylesInserted = true;
    return;
  }
  const css = ZC_STYLES + (typeof ZC_LAYOUT_CSS === 'string' ? ZC_LAYOUT_CSS : '')
    + (typeof ZC_VISUAL_CSS === 'string' ? ZC_VISUAL_CSS : '')
    + (typeof ZC_DETAIL_CSS === 'string' ? ZC_DETAIL_CSS : '')
    + (typeof ZC_WORKBENCH_CSS === 'string' ? ZC_WORKBENCH_CSS : '') + (typeof ZC_CONFIG_LAYOUT_CSS === 'string' ? ZC_CONFIG_LAYOUT_CSS : '');
  const style = document.createElement('style');
  style.setAttribute('data-zc-styles', '');
  style.textContent = css;
  document.head.appendChild(style);
  zcStylesInserted = true;
}
