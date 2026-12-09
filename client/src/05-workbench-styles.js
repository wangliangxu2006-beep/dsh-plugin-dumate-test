// 05 · 工作站：把五个页面收进一个壳（模式轨 / 运行栏 / 证据区 / 状态条）。
// 只引用 01 的令牌与 color-mix；新的“铬色”三枚在 01 里定义。
var ZC_WORKBENCH_CSS = `
[data-zc] {
  --zc-chrome-line: color-mix(in srgb, var(--zc-on-chrome) 12%, transparent);
  --zc-chrome-line-2: color-mix(in srgb, var(--zc-on-chrome) 7%, transparent);
  --zc-film-line: color-mix(in srgb, var(--zc-ink) 8%, transparent);
}

/* ---------- 1. 壳 ---------- */
[data-zc] .zc-app.zc-wb {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  grid-template-areas: "rail run" "rail body" "rail task" "rail status";
  height: -webkit-fill-available;
  height: stretch;
  min-height: 480px;
  background: var(--zc-paper);
}
[data-zc] .zc-wb-rail {
  grid-area: rail;
  display: flex; flex-direction: column; align-items: stretch;
  background: var(--zc-chrome);
  border-right: 1px solid var(--zc-chrome-line);
}
[data-zc] .zc-wb-rail__brand {
  height: 46px;
  display: grid; place-items: center;
  border-bottom: 1px solid var(--zc-chrome-line);
  color: var(--zc-on-chrome);
  font-family: var(--zc-mono); font-size: 11px; letter-spacing: .08em;
}
[data-zc] .zc-wb-rail__brand i { display: block; width: 9px; height: 9px; background: var(--zc-oxide); }
[data-zc] .zc-wb-rail__nav { display: flex; flex-direction: column; padding-top: 6px; }
[data-zc] .zc-wb-rail__item {
  position: relative;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
  height: 58px; align-self: stretch; margin: 2px 8px;
  border: 0; border-radius: 2px; background: transparent; cursor: pointer;
  color: color-mix(in srgb, var(--zc-on-chrome) 70%, transparent);
  font: inherit;
  transition: background 0.12s ease, color 0.12s ease;
}
[data-zc] .zc-wb-rail__item:hover { background: var(--zc-chrome-2); color: var(--zc-on-chrome); }
[data-zc] .zc-wb-rail__label { font-size: 12.5px; font-weight: 500; letter-spacing: .04em; }
[data-zc] .zc-wb-rail__mark { width: 5px; height: 5px; border-radius: 50%; background: color-mix(in srgb, var(--zc-on-chrome) 35%, transparent); }
[data-zc] .zc-wb-rail__mark.done { background: var(--zc-pine); }
[data-zc] .zc-wb-rail__mark.stale { background: var(--zc-amber); }
/* 选中：反白成纸片，绝不靠一点点亮度差 */
[data-zc] .zc-wb-rail__item.on {
  background: var(--zc-card); color: var(--zc-ink); font-weight: 650;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--zc-ink) 10%, transparent), inset 0 0 0 1px var(--zc-rule);
}
[data-zc] .zc-wb-rail__item.on::before {
  content: ""; position: absolute; left: -8px; top: 12px; bottom: 12px; width: 3px; background: var(--zc-oxide);
}
[data-zc] .zc-wb-rail__item.on .zc-wb-rail__mark { background: var(--zc-oxide); }
[data-zc] .zc-wb-rail__foot { margin-top: auto; padding-bottom: 8px; }

/* ---------- 2. 运行栏 ---------- */
[data-zc] .zc-wb-run {
  grid-area: run;
  display: flex; align-items: center; gap: var(--zc-sp-3);
  min-height: 46px; padding: 0 var(--zc-sp-4);
  background: var(--zc-card);
  border-bottom: 1px solid var(--zc-hair);
}
[data-zc] .zc-wb-run__proj {
  display: inline-flex; align-items: center; gap: 8px;
  border: 0; background: transparent; cursor: pointer; font: inherit;
  color: var(--zc-ink); font-size: 13px; font-weight: 650; letter-spacing: .01em;
  padding: 4px 6px; border-radius: 2px;
}
[data-zc] .zc-wb-run__proj:hover { background: var(--zc-paper-2); }
[data-zc] .zc-wb-run__proj b { font-weight: 650; }
[data-zc] .zc-wb-run__caret { color: var(--zc-ink-2); font-size: 10px; }
[data-zc] .zc-wb-run__sep { width: 1px; height: 18px; background: var(--zc-hair); }
[data-zc] .zc-wb-run__kick {
  font-family: var(--zc-mono); font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--zc-ink-2);
}
[data-zc] .zc-wb-run__stats { display: flex; align-items: center; gap: 12px; margin-left: auto; }
[data-zc] .zc-wb-run__stat { display: flex; align-items: baseline; gap: 4px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); white-space: nowrap; }
[data-zc] .zc-wb-run__stat b { font-size: 13px; font-weight: 600; color: var(--zc-ink); }
[data-zc] .zc-wb-run__stat.ok b { color: var(--zc-pine); }
[data-zc] .zc-wb-run__stat.bad b { color: var(--zc-brick); }
[data-zc] .zc-wb-run__stat.warn b { color: var(--zc-amber); }
[data-zc] .zc-wb-run__actions { display: flex; align-items: center; gap: 6px; }

/* ---------- 3. 状态条 ---------- */
[data-zc] .zc-wb-status {
  grid-area: status;
  display: flex; align-items: center; gap: 14px;
  min-height: 24px; padding: 0 var(--zc-sp-4);
  background: var(--zc-chrome);
  border-top: 1px solid var(--zc-chrome-line);
  color: color-mix(in srgb, var(--zc-on-chrome) 62%, transparent);
  font-family: var(--zc-mono); font-size: 10.5px; letter-spacing: .04em;
}
[data-zc] .zc-wb-status b { color: var(--zc-on-chrome); font-weight: 600; }
[data-zc] .zc-wb-status .sp { margin-left: auto; }
[data-zc] .zc-wb-status .dot { display: inline-block; width: 5px; height: 5px; margin-right: 5px; background: var(--zc-pine); vertical-align: 1px; }
[data-zc] .zc-wb-status .dot.bad { background: var(--zc-brick); }
[data-zc] .zc-wb-status .dot.mute { background: color-mix(in srgb, var(--zc-on-chrome) 40%, transparent); }
[data-zc] .zc-app.zc-wb > .zc-taskbar { grid-area: task; border-top: 1px solid var(--zc-hair); }

/* ---------- 4. 内容区 ---------- */
[data-zc] .zc-wb-body {
  grid-area: body;
  display: flex; flex-direction: column; min-height: 0; min-width: 0;
  background: var(--zc-paper);
}
[data-zc] .zc-wb-body > .zc-workspace {
  flex: 1; min-height: 0; padding: var(--zc-sp-4);
  background-image: none;
}
[data-zc] .zc-wb-body .zc-workspace__head { align-items: center; padding-bottom: 10px; border-bottom: 1px solid var(--zc-hair); }
[data-zc] .zc-wb-body .zc-workspace__title { font-size: 17px; }
[data-zc] .zc-wb-body .zc-workspace__desc { margin-top: 2px; font-size: 12px; }
[data-zc] .zc-wb-body .zc-card-section,
[data-zc] .zc-wb-body .zc-table-wrap { border-radius: 2px; }
[data-zc] .zc-wb-body .zc-design-split {
  grid-template-columns: 300px minmax(0, 1fr); gap: 0; flex: 1; min-height: 0;
  border: 1px solid var(--zc-hair); border-radius: 2px; background: var(--zc-card);
}
[data-zc] .zc-wb-body .zc-design-split > * { min-height: 0; overflow: auto; }
[data-zc] .zc-wb-body .zc-design-split > * + * { border-left: 1px solid var(--zc-hair); }
/* 需求区在工作台里也是一条“带”，不是一张圆角卡 */
[data-zc] .zc-wb-body .zc-req {
  border: 0; border-radius: 0; background: transparent;
  border-bottom: 1px solid var(--zc-hair);
}
[data-zc] .zc-wb-body .zc-req__body { background: var(--zc-paper-2); }

/* ---------- 5. 评审工作站 ---------- */
[data-zc] .zc-rw {
  display: grid;
  grid-template-columns: 304px minmax(0, 1fr) 286px;
  min-height: 0; align-self: stretch;
  background: var(--zc-card);
}
[data-zc] .zc-rw__pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
[data-zc] .zc-rw__pane + .zc-rw__pane { border-left: 1px solid var(--zc-hair); }
[data-zc] .zc-rw__head {
  display: flex; align-items: center; gap: var(--zc-sp-2);
  min-height: 38px; padding: 0 var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-hair);
  background: var(--zc-paper-2);
}
[data-zc] .zc-rw__title { font-size: 12px; font-weight: 650; letter-spacing: .02em; }
[data-zc] .zc-rw__count { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
[data-zc] .zc-rw__chips { display: flex; gap: 4px; padding: 6px var(--zc-sp-3); border-bottom: 1px solid var(--zc-hair); flex-wrap: wrap; }
[data-zc] .zc-rw__chip {
  border: 1px solid var(--zc-rule); background: transparent; cursor: pointer;
  padding: 1px 7px; border-radius: 2px; font: inherit;
  font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2);
}
[data-zc] .zc-rw__chip.on { border-color: var(--zc-ink); color: var(--zc-ink); background: var(--zc-paper-2); }
[data-zc] .zc-rw__list { flex: 1; overflow: auto; }
[data-zc] .zc-rw__row {
  display: grid; grid-template-columns: 24px minmax(0, 1fr);
  gap: 6px; align-items: center;
  padding: 7px var(--zc-sp-3) 7px 8px;
  border-bottom: 1px solid var(--zc-film-line);
  border-left: 2px solid transparent;
}
[data-zc] .zc-rw__row.picked { background: color-mix(in srgb, var(--zc-oxide) 7%, var(--zc-card)); }
[data-zc] .zc-rw__open {
  display: grid; grid-template-columns: 52px minmax(0, 1fr) 16px; gap: 8px; align-items: center;
  min-width: 0; padding: 0; border: 0; background: transparent;
  text-align: left; cursor: pointer; font: inherit; color: inherit;
}
[data-zc] .zc-rw__open:hover .ttl { color: var(--zc-teal); }
[data-zc] .zc-rw__check {
  width: 17px; height: 17px; margin: 0 0 0 3px;
  accent-color: var(--zc-teal); cursor: pointer; flex: none;
}
[data-zc] .zc-rw__check:hover { outline: 2px solid color-mix(in srgb, var(--zc-teal) 35%, transparent); outline-offset: 2px; }
[data-zc] .zc-rw__hint {
  padding: 5px var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-hair);
  background: color-mix(in srgb, var(--zc-amber) 6%, var(--zc-card));
  color: var(--zc-ink-2); font-size: 11px;
}
[data-zc] .zc-rw__bulk {
  display: flex; align-items: center; gap: 4px; flex-wrap: nowrap;
  padding: 7px var(--zc-sp-3);
  border-bottom: 1px solid var(--zc-hair);
  background: color-mix(in srgb, var(--zc-oxide) 7%, var(--zc-card));
}
[data-zc] .zc-rw__bulk-n { margin-right: auto; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); white-space: nowrap; }
[data-zc] .zc-rw__bulk .zc-btn { padding: 0 7px; min-height: 26px; font-size: 12px; }
[data-zc] .zc-rw__row:hover { background: var(--zc-paper-2); }
[data-zc] .zc-rw__row.on { background: var(--zc-paper-2); border-left-color: var(--zc-teal); }
[data-zc] .zc-rw__row .id { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
[data-zc] .zc-rw__row .ttl { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--zc-ink); }
[data-zc] .zc-rw__row .tape { grid-column: 2; display: flex; gap: 2px; margin-top: 3px; }
[data-zc] .zc-rw__row .tape i { width: 3px; height: 6px; background: var(--zc-rule); }
[data-zc] .zc-film__thumb img { display: block; width: -webkit-fill-available; width: stretch; height: 60px; object-fit: cover; }
[data-zc] .zc-rw__row .tape i.ok { background: var(--zc-pine); }
[data-zc] .zc-rw__row .tape i.relaxed { background: var(--zc-amber); }
[data-zc] .zc-rw__row .tape i.failed { background: var(--zc-brick); }
[data-zc] .zc-rw__mark { width: 8px; height: 8px; border: 1px solid var(--zc-rule); }
[data-zc] .zc-rw__mark.ok { border-color: var(--zc-pine); background: var(--zc-pine); }
[data-zc] .zc-rw__mark.failed { border-color: var(--zc-brick); background: var(--zc-brick); }
[data-zc] .zc-rw__mark.conditional { border-color: var(--zc-amber); background: var(--zc-amber); }
[data-zc] .zc-rw__mark.skipped { border-style: dashed; }

[data-zc] .zc-rw__film { flex: 1; overflow: auto; padding: var(--zc-sp-3) var(--zc-sp-4) 28px; background: var(--zc-card); }
[data-zc] .zc-rw__case-head { padding: 2px 0 10px; border-bottom: 1px solid var(--zc-hair); margin-bottom: 10px; }
[data-zc] .zc-rw__case-head .k { font-family: var(--zc-mono); font-size: 10px; letter-spacing: .12em; color: var(--zc-ink-2); }
[data-zc] .zc-rw__case-head h2 { margin: 4px 0 6px; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
[data-zc] .zc-rw__case-head .m { display: flex; gap: 12px; font-size: 11.5px; color: var(--zc-ink-2); }
[data-zc] .zc-film { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
[data-zc] .zc-film__row {
  display: grid; grid-template-columns: 26px 132px minmax(0, 1fr) 74px;
  gap: 10px; align-items: center;
  padding: 6px; border: 1px solid var(--zc-film-line); border-radius: 2px; background: var(--zc-card);
}
[data-zc] .zc-film__row.failed { border-color: color-mix(in srgb, var(--zc-brick) 45%, transparent); background: color-mix(in srgb, var(--zc-brick) 4%, var(--zc-card)); }
[data-zc] .zc-film__row.not_run { opacity: .6; }
[data-zc] .zc-film__n { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); text-align: right; }
[data-zc] .zc-film__thumb {
  height: 62px; border: 1px solid var(--zc-rule); border-radius: 1px;
  background:
    linear-gradient(180deg, color-mix(in srgb, var(--zc-ink) 4%, transparent), transparent 60%),
    repeating-linear-gradient(135deg, color-mix(in srgb, var(--zc-ink) 5%, transparent) 0 6px, transparent 6px 12px);
  display: grid; place-items: center;
  font-family: var(--zc-mono); font-size: 9px; color: var(--zc-ink-2); letter-spacing: .06em;
}
[data-zc] .zc-film__op { font-family: var(--zc-mono); font-size: 11.5px; color: var(--zc-ink); }
[data-zc] .zc-film__op em { font-style: normal; color: var(--zc-teal); }
[data-zc] .zc-film__lab { font-size: 12px; color: var(--zc-ink-2); margin-top: 2px; }
[data-zc] .zc-film__err { margin-top: 4px; font-size: 11.5px; color: var(--zc-brick); }
[data-zc] .zc-film__ms { text-align: right; font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }

[data-zc] .zc-rw__side { background: var(--zc-card); }
[data-zc] .zc-rw__verdict { padding: var(--zc-sp-3); border-bottom: 1px solid var(--zc-hair); }
[data-zc] .zc-rw__verdict .v { font-size: 15px; font-weight: 650; }
[data-zc] .zc-rw__verdict .v.failed { color: var(--zc-brick); }
[data-zc] .zc-rw__verdict .v.passed { color: var(--zc-pine); }
[data-zc] .zc-rw__verdict .v.conditional { color: var(--zc-amber); }
[data-zc] .zc-rw__verdict .s { margin-top: 2px; font-size: 11px; color: var(--zc-ink-2); }
[data-zc] .zc-rw__facts { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 6px 10px; padding: var(--zc-sp-3); font-size: 11.5px; }
[data-zc] .zc-rw__facts dt { color: var(--zc-ink-2); margin: 0; }
[data-zc] .zc-rw__facts dd { margin: 0; color: var(--zc-ink); word-break: break-all; }
[data-zc] .zc-rw__acts { margin-top: auto; padding: var(--zc-sp-3); display: grid; gap: 6px; border-top: 1px solid var(--zc-hair); }
[data-zc] .zc-rw__empty { display: grid; place-items: center; align-self: stretch; min-height: 120px; color: var(--zc-ink-2); font-size: 12px; text-align: center; padding: var(--zc-sp-5); }


/* ---------- 8. 项目切换浮层 / 运行编号 / 证据视频 ---------- */
[data-zc] .zc-wb-run__projwrap { position: relative; }
[data-zc] .zc-wb-run__proj {
  display: inline-flex; align-items: center; gap: 8px;
  min-height: 30px; padding: 3px 10px;
  border: 1px solid transparent; border-radius: 2px;
  background: transparent; cursor: pointer; font: inherit;
  color: var(--zc-ink); font-size: 13px; font-weight: 650; letter-spacing: .01em;
}
[data-zc] .zc-wb-run__proj:hover { background: var(--zc-paper-2); border-color: var(--zc-rule); }
[data-zc] .zc-wb-run__proj[aria-expanded="true"] { background: var(--zc-paper-2); border-color: var(--zc-rule); }
[data-zc] .zc-wb-run__caret { font-size: 9px; color: var(--zc-ink-2); }
[data-zc] .zc-wb-run__menu {
  position: absolute; top: 38px; left: 0; z-index: 1200; width: 306px;
  padding: 4px; background: var(--zc-card);
  border: 1px solid var(--zc-rule); border-radius: 3px;
  box-shadow: 0 14px 30px -20px color-mix(in srgb, var(--zc-ink) 55%, transparent);
  max-height: 340px; overflow: auto;
}
[data-zc] .zc-wb-run__mi {
  display: flex; flex-direction: column; gap: 2px; width: -webkit-fill-available; width: stretch;
  padding: 7px 9px; border: 0; border-radius: 2px; background: transparent;
  text-align: left; cursor: pointer; font: inherit;
}
[data-zc] .zc-wb-run__mi:hover { background: var(--zc-paper-2); }
[data-zc] .zc-wb-run__mi.on { background: color-mix(in srgb, var(--zc-teal) 8%, var(--zc-card)); }
[data-zc] .zc-wb-run__mi .n { font-size: 12.5px; color: var(--zc-ink); }
[data-zc] .zc-wb-run__mi .m { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
[data-zc] .zc-wb-run__msep { height: 1px; margin: 4px 6px; background: var(--zc-hair); }
[data-zc] .zc-wb-run__run { display: inline-flex; align-items: baseline; gap: 6px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); }
[data-zc] .zc-wb-run__run b { color: var(--zc-ink); font-weight: 500; }
[data-zc] .zc-rw__media { padding: 10px 12px; border-top: 1px solid var(--zc-hair); }
[data-zc] .zc-rw__media-h { font-size: 11.5px; font-weight: 650; margin-bottom: 6px; }
[data-zc] .zc-rw__video { display: block; width: -webkit-fill-available; width: stretch; max-height: 140px; background: var(--zc-term-bg); border: 1px solid var(--zc-rule); border-radius: 2px; }
[data-zc] .zc-rw__media-empty { padding: 10px; border: 1px dashed var(--zc-rule); border-radius: 2px; color: var(--zc-ink-2); font-size: 11.5px; text-align: center; }
[data-zc] .zc-vid { position: relative; display: flex; flex-direction: column; gap: 6px; }
[data-zc] .zc-vid__badge { position: absolute; top: 6px; right: 6px; padding: 1px 6px; font-family: var(--zc-mono); font-size: 10.5px; line-height: 1.6; color: var(--zc-card); background: color-mix(in srgb, var(--zc-ink) 72%, transparent); border-radius: 2px; pointer-events: none; }
[data-zc] .zc-vid__el { display: block; width: -webkit-fill-available; width: stretch; max-height: 140px; background: var(--zc-log-bg); border: 1px solid var(--zc-rule); border-radius: 2px; }
[data-zc] .zc-vid--tall .zc-vid__el { max-height: 320px; }
[data-zc] .zc-vid__bar { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); }
[data-zc] .zc-vid__dl { color: var(--zc-teal); text-decoration: none; border-bottom: 1px solid currentColor; white-space: nowrap; }

/* ---------- 6. 窄屏 ---------- */
@media (max-width: 1240px) {
  /* 窄一点就收缩统计，优先保住“结论栏” */
  [data-zc] .zc-wb-run__stat:nth-child(2), [data-zc] .zc-wb-run__stat:nth-child(4) { display: none; }
  [data-zc] .zc-rw { grid-template-columns: 264px minmax(0, 1fr) 244px; }
}
@media (max-width: 1080px) {
  [data-zc] .zc-rw { grid-template-columns: 232px minmax(0, 1fr) 220px; }
  [data-zc] .zc-wb-run__stat:nth-child(5) { display: none; }
  /* 证据行：窄屏去掉缩略图，文字占满，避免一字一行 */
  [data-zc] .zc-film__row { grid-template-columns: 22px minmax(0, 1fr) 48px; }
  [data-zc] .zc-film__thumb { display: none; }
  [data-zc] .zc-wb-run__actions { flex: 0 0 auto; }
  [data-zc] .zc-wb-run__actions .zc-btn { white-space: nowrap; }
}
@media (max-width: 899px) {
  [data-zc] .zc-app.zc-wb { grid-template-columns: minmax(0, 1fr); grid-template-areas: "run" "body" "task" "status"; }
  [data-zc] .zc-wb-rail { display: none; }
  [data-zc] .zc-rw { grid-template-columns: minmax(0, 1fr); }
  [data-zc] .zc-rw__pane.list { display: none; }
}

/* ---------- 7. 深色 ---------- */
@media (prefers-color-scheme: dark) {
  [data-zc] .zc-wb-run { background: var(--zc-card); }
  [data-zc] .zc-film__row { background: color-mix(in srgb, var(--zc-ink) 3%, var(--zc-card)); }
  [data-zc] .zc-film__thumb { background-color: color-mix(in srgb, var(--zc-ink) 5%, transparent); }
}
`;
