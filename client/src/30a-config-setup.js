// 开场动作编辑：一行一条，登录之后、生成步骤与执行用例之前先执行。
// 支持 goto / click / fill / select / press；不认识的行会被忽略并在下方提示数量。
const SETUP_LINE_OPS = ["goto", "click", "fill", "select", "press"];

/** 动作数组 → 文本（用于回显已有配置）。 */
function setupTextOf(actions) {
  const list = Array.isArray(actions) ? actions : [];
  return list.map(action => {
    const op = String(action.op || "");
    if (op === "goto") return "goto " + String(action.path || "");
    const base = op + " " + String(action.selector || "");
    return action.value ? base + " = " + String(action.value) : base;
  }).join("\n");
}

/** 文本 → 动作数组；最多 12 条，与服务端上限一致。 */
function setupActionsOfText(text) {
  const out = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const space = line.indexOf(" ");
    const op = (space < 0 ? line : line.slice(0, space)).toLowerCase();
    if (!SETUP_LINE_OPS.includes(op)) continue;
    const rest = space < 0 ? "" : line.slice(space + 1).trim();
    if (op === "goto") {
      if (rest) out.push({ op, path: rest });
      continue;
    }
    const eq = rest.indexOf("=");
    const selector = (eq < 0 ? rest : rest.slice(0, eq)).trim();
    if (!selector) continue;
    const action = { op, selector };
    if (eq >= 0) action.value = rest.slice(eq + 1).trim();
    out.push(action);
  }
  return out.slice(0, 12);
}

function SetupEditor(props) {
  const { value, onChange } = props || {};
  const parsed = setupActionsOfText(value);
  const written = String(value || "").split(/\r?\n/).filter(line => line.trim()).length;
  return h("div", { className: "zc-stack", "data-zc-id": "cfg.setup" },
    h("p", { className: "zc-muted" }, "一行一条：登录之后、每条用例执行前先跑这几步，把页面带到目标状态（例如先把商品加入购物车）。"),
    h("textarea", {
      className: "zc-input", rows: 4, value: value || "", "data-zc-id": "cfg.setupText",
      "aria-label": "开场动作",
      placeholder: "goto /checkout\nclick [data-test=add-to-cart]\nfill #email = customer@example.com",
      onChange: event => { if (typeof onChange === "function") onChange(event.target.value); },
    }),
    h("div", { className: "zc-row" },
      h("span", { className: "zc-muted" },
        `已识别 ${formatNumber(parsed.length)} 条 / 写了 ${formatNumber(written)} 行；支持 goto、click、fill、select、press，写法如 fill #email = 值`),
      h("span", { className: "zc-spacer" }),
      written > 0
        ? h(Button, { variant: "text", zcId: "cfg.setupClear", onClick: () => { if (typeof onChange === "function") onChange(""); } }, "清空")
        : null),
    written > 0 && parsed.length < written
      ? h("p", { className: "zc-field__hint", "data-zc-id": "cfg.setupIgnored" },
        `有 ${formatNumber(written - parsed.length)} 行没被识别，会被忽略：只认上面那 5 种开头。`)
      : null);
}
