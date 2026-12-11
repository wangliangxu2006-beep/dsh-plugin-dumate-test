// 最小宿主壳：把插件的 factory 接到 React，并把面板注册到页面上。
(function () {
  var rootEl = document.getElementById('root')
  var pending = window.__ZC_DEF__ || null
  if (!window.React || !window.ReactDOM) { rootEl.textContent = 'React 没有加载'; return }
  if (!pending) { rootEl.textContent = '前端脚本没有加载'; return }
  var React = window.React
  var module = pending.factory(function (name) { return name === 'react' ? React : {} })
  var renderMain = null
  var ctx = {
    slots: {
      inject: function (name, factory) { try { factory() } catch (error) { console.warn('[app] slot inject 失败：' + name, error) } },
      register: function (meta, render) {
        if (meta && meta.name === 'main') renderMain = render
        return function () {}
      },
    },
    uiWorkspace: {},
  }
  try { module.apply(ctx) } catch (error) { rootEl.textContent = '面板初始化失败：' + error.message; return }
  if (!renderMain) { rootEl.textContent = '面板没有注册到 main 槽位'; return }
  window.ReactDOM.createRoot(rootEl).render(React.createElement(renderMain, {}))
})()
