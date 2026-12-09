// 03 · 视觉层：检定台 / 台账。
// 语言：冷纸底 + 墨线 + 近乎直角 + 等宽数字 + 证据带；不靠阴影和圆角堆层次。
// 约束：只引用 01 的令牌与 color-mix 派生，不写字面颜色（R9）。
var ZC_VISUAL_CSS = `
[data-zc] {
  --zc-hair: color-mix(in srgb, var(--zc-ink) 10%, transparent);
  --zc-hair-2: color-mix(in srgb, var(--zc-ink) 6%, transparent);
  --zc-grid: color-mix(in srgb, var(--zc-ink) 3%, transparent);
  --zc-ring: 0 0 0 1px var(--zc-teal);
  --zc-mono-sm: 10.5px;
  --zc-track: 0.12em;
}

/* ---------- 1. 底：纸面与格线 ---------- */
[data-zc] .zc-app { background: var(--zc-paper); }
[data-zc] .zc-workspace {
  padding: var(--zc-sp-5);
  background-color: var(--zc-paper);
  background-image:
    repeating-linear-gradient(to bottom, transparent 0 31px, var(--zc-grid) 31px 32px),
    repeating-linear-gradient(to right, transparent 0 31px, var(--zc-grid) 31px 32px);
  background-size: 32px 32px;
}
[data-zc] .zc-workspace__title {
  margin: 0;
  font-size: 22px;
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.2;
}
[data-zc] .zc-workspace__desc { max-width: 60ch; color: var(--zc-ink-2); }

/* ---------- 2. 顶栏与侧栏 ---------- */
[data-zc] .zc-topbar {
  min-height: 46px;
  padding: 0 var(--zc-sp-5);
  border-bottom: 1px solid var(--zc-hair);
  background: var(--zc-card);
  box-shadow: none;
}
[data-zc] .zc-topbar__brand { gap: var(--zc-sp-2); align-items: center; }
[data-zc] .zc-topbar__brand::before {
  content: "";
  width: 9px; height: 9px;
  background: var(--zc-teal);
  box-shadow: 3px 3px 0 color-mix(in srgb, var(--zc-teal) 30%, transparent);
}
[data-zc] .zc-topbar__title { font-size: var(--zc-fs-sm); font-weight: 650; letter-spacing: 0.06em; }
[data-zc] .zc-sidebar {
  padding: var(--zc-sp-4) var(--zc-sp-3);
  border-right: 1px solid var(--zc-hair);
  background: var(--zc-card);
}
[data-zc] .zc-sidebar__title {
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: var(--zc-track);
  text-transform: uppercase;
  color: var(--zc-ink-2);
}
[data-zc] .zc-project-item__main {
  padding: 8px 10px;
  border-radius: 1px;
  border-left: 2px solid transparent;
  background: transparent;
}
[data-zc] .zc-project-item__main:hover { background: var(--zc-paper-2); }
[data-zc] .zc-project-item--active .zc-project-item__main {
  border-left-color: var(--zc-teal);
  background: var(--zc-paper-2);
  box-shadow: none;
}
[data-zc] .zc-project-item__name { font-size: var(--zc-fs-sm); font-weight: 600; }
[data-zc] .zc-project-item__meta {
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: 0.02em;
  color: var(--zc-ink-2);
}

/* ---------- 3. 步骤导航：刻度尺 ---------- */
[data-zc] .zc-stepnav {
  gap: 0;
  padding: 0 var(--zc-sp-4);
  border-bottom: 1px solid var(--zc-hair);
  background: var(--zc-card);
}
[data-zc] .zc-stepnav__item {
  position: relative;
  min-height: 46px;
  padding: 0 14px;
  gap: 8px;
  border: 0;
  border-radius: 0;
  color: var(--zc-ink-2);
  font-weight: 500;
  box-shadow: none;
}
[data-zc] .zc-stepnav__item + .zc-stepnav__item::before {
  content: "";
  position: absolute;
  left: 0; top: 50%;
  width: 1px; height: 14px;
  margin-top: -7px;
  background: var(--zc-hair);
}
[data-zc] .zc-stepnav__item:hover { background: var(--zc-paper-2); color: var(--zc-ink); }
[data-zc] .zc-stepnav__num {
  width: 20px; height: 20px;
  border: 1px solid var(--zc-rule);
  border-radius: 1px;
  background: transparent;
  color: var(--zc-ink-2);
  font-family: var(--zc-mono);
  font-size: 11px;
  font-weight: 600;
}
[data-zc] .zc-stepnav__item--done { color: var(--zc-ink); border: 0; background: transparent; }
[data-zc] .zc-stepnav__item--done .zc-stepnav__num {
  border-color: var(--zc-pine);
  background: var(--zc-pine);
  color: var(--zc-card);
}
[data-zc] .zc-stepnav__item--active {
  color: var(--zc-ink);
  font-weight: 650;
  background: transparent;
  border: 0;
  box-shadow: none;
}
[data-zc] .zc-stepnav__item--active::after {
  content: "";
  position: absolute;
  left: 12px; right: 12px; bottom: 0;
  height: 2px;
  background: var(--zc-teal);
}
[data-zc] .zc-stepnav__item--active .zc-stepnav__num {
  border-color: var(--zc-teal);
  color: var(--zc-teal);
  background: color-mix(in srgb, var(--zc-teal) 12%, transparent);
}
[data-zc] .zc-stepnav__item--locked { opacity: 0.55; }
[data-zc] .zc-stepnav__item--locked .zc-stepnav__num { border-style: dashed; }
[data-zc] .zc-stepnav__item--optional { margin-left: 10px; border-left: 1px dashed var(--zc-rule); }
[data-zc] .zc-stepnav__optional {
  padding: 0 5px;
  border: 1px solid var(--zc-rule);
  border-radius: 1px;
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: var(--zc-track);
  line-height: 1.5;
  color: var(--zc-ink-2);
}
/* 尺上只保留“非待开始”的状态字，避免五段文字挤成噪音 */
[data-zc] .zc-stepnav .zc-stage { border: 0; background: transparent; padding: 0; font-size: 10px; letter-spacing: 0.06em; opacity: 0.85; }
[data-zc] .zc-stepnav .zc-stage--todo,
[data-zc] .zc-stepnav .zc-stage--locked { display: none; }

/* ---------- 4. 卡片与分区：线代替影 ---------- */
[data-zc] .zc-card-section,
[data-zc] .zc-details,
[data-zc] .zc-req,
[data-zc] .zc-table-wrap {
  border: 1px solid var(--zc-hair);
  border-radius: 2px;
  background: var(--zc-card);
  box-shadow: none;
}
[data-zc] .zc-card-section { padding: var(--zc-sp-4); }
[data-zc] .zc-card-section__title {
  margin: 0 0 var(--zc-sp-3);
  font-size: var(--zc-fs-sm);
  font-weight: 650;
  letter-spacing: 0.02em;
}
[data-zc] .zc-section-head {
  display: flex; align-items: center; gap: var(--zc-sp-3);
  padding: 10px var(--zc-sp-4);
  border-bottom: 1px solid var(--zc-hair);
}
[data-zc] .zc-section-head__title { margin: 0; font-size: var(--zc-fs-sm); font-weight: 650; }
[data-zc] .zc-section-head__sub { color: var(--zc-ink-2); font-size: var(--zc-fs-xs); }
[data-zc] .zc-hairline { height: 1px; border: 0; margin: var(--zc-sp-3) 0; background: var(--zc-hair); }

/* ---------- 5. 表格 + 证据带 ---------- */
[data-zc] .zc-table { font-size: var(--zc-fs-sm); }
[data-zc] .zc-table thead th {
  padding: 8px var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-rule);
  background: var(--zc-paper-2);
  color: var(--zc-ink-2);
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  font-weight: 500;
  letter-spacing: var(--zc-track);
  text-transform: uppercase;
}
[data-zc] .zc-table__cell {
  padding: 9px var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-hair-2);
}
[data-zc] .zc-table tbody tr:nth-child(even) .zc-table__cell { background: transparent; }
[data-zc] .zc-table__row.zc-is-clickable:hover .zc-table__cell { background: var(--zc-paper-2); }
[data-zc] .zc-table__row.zc-is-selected .zc-table__cell {
  background: color-mix(in srgb, var(--zc-teal) 7%, var(--zc-card));
  box-shadow: inset 2px 0 0 var(--zc-teal);
}
[data-zc] .zc-table tbody tr:last-child .zc-table__cell { border-bottom: 0; }
[data-zc] .zc-table tbody td:first-child {
  font-family: var(--zc-mono);
  font-size: 12px;
  letter-spacing: 0.02em;
  color: var(--zc-ink-2);
}
[data-zc] .zc-strip { display: inline-flex; align-items: center; gap: 2px; vertical-align: middle; }
[data-zc] .zc-strip__bar {
  display: block; width: 3px; height: 12px;
  background: var(--zc-rule);
  border-radius: 0;
}
[data-zc] .zc-strip__bar--ok { background: var(--zc-pine); }
[data-zc] .zc-strip__bar--relaxed { background: var(--zc-amber); }
[data-zc] .zc-strip__bar--failed { background: var(--zc-brick); }
[data-zc] .zc-strip__bar--not_run { background: var(--zc-rule); }
[data-zc] .zc-strip__more {
  margin-left: 4px;
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  color: var(--zc-ink-2);
}

/* ---------- 6. 按钮：墨色主按钮 ---------- */
[data-zc] .zc-btn {
  min-height: 30px;
  padding: 0 11px;
  border: 1px solid var(--zc-rule);
  border-radius: 2px;
  background: transparent;
  color: var(--zc-ink);
  font-size: var(--zc-fs-sm);
  font-weight: 500;
  box-shadow: none;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
[data-zc] .zc-btn:hover:not(:disabled) { background: var(--zc-paper-2); border-color: var(--zc-ink-2); }
[data-zc] .zc-btn:focus-visible { outline: 2px solid var(--zc-teal); outline-offset: 1px; box-shadow: none; }
[data-zc] .zc-btn:disabled { opacity: 0.45; }
[data-zc] .zc-btn--primary {
  border-color: var(--zc-ink);
  background: var(--zc-ink);
  color: var(--zc-card);
  font-weight: 600;
  letter-spacing: 0.01em;
}
[data-zc] .zc-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--zc-ink) 84%, var(--zc-teal));
  border-color: color-mix(in srgb, var(--zc-ink) 84%, var(--zc-teal));
}
[data-zc] .zc-btn--primary:disabled { background: color-mix(in srgb, var(--zc-ink) 38%, var(--zc-paper)); border-color: transparent; }
[data-zc] .zc-btn--text { border-color: transparent; color: var(--zc-teal); }
[data-zc] .zc-btn--text:hover:not(:disabled) { background: color-mix(in srgb, var(--zc-teal) 9%, transparent); border-color: transparent; }
[data-zc] .zc-btn--danger { border-color: var(--zc-brick); background: var(--zc-brick); color: var(--zc-card); }
[data-zc] .zc-icon-btn { min-width: 26px; padding: 0 5px; }

/* ---------- 7. 表单 ---------- */
[data-zc] .zc-field { gap: 5px; }
[data-zc] .zc-field__label-text { font-size: var(--zc-fs-sm); font-weight: 600; letter-spacing: 0.01em; }
[data-zc] .zc-field__hint { font-size: var(--zc-fs-xs); line-height: 1.55; color: var(--zc-ink-2); }
[data-zc] .zc-input,
[data-zc] .zc-select {
  min-height: 32px;
  border: 1px solid var(--zc-rule);
  border-radius: 2px;
  background: var(--zc-card);
  color: var(--zc-ink);
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}
[data-zc] .zc-input:hover:not(:disabled),
[data-zc] .zc-select:hover:not(:disabled) { border-color: var(--zc-ink-2); }
[data-zc] .zc-input:focus-visible,
[data-zc] .zc-select:focus-visible {
  outline: 2px solid var(--zc-teal);
  outline-offset: 1px;
  border-color: var(--zc-teal);
  box-shadow: none;
}
[data-zc] .zc-input[aria-invalid="true"] { border-color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 4%, var(--zc-card)); }
[data-zc] .zc-check__input { accent-color: var(--zc-teal); }

/* ---------- 8. 印章与标记 ---------- */
[data-zc] .zc-chip {
  gap: 5px;
  padding: 1px 7px;
  border: 1px solid currentColor;
  border-radius: 1px;
  background: transparent;
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: 0.06em;
  line-height: 1.6;
}
[data-zc] .zc-chip--passed { color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 8%, transparent); }
[data-zc] .zc-chip--conditional { color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 9%, transparent); }
[data-zc] .zc-chip--failed { color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 9%, transparent); }
[data-zc] .zc-chip--skipped { color: var(--zc-ink-2); border-style: dashed; border-color: var(--zc-rule); background: transparent; }
[data-zc] .zc-chip--not_run { color: var(--zc-ink-2); background: transparent; border-color: transparent; }
[data-zc] .zc-chip--running { color: var(--zc-teal); background: transparent; border-color: var(--zc-teal); }
[data-zc] .zc-chip--blocked { color: var(--zc-brick); background: transparent; }
[data-zc] .zc-stage {
  border: 1px solid transparent;
  border-radius: 1px;
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: 0.06em;
}
[data-zc] .zc-stage--done { color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 8%, transparent); }
[data-zc] .zc-stage--in_progress { color: var(--zc-teal); background: color-mix(in srgb, var(--zc-teal) 8%, transparent); }
[data-zc] .zc-stage--stale { color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 9%, transparent); }
[data-zc] .zc-mark {
  gap: 6px;
  padding: 0 6px;
  border: 1px solid var(--zc-rule);
  border-radius: 1px;
  background: transparent;
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: 0.04em;
  line-height: 1.7;
}
[data-zc] .zc-mark::before {
  content: "";
  width: 5px; height: 5px;
  border-radius: 0;
  background: currentColor;
  opacity: 0.9;
}
[data-zc] .zc-mark--ac { border-color: color-mix(in srgb, var(--zc-teal) 45%, transparent); color: var(--zc-teal); background: transparent; }
[data-zc] .zc-mark--dom { border-color: color-mix(in srgb, var(--zc-pine) 45%, transparent); color: var(--zc-pine); background: transparent; }
[data-zc] .zc-mark--heuristic { border-color: color-mix(in srgb, var(--zc-amber) 45%, transparent); color: var(--zc-amber); background: transparent; }
[data-zc] .zc-mark--none { border-style: dashed; color: var(--zc-ink-2); background: transparent; }
[data-zc] .zc-mark--none::before { opacity: 0.4; }
[data-zc] .zc-mark--ok { border-color: color-mix(in srgb, var(--zc-pine) 45%, transparent); color: var(--zc-pine); background: transparent; }
[data-zc] .zc-mark--err { border-color: color-mix(in srgb, var(--zc-brick) 45%, transparent); color: var(--zc-brick); background: transparent; }
[data-zc] .zc-mark--mute { border-style: dashed; color: var(--zc-ink-2); background: transparent; }
[data-zc] .zc-mark__hint { opacity: 0.7; }
[data-zc] .zc-authslot { display: inline-flex; align-items: center; gap: var(--zc-sp-1); }
[data-zc] .zc-casemeta { gap: var(--zc-sp-2); row-gap: var(--zc-sp-1); }

/* ---------- 9. 提示条 ---------- */
[data-zc] .zc-notice {
  border: 1px solid var(--zc-hair);
  border-left: 3px solid var(--zc-rule);
  border-radius: 2px;
  background: var(--zc-card);
  padding: 10px 12px;
}
[data-zc] .zc-notice--info { border-left-color: var(--zc-teal); background: color-mix(in srgb, var(--zc-teal) 5%, var(--zc-card)); }
[data-zc] .zc-notice--warn { border-left-color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 6%, var(--zc-card)); }
[data-zc] .zc-notice--err { border-left-color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 5%, var(--zc-card)); }
[data-zc] .zc-notice--ok { border-left-color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 5%, var(--zc-card)); }
[data-zc] .zc-notice__title { font-size: var(--zc-fs-sm); font-weight: 650; }
`;
