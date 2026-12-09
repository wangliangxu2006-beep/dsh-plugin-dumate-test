// 31a · 把「需求与验收标准」区挂到「用例」页顶部：只包一层，不改 31 本体。
// 需求不是第 6 个步骤，也不做模式开关——它在用例页内，随项目切换自动重置。
var zcDesignPageBase = typeof STEP_PAGES.design === "function" ? STEP_PAGES.design : null;

STEP_PAGES.design = function DesignPageWithRequirements(props) {
  const project = props && props.project ? props.project : null;
  return h(Fragment, null,
    h(RequirementsPanel, { project }),
    zcDesignPageBase ? h(zcDesignPageBase, props) : null);
};
