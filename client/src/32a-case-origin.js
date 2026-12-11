// 32a · 用例「来源」列的展示：来源类别 + 生成它的具体模型（originDetail 里记录的）。
// 从 32-design-cases.js 搬出来（那边贴着 500 行上限，R7）；仍共享同一个 factory 作用域。
function caseOriginLabelOf(item) {
  return ORIGIN_LABELS[item && item.origin] || (item && item.origin) || "—";
}

/** originDetail.model：只有真的记录了才显示，界面不编模型名。 */
function caseOriginModelOf(item) {
  const detail = item && item.originDetail;
  return detail && typeof detail.model === "string" ? detail.model.trim() : "";
}

/** 悬浮说明：模型、生成模式、生成时间，有什么写什么。 */
function caseOriginTitleOf(item) {
  const detail = item && item.originDetail ? item.originDetail : {};
  const parts = [];
  if (caseOriginModelOf(item)) parts.push("模型：" + caseOriginModelOf(item));
  if (detail.mode) parts.push("模式：" + detail.mode);
  if (detail.at) parts.push("生成于：" + formatTime(detail.at));
  return parts.length > 0 ? parts.join(" · ") : "来源：" + caseOriginLabelOf(item);
}

/** 来源列：规则模板保留原说明；模型生成的补上具体模型名。 */
function caseOriginCell(item) {
  const label = caseOriginLabelOf(item);
  if (item && item.origin === "rule") {
    return h("span", { title: "规则模板，未经模型分析" },
      label,
      h("span", { className: "zc-muted" }, "，未经模型分析"));
  }
  const model = caseOriginModelOf(item);
  if (!model) return label;
  return h("span", { title: caseOriginTitleOf(item) },
    label,
    h("span", { className: "zc-muted" }, " · " + model));
}
