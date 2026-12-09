// 14 · 只读洞察组件：统计卡、登录态徽章、用例依据、跳过原因。
// 全部为纯展示，不发起请求、不改动数据；后端字段缺失时给出“未知 / 未标注”，绝不猜。
function insightTextOf(value) { return typeof value === "string" ? value : ""; }

/** 统计卡：大号数字 + 小标签 + 一句说明；tone 只决定左侧色条。 */
function StatCard(props) {
  const { label, value, detail, tone = "", zcId } = props || {};
  const cls = ["zc-stat"];
  if (tone) cls.push("zc-stat--" + tone);
  return h("div", { className: cls.join(" "), "data-zc-id": zcId },
    h("div", { className: "zc-stat__k" }, label),
    h("div", { className: "zc-stat__v" }, value),
    detail ? h("div", { className: "zc-stat__d" }, detail) : null);
}

function StatStrip(props) {
  const { items, zcId } = props || {};
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (list.length === 0) return null;
  return h("div", { className: "zc-statstrip", "data-zc-id": zcId },
    list.map(item => h(StatCard, { key: item.key, ...item })));
}

/** 评审汇总 → 统计卡。跳过项附带拆分说明，避免“63 条跳过”无法解释。 */
function reviewStatItems(summary, run, zcIdPrefix) {
  if (!summary) return [];
  const prefix = zcIdPrefix || "stats";
  const skip = skipReasonSummary(run);
  const skipDetail = skip.total > 0
    ? `未选中 ${formatNumber(skip.unselected)} · 无步骤 ${formatNumber(skip.noSteps)} · 已排除 ${formatNumber(skip.excluded)} · 未细分 ${formatNumber(skip.legacy + skip.unknown)}`
    : "没有跳过的用例";
  return [
    { key: "passed", label: "通过", value: formatNumber(summary.passed), tone: "ok", zcId: prefix + ".passed" },
    { key: "conditional", label: "有条件通过", value: formatNumber(summary.conditional), tone: "warn", zcId: prefix + ".conditional" },
    { key: "failed", label: "失败", value: formatNumber(summary.failed), tone: "err", zcId: prefix + ".failed" },
    { key: "notRun", label: "未执行", value: formatNumber(summary.not_run), tone: "", detail: "结果不能作为依据", zcId: prefix + ".notRun" },
    { key: "skipped", label: "跳过", value: formatNumber(summary.skipped), tone: "", detail: skipDetail, zcId: prefix + ".skipped" },
    {
      key: "rate", label: "通过率", tone: "accent", zcId: prefix + ".rate",
      value: typeof formatPassRate === "function" ? formatPassRate(summary.passRate) : "—",
      detail: `${formatNumber(summary.passed)}/${formatNumber(summary.executed)} 已执行`,
    },
  ];
}

/**
 * 本次登录状态：优先读 run.auth，其次 run.login；都没有就返回 unknown。
 * 后端 run.json 目前没有该字段，所以这里是消费位——缺字段时界面显示“未知”，不报错。
 */
function authStateOf(run) {
  if (!run || typeof run !== "object") {
    return { key: "unknown", label: "未知", detail: "本次没有运行记录，无法判断登录状态。" };
  }
  const raw = run.auth && typeof run.auth === "object" ? run.auth : (run.login && typeof run.login === "object" ? run.login : null);
  if (!raw) {
    return { key: "unknown", label: "未知", detail: "运行记录里还没有登录状态字段（等后端补充 run.auth 后自动显示）。" };
  }
  const state = insightTextOf(raw.state).toLowerCase();
  const ok = raw.ok === true || state === "ok" || state === "success";
  const failed = raw.ok === false || state === "failed" || state === "error";
  const unused = raw.used === false || state === "unused" || state === "skipped";
  const path = insightTextOf(raw.path) || insightTextOf(raw.loginPath);
  const tail = path ? `登录地址 ${path}` : "";
  if (ok) return { key: "ok", label: "已登录", detail: tail || "本次会话已建立登录态。" };
  if (failed) return { key: "fail", label: "失败", detail: insightTextOf(raw.detail) || tail || "执行器没有记录失败原因。" };
  if (unused) return { key: "mute", label: "未使用", detail: tail || "本次运行没有用到登录会话。" };
  return { key: "unknown", label: "未知", detail: insightTextOf(raw.detail) || "字段存在但取值无法识别。" };
}

function AuthBadge(props) {
  const { run, zcId } = props || {};
  const state = authStateOf(run);
  const hintKey = { ok: "ok", fail: "err" }[state.key] || "mute";
  return h("span", {
    className: "zc-authslot",
    "data-zc-id": zcId || "review.auth",
    title: state.detail,
  },
  h("span", { className: "zc-mark zc-mark--" + hintKey }, "登录态 · ", state.label));
}

/** 用例依据：ac / dom / heuristic / none；字段缺失一律 none，不假装合规。 */
function basisOf(caseItem) {
  const raw = insightTextOf(caseItem && caseItem.basis).toLowerCase();
  const acId = insightTextOf(caseItem && caseItem.sourceAc);
  if (raw === "ac" || acId) return { key: "ac", label: acId ? acId : "AC 依据", title: "预期来自验收标准（AC）" };
  if (raw === "dom" || raw === "scan") return { key: "dom", label: "页面扫描", title: "预期来自页面元素，不是需求文档" };
  if (raw === "heuristic" || raw === "manual") return { key: "heuristic", label: "人工/经验", title: "人工补充或经验推断" };
  return { key: "none", label: "未标注", title: "用例没有记录依据（后端还未写入 basis 字段）" };
}

function BasisBadge(props) {
  const { caseItem, zcId, withSource } = props || {};
  const basis = basisOf(caseItem && caseItem.caseItem ? caseItem.caseItem : caseItem);
  const item = caseItem && caseItem.caseItem ? caseItem.caseItem : caseItem;
  const acId = insightTextOf(item && item.sourceAc);
  return h("span", { className: "zc-mark zc-mark--" + basis.key, title: basis.title, "data-zc-id": zcId || "case.basis" },
    basis.label,
    withSource && basis.key === "ac" && acId ? h("span", { className: "zc-mark__hint" }, "· 已引用") : null);
}

/**
 * 证据带：把这条用例每一步的真实结果压成一列竖条（通过/放宽/失败/未执行）。
 * 这是本界面唯一的数据可视化，信息来自 run.json 的 steps，不是装饰。
 */
function StepStrip(props) {
  const { result, zcId, limit = 16 } = props || {};
  const steps = result && Array.isArray(result.steps) ? result.steps : [];
  if (steps.length === 0) return h("span", { className: "zc-muted" }, "—");
  const shown = steps.slice(0, limit);
  const title = steps.map((step, index) => {
    const status = insightTextOf(step && step.status) || "not_run";
    return (index + 1) + ". " + (insightTextOf(step && step.label) || insightTextOf(step && step.op) || "—") + " · " + status;
  }).join("\n");
  return h("span", { className: "zc-strip", title, "data-zc-id": zcId || "review.steps.strip" },
    shown.map((step, index) => h("i", {
      key: "bar-" + index,
      className: "zc-strip__bar zc-strip__bar--" + (insightTextOf(step && step.status) || "not_run"),
    })),
    steps.length > shown.length ? h("span", { className: "zc-strip__more" }, "+" + (steps.length - shown.length)) : null);
}

/**
 * 任务失败原因：优先 error，其次最后一行日志。
 * 有些失败（例如模型不可用）只写 logTail、error 为空，界面不能因此静默。
 */
function taskFailureReason(task) {
  if (!task || typeof task !== "object") return "";
  const status = insightTextOf(task.status);
  if (status !== "partial" && status !== "failed" && status !== "cancelled" && status !== "interrupted") return "";
  const err = task.error;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err && typeof err === "object") {
    const message = insightTextOf(err.message) || insightTextOf(err.hint);
    if (message.trim()) return message.trim();
  }
  const tail = Array.isArray(task.logTail) ? task.logTail : [];
  for (let index = tail.length - 1; index >= 0; index -= 1) {
    const line = insightTextOf(tail[index]).replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/, "").trim();
    if (line) return line;
  }
  return "任务没有返回失败原因，请看任务日志。";
}

/** 用例级元信息行：登录态 + 依据 + 依据缺失提示，供详情抽屉与用例编辑器复用。 */
function CaseMetaRow(props) {
  const { run, caseItem, zcId } = props || {};
  const basis = basisOf(caseItem);
  return h("div", { className: "zc-row zc-casemeta", "data-zc-id": zcId || "case.meta" },
    h(AuthBadge, { run, zcId: "case.meta.auth" }),
    h(BasisBadge, { caseItem }),
    basis.key === "none"
      ? h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } }, "依据字段未写入，不做推断")
      : null);
}

/**
 * 跳过原因三板：未选中本次运行 / 无有效步骤 / 用例已排除。
 * 后端目前把三者都写成“未纳入评审”，这里按 reason 文本分类；
 * 分不开的标“原因未记录”，宁可显示未知，也不编造。
 */
function skipReasonOf(result) {
  if (!result || insightTextOf(result.status) !== "skipped") return null;
  const reason = insightTextOf(result.reason);
  if (/未选中|未选择|本次运行|not.?selected/i.test(reason)) return { key: "unselected", label: "未选中本次运行" };
  if (/步骤|step/i.test(reason)) return { key: "noSteps", label: "无有效步骤" };
  if (/排除|excluded|不参与/i.test(reason)) return { key: "excluded", label: "用例已排除" };
  // 后端旧版本统一写“未纳入评审”，分不出是没选中还是没步骤；如实标成未细分，不替它猜。
  if (/未纳入评审/.test(reason)) return { key: "legacy", label: "未细分（旧文案）", raw: reason };
  return { key: "unknown", label: "原因未记录", raw: reason };
}

function skipReasonSummary(run) {
  const results = run && run.results && typeof run.results === "object" ? run.results : {};
  const summary = { total: 0, unselected: 0, noSteps: 0, excluded: 0, legacy: 0, unknown: 0 };
  Object.keys(results).forEach(id => {
    const info = skipReasonOf(results[id]);
    if (!info) return;
    summary.total += 1;
    summary[info.key] += 1;
  });
  return summary;
}

function SkipReasonMark(props) {
  const { result, zcId } = props || {};
  const info = skipReasonOf(result);
  if (!info) return null;
  const tone = info.key === "unknown" || info.key === "legacy" ? "none" : "mute";
  return h("span", {
    className: "zc-mark zc-mark--" + tone, title: info.raw || info.label, "data-zc-id": zcId || "review.skipReason",
  }, info.label);
}
