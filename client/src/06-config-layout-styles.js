// 06 · 配置页：把原来四张通栏大卡改成两栏紧凑布局。
// 左栏放“要填的”（基本信息、测试账号），右栏放“要看/要核对的”（源码、连接结果），
// 高级选项仍横跨两栏收在底部。只覆盖 .zc-config-layout 内的元素，不碰其它页面。
var ZC_CONFIG_LAYOUT_CSS = `
[data-zc] .zc-stack.zc-config-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.92fr);
  grid-auto-rows: min-content;
  gap: var(--zc-sp-3) var(--zc-sp-4);
  align-items: start;
}
/* 顶部错误提示与高级选项横跨两栏 */
[data-zc] .zc-config-layout > .zc-notice,
[data-zc] .zc-config-layout > .zc-details { grid-column: 1 / -1; }

/* ---- 卡片：收紧留白，标题做成工作台式抬头（等宽小字 + 左侧色条） ---- */
[data-zc] .zc-config-layout .zc-card-section {
  min-width: 0;
  padding: 12px 16px 14px;
  gap: var(--zc-sp-2);
}
[data-zc] .zc-config-layout .zc-card-section__title {
  display: flex;
  align-items: center;
  gap: var(--zc-sp-2);
  margin: 0 0 2px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--zc-hair);
  color: var(--zc-ink-2);
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  font-weight: 600;
  letter-spacing: var(--zc-track);
  text-transform: uppercase;
}
[data-zc] .zc-config-layout .zc-card-section__title::before {
  content: '';
  flex: none;
  width: 3px;
  height: 11px;
  background: var(--zc-teal);
}
[data-zc] .zc-config-layout .zc-col { gap: var(--zc-sp-2); }

/* ---- 字段：标签小一号，输入框不要拉满整行 ---- */
[data-zc] .zc-config-layout .zc-field { gap: 5px; min-width: 0; }
[data-zc] .zc-config-layout .zc-field__label-text {
  color: var(--zc-ink-2);
  font-size: 11px;
  letter-spacing: 0.04em;
}
[data-zc] .zc-config-layout .zc-field__hint { margin: 0; font-size: 11px; line-height: 1.5; }
[data-zc] .zc-config-layout .zc-input { max-width: 520px; }
[data-zc] .zc-config-layout .zc-grid-2 { gap: var(--zc-sp-2) var(--zc-sp-3); }
/* 双列里的地址/账号本来就很长，占满各自一列，别在卡片右侧留一条空边 */
[data-zc] .zc-config-layout .zc-grid-2 .zc-input { max-width: none; }
[data-zc] .zc-config-layout .zc-inline-input-row .zc-input { max-width: none; }

/* ---- 源码目录：等宽可选中，长路径内部滚动而不是把两栏撑开 ---- */
[data-zc] .zc-config-layout .zc-readonly-box {
  padding: 7px 10px;
  max-height: 84px;
  overflow: auto;
  background: var(--zc-paper-2);
  border-color: var(--zc-hair);
  color: var(--zc-ink);
  font-size: 12px;
  line-height: 1.5;
}

/* ---- 连接检查：三行结果排成两列小表，失败原因单独一行 ---- */
[data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  gap: 2px var(--zc-sp-2);
  align-items: baseline;
  padding: 6px 0;
  border-bottom: 1px dashed var(--zc-hair);
}
[data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"]:last-child { border-bottom: 0; }
[data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] > .zc-field__label-text {
  color: var(--zc-ink-2);
  font-size: 11px;
}
[data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] > .zc-field__error {
  grid-column: 2;
  font-size: 11px;
  line-height: 1.5;
}

/* ---- 高级选项：收起时是一条细抬头，展开后仍在两栏之下 ---- */
[data-zc] .zc-config-layout .zc-details { padding: 10px 16px 12px; }
[data-zc] .zc-config-layout .zc-details__summary {
  color: var(--zc-ink-2);
  font-family: var(--zc-mono);
  font-size: var(--zc-mono-sm);
  letter-spacing: var(--zc-track);
  text-transform: uppercase;
}

/* ---- 窄屏回落单列，避免两栏各剩一半宽度 ---- */
@media (max-width: 1080px) {
  [data-zc] .zc-stack.zc-config-layout { grid-template-columns: minmax(0, 1fr); }
  [data-zc] .zc-config-layout .zc-input { max-width: none; }
}
`;
