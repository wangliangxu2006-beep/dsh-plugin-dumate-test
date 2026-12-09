// 04 · 视觉层续：统计、空状态、需求区、报告与深色。与 03 同一套令牌，拆开只为守住 500 行上限。
var ZC_DETAIL_CSS = `
/* ---------- 10. 统计：数字是主角 ---------- */
[data-zc] .zc-statstrip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
  gap: 0;
  border: 1px solid var(--zc-hair);
  border-radius: 2px;
  background: var(--zc-card);
  overflow: hidden;
}
[data-zc] .zc-stat {
  position: static;
  padding: 12px 14px 13px;
  border: 0;
  border-right: 1px solid var(--zc-hair);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}
[data-zc] .zc-stat:last-child { border-right: 0; }
[data-zc] .zc-stat::before { content: none; }
[data-zc] .zc-stat__k {
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: var(--zc-track);
  text-transform: uppercase;
  color: var(--zc-ink-2);
}
[data-zc] .zc-stat__v {
  margin-top: 4px;
  font-family: var(--zc-mono);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
  color: var(--zc-ink);
}
[data-zc] .zc-stat--ok .zc-stat__v { color: var(--zc-pine); }
[data-zc] .zc-stat--warn .zc-stat__v { color: var(--zc-amber); }
[data-zc] .zc-stat--err .zc-stat__v { color: var(--zc-brick); }
[data-zc] .zc-stat--accent .zc-stat__v { color: var(--zc-teal); }
[data-zc] .zc-stat__d { margin-top: 3px; color: var(--zc-ink-2); font-size: 11px; line-height: 1.4; }

/* ---------- 11. 空状态：准星 ---------- */
[data-zc] .zc-empty { gap: var(--zc-sp-2); padding: var(--zc-sp-6) var(--zc-sp-4); }
[data-zc] .zc-empty__art {
  position: relative;
  width: 56px; height: 56px;
  margin-bottom: 6px;
  border: 1px dashed var(--zc-rule);
  border-radius: 0;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), var(--zc-hair) 50%, transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--zc-hair) 50%, transparent calc(50% + 0.5px));
}
[data-zc] .zc-empty__art::before {
  content: "";
  position: absolute;
  inset: 18px;
  border: 1px solid color-mix(in srgb, var(--zc-teal) 50%, transparent);
}
[data-zc] .zc-empty__art::after {
  content: "";
  position: absolute;
  left: 50%; top: 50%;
  width: 3px; height: 3px;
  margin: -1.5px 0 0 -1.5px;
  background: var(--zc-teal);
}
[data-zc] .zc-empty__title { font-size: var(--zc-fs-md); font-weight: 650; }
[data-zc] .zc-empty__desc { max-width: 44ch; line-height: 1.65; color: var(--zc-ink-2); }

/* ---------- 12. 需求与 AC 区 ---------- */
[data-zc] .zc-req { overflow: hidden; }
[data-zc] .zc-req__head {
  display: flex; align-items: center; gap: var(--zc-sp-3);
  padding: 10px var(--zc-sp-4);
  background: var(--zc-card);
  border: 0;
  width: -webkit-fill-available;
  width: stretch;
  color: var(--zc-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
[data-zc] .zc-req__head:hover { background: var(--zc-paper-2); }
[data-zc] .zc-req__head:focus-visible { outline: 2px solid var(--zc-teal); outline-offset: -2px; }
[data-zc] .zc-req__icon {
  display: grid; place-items: center;
  width: 24px; height: 24px;
  border: 1px solid color-mix(in srgb, var(--zc-teal) 55%, transparent);
  border-radius: 1px;
  background: transparent;
  color: var(--zc-teal);
  font-family: var(--zc-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
}
[data-zc] .zc-req__title { font-size: var(--zc-fs-sm); font-weight: 650; }
[data-zc] .zc-req__sub { color: var(--zc-ink-2); font-size: var(--zc-fs-xs); }
[data-zc] .zc-req__caret { margin-left: auto; color: var(--zc-ink-2); font-family: var(--zc-mono); }
[data-zc] .zc-req--open .zc-req__caret { transform: rotate(90deg); }
[data-zc] .zc-req__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: var(--zc-sp-4);
  padding: var(--zc-sp-4);
  border-top: 1px solid var(--zc-hair);
  background: var(--zc-paper-2);
}
[data-zc] .zc-req__body > .zc-col { min-width: 0; }
[data-zc] .zc-req__drop {
  display: flex; align-items: center; justify-content: center;
  padding: var(--zc-sp-4);
  border: 1px dashed var(--zc-rule);
  border-radius: 2px;
  background: transparent;
  color: var(--zc-ink-2);
  font-size: var(--zc-fs-xs);
  text-align: center;
}
[data-zc] .zc-req__textarea {
  min-height: 92px; resize: vertical;
  padding: var(--zc-sp-2) var(--zc-sp-3);
  font-family: var(--zc-mono);
  font-size: 11.5px;
  line-height: 1.7;
}
[data-zc] .zc-req__list {
  display: flex; flex-direction: column; gap: 0;
  max-height: 236px; overflow: auto;
  border: 1px solid var(--zc-hair);
  border-radius: 2px;
  background: var(--zc-card);
}
[data-zc] .zc-req__item {
  display: flex; align-items: flex-start; gap: var(--zc-sp-2);
  padding: 7px var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-hair-2);
  font-size: var(--zc-fs-xs);
}
[data-zc] .zc-req__item:last-child { border-bottom: 0; }
[data-zc] .zc-req__item:hover { background: var(--zc-paper-2); }
[data-zc] .zc-req__id { flex: 0 0 auto; color: var(--zc-teal); font-family: var(--zc-mono); font-size: var(--zc-mono-sm); }
[data-zc] .zc-req__text { min-width: 0; color: var(--zc-ink); line-height: 1.6; }
[data-zc] .zc-req__badge {
  padding: 0 6px;
  border: 1px solid var(--zc-rule);
  border-radius: 1px;
  background: transparent;
  color: var(--zc-ink-2);
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: 0.04em;
  line-height: 1.7;
}

/* ---------- 13. 工具栏 / 报告行 / 预览 ---------- */
[data-zc] .zc-toolbar-filters {
  gap: var(--zc-sp-2);
  padding: 8px 0;
  border-top: 1px solid var(--zc-hair);
  border-bottom: 1px solid var(--zc-hair);
}
[data-zc] .zc-report-row {
  display: flex; align-items: center; gap: var(--zc-sp-3);
  padding: 9px 12px;
  border: 1px solid var(--zc-hair);
  border-radius: 2px;
  background: var(--zc-card);
  font-family: var(--zc-mono);
  font-size: 12px;
}
[data-zc] .zc-report-row:hover { background: var(--zc-paper-2); }
[data-zc] .zc-report-preview,
[data-zc] iframe { border-radius: 2px; }
[data-zc] .zc-task-log {
  border: 1px solid var(--zc-log-rule);
  border-radius: 2px;
  font-family: var(--zc-mono);
  font-size: 11.5px;
}

/* ---------- 13.5 详情页签：做成“索引舌片”，不再是按钮组 ---------- */
[data-zc] [role="tablist"] { gap: 2px; border-bottom: 1px solid var(--zc-hair); }
[data-zc] [role="tablist"] .zc-btn {
  min-height: 30px;
  padding: 0 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--zc-ink-2);
  font-weight: 500;
}
[data-zc] [role="tablist"] .zc-btn:hover:not(:disabled) { background: var(--zc-paper-2); border-color: transparent; color: var(--zc-ink); }
[data-zc] [role="tablist"] .zc-btn--primary {
  background: transparent;
  border-bottom-color: var(--zc-teal);
  color: var(--zc-ink);
  font-weight: 650;
}
[data-zc] .zc-report-row .zc-btn { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; font-size: 12px; }

/* ---------- 14. 窄屏 ---------- */
@media (max-width: 899px) {
  [data-zc] .zc-workspace { padding: var(--zc-sp-3); }
  [data-zc] .zc-stepnav { padding: 0 var(--zc-sp-2); }
  [data-zc] .zc-stepnav__item { padding: 0 9px; }
  [data-zc] .zc-req__body { grid-template-columns: minmax(0, 1fr); }
  [data-zc] .zc-statstrip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  [data-zc] .zc-stat:nth-child(2n) { border-right: 0; }
}

/* ---------- 15. 深色：纸变墨，线变亮 ---------- */
@media (prefers-color-scheme: dark) {
  [data-zc] .zc-workspace { background-image:
    repeating-linear-gradient(to bottom, transparent 0 31px, color-mix(in srgb, var(--zc-ink) 2%, transparent) 31px 32px),
    repeating-linear-gradient(to right, transparent 0 31px, color-mix(in srgb, var(--zc-ink) 2%, transparent) 31px 32px); }
  [data-zc] .zc-btn--primary { background: var(--zc-teal); border-color: var(--zc-teal); color: var(--zc-term-bg); }
  [data-zc] .zc-btn--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--zc-teal) 85%, var(--zc-ink)); border-color: transparent; }
  [data-zc] .zc-chip--passed,
  [data-zc] .zc-chip--failed,
  [data-zc] .zc-chip--conditional { background: transparent; }
  [data-zc] .zc-table thead th { background: color-mix(in srgb, var(--zc-ink) 6%, var(--zc-card)); }
}
`;
