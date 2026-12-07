// T27 注册：只注册一个主面板和一个侧边栏入口。
// key 沿用 PANEL_KEY（dumate-test-pipeline），保证用户已有的侧边栏入口继续有效。
// 注意：不得再注册旧版会话行尾部入口或输入区停靠入口，
// 也不得注入样式隐藏会话列表。

var zcModule = {
  inject: ["slots", "uiWorkspace"],
  apply: function apply(ctx) {
    ensureStyles();
    ctx.slots.inject("main", function () {
      return ctx.slots.register({ name: "main", key: PANEL_KEY }, function (props) {
        return h(App, { ctx: ctx, ...props });
      });
    });
    ctx.slots.inject("sidebar.panellist", function () {
      return ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_KEY,
        order: -20,
        label: "智测工坊",
      }, function (props) {
        return h("span", { "aria-hidden": true, style: { fontSize: props.size } }, "测");
      });
    });
  },
};
