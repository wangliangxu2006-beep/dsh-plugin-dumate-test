// 外壳布局、布局工具类与响应式规则（T27）。
// R9：本文件只使用 var(--zc-*) 令牌与 color-mix()，不出现任何字面颜色。
var ZC_LAYOUT_CSS = `
/* ---- 三栏布局：顶栏跨两列，项目列表在左，任务栏在底部 ---- */
.zc-app {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas: "top top" "side main" "task task";
  height: -webkit-fill-available;
  height: stretch;
  min-height: 420px;
  background: var(--zc-bg);
  color: var(--zc-text);
}
.zc-topbar {
  grid-area: top;
  display: flex;
  align-items: center;
  gap: var(--zc-sp-3);
  min-height: 48px;
  padding: 0 var(--zc-sp-4);
  border-bottom: 1px solid var(--zc-border);
  background: var(--zc-surface);
}
.zc-sidebar {
  grid-area: side;
  display: flex;
  flex-direction: column;
  gap: var(--zc-sp-3);
  min-height: 0;
  padding: var(--zc-sp-3);
  border-right: 1px solid var(--zc-border);
  overflow: auto;
}
.zc-main {
  grid-area: main;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.zc-main--center {
  align-items: center;
  justify-content: center;
  padding: var(--zc-sp-5);
}
.zc-workspace {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--zc-sp-3);
  min-height: 0;
  padding: var(--zc-sp-4);
  overflow: auto;
}
.zc-workspace__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--zc-sp-3);
}
.zc-workspace__heading { min-width: 0; }
.zc-workspace__title { margin: 0; font-size: var(--zc-fs-xl); font-weight: 600; }
.zc-workspace__desc { margin: var(--zc-sp-1) 0 0; font-size: var(--zc-fs-sm); }
.zc-workspace__actions { display: flex; flex: 0 0 auto; flex-wrap: wrap; align-items: center; gap: var(--zc-sp-2); }
.zc-workspace__body { display: flex; flex-direction: column; gap: var(--zc-sp-3); min-height: 0; }
.zc-drawer-area {
  width: 420px;
  flex: 0 0 420px;
  min-height: 0;
  border-left: 1px solid var(--zc-border);
  overflow: auto;
}

/* ---- 布局工具类 ---- */
.zc-row { display: flex; align-items: center; gap: var(--zc-sp-2); flex-wrap: wrap; }
.zc-col { display: flex; flex-direction: column; gap: var(--zc-sp-2); }
.zc-stack { display: flex; flex-direction: column; gap: var(--zc-sp-3); }
.zc-actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--zc-sp-2); }
.zc-spacer { flex: 1 1 auto; }
.zc-muted { color: var(--zc-text-2); }
.zc-mono { font-family: var(--zc-mono); }
.zc-truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zc-scroll { min-height: 0; overflow: auto; }
.zc-gap-1 { gap: var(--zc-sp-1); }
.zc-gap-2 { gap: var(--zc-sp-2); }
.zc-gap-3 { gap: var(--zc-sp-3); }
.zc-gap-4 { gap: var(--zc-sp-4); }

/* ---- 顶栏 ---- */
.zc-topbar__brand { display: flex; align-items: baseline; gap: var(--zc-sp-2); min-width: 0; }
.zc-topbar__title { font-size: var(--zc-fs-lg); font-weight: 700; white-space: nowrap; }
.zc-topbar__project { min-width: 0; overflow: hidden; color: var(--zc-text-2); font-size: var(--zc-fs-sm); text-overflow: ellipsis; white-space: nowrap; }
.zc-topbar__project-wrap { position: relative; }
.zc-project-popover { position: absolute; top: 38px; left: 0; z-index: 1100; min-width: 220px; }
.zc-runtime--warn { border-color: var(--zc-warn); color: var(--zc-warn); }

/* ---- 项目列表 ---- */
.zc-sidebar__head { display: flex; align-items: center; justify-content: space-between; gap: var(--zc-sp-2); }
.zc-sidebar__title { margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-sm); font-weight: 600; }
.zc-project-list { display: flex; flex-direction: column; gap: var(--zc-sp-1); margin: 0; padding: 0; list-style: none; }
.zc-project-item { position: relative; }
.zc-project-item__row { display: flex; align-items: flex-start; gap: var(--zc-sp-1); }
.zc-project-item__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  padding: var(--zc-sp-2);
  border: 1px solid var(--zc-transparent);
  border-radius: var(--zc-radius);
  background: var(--zc-transparent);
  color: var(--zc-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.zc-project-item__main:hover { background: var(--zc-surface); }
.zc-project-item--active .zc-project-item__main { border-color: var(--zc-accent); background: var(--zc-accent-soft); }
.zc-project-item__name { display: block; align-self: stretch; font-size: var(--zc-fs-sm); font-weight: 600; }
.zc-project-item__meta { display: block; align-self: stretch; color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
.zc-project-item .zc-menu { top: 34px; right: 0; left: auto; }

/* ---- 步骤导航 ---- */
.zc-stepnav {
  display: flex;
  align-items: stretch;
  gap: var(--zc-sp-1);
  padding: var(--zc-sp-2) var(--zc-sp-4);
  border-bottom: 1px solid var(--zc-border);
  background: var(--zc-bg);
  overflow-x: auto;
}
.zc-stepnav__item {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--zc-sp-1);
  padding: var(--zc-sp-1) var(--zc-sp-2);
  border: 1px solid var(--zc-transparent);
  border-radius: var(--zc-radius);
  background: var(--zc-transparent);
  color: var(--zc-text);
  font: inherit;
  font-size: var(--zc-fs-sm);
  white-space: nowrap;
  cursor: pointer;
}
.zc-stepnav__item:hover { background: var(--zc-surface); }
.zc-stepnav__item--active { border-color: var(--zc-accent); background: var(--zc-accent-soft); }
.zc-stepnav__num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--zc-surface-2);
  color: var(--zc-text-2);
  font-size: var(--zc-fs-xs);
}
.zc-stepnav__item--active .zc-stepnav__num { background: var(--zc-accent); color: var(--zc-bg); }
.zc-stepnav__optional { font-size: var(--zc-fs-xs); }

/* ---- 欢迎页 ---- */
.zc-welcome {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--zc-sp-3);
  padding: var(--zc-sp-6);
  text-align: center;
}
.zc-welcome__title { margin: 0; font-size: var(--zc-fs-xl); font-weight: 600; }
.zc-welcome__desc { max-width: 560px; margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-md); }
.zc-welcome__actions { display: flex; align-items: center; gap: var(--zc-sp-2); margin-top: var(--zc-sp-2); }

/* ---- 任务栏与日志 ---- */
.zc-taskbar {
  grid-area: task;
  display: flex;
  align-items: center;
  gap: var(--zc-sp-3);
  padding: var(--zc-sp-2) var(--zc-sp-4);
  border-top: 1px solid var(--zc-border);
  background: var(--zc-surface);
}
.zc-taskbar__main { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
.zc-taskbar__row { display: flex; align-items: center; gap: var(--zc-sp-2); min-width: 0; }
.zc-taskbar__label { font-size: var(--zc-fs-sm); font-weight: 600; }
.zc-taskbar__status,
.zc-taskbar__count,
.zc-taskbar__current { color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
.zc-taskbar__summary { font-size: var(--zc-fs-sm); }
.zc-taskbar__actions { display: flex; flex: 0 0 auto; align-items: center; gap: var(--zc-sp-2); }
.zc-taskbar .zc-progress { min-width: 220px; }
.zc-task-log {
  max-height: 50vh;
  padding: var(--zc-sp-2);
  border: 1px solid var(--zc-border-2);
  border-radius: var(--zc-radius);
  background: var(--zc-surface);
  overflow: auto;
  font-size: var(--zc-fs-xs);
}
.zc-task-log__line { white-space: pre-wrap; word-break: break-all; }

/* ---- 窄屏：项目列表收进顶栏下拉，抽屉全屏 ---- */
@media (max-width: 899px) {
  .zc-app {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "top" "main" "task";
  }
  .zc-sidebar--narrow { display: none; }
  .zc-project-popover { display: block; }
  .zc-drawer-area { display: none; }
  .zc-overlay:has(> .zc-drawer) { padding: 0; }
  .zc-drawer {
    width: 100vw !important;
    height: 100vh;
    max-width: 100vw;
    max-height: 100vh;
    border: 0;
  }
}
@media (min-width: 900px) {
  .zc-project-popover { display: none; }
}

/* ---- 更窄：步骤导航横向滚动，表格改卡片 ---- */
@media (max-width: 599px) {
  .zc-topbar { padding: 0 var(--zc-sp-2); }
  .zc-stepnav { padding: var(--zc-sp-2); }
  .zc-workspace { padding: var(--zc-sp-2); }
  .zc-table--cards thead { display: none; }
  .zc-table--cards tbody tr {
    display: block;
    margin-bottom: var(--zc-sp-2);
    border: 1px solid var(--zc-border);
    border-radius: var(--zc-radius);
    overflow: hidden;
  }
  .zc-table--cards .zc-table__cell {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--zc-sp-2);
    border-bottom: 1px solid var(--zc-border-2);
    text-align: right;
  }
  .zc-table--cards .zc-table__cell::before {
    content: attr(data-label);
    color: var(--zc-text-2);
    text-align: left;
  }
  .zc-table--cards tbody tr .zc-table__cell:last-child { border-bottom: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .zc-app *,
  .zc-app *::before,
  .zc-app *::after {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
`;
