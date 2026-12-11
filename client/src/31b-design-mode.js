// 31b · 出题模式对页面页签的影响：PRD 模式没有源码，页面靠走查（打开站点顺着链接点）建立。
// 模式存在 basis.json，按项目读取；读不到时按源码模式显示，不猜。
function useDesignMode(projectId) {
  const [mode, setMode] = useState(null);
  useEffect(() => {
    let alive = true;
    setMode(null);
    if (!projectId || typeof api !== "function") return () => { alive = false; };
    api("basis.get", { projectId })
      .then(data => { if (alive) setMode(data && data.mode === "prd" ? "prd" : "code"); })
      .catch(error => { console.warn("[zhice] 读取出题模式失败，按源码模式显示：", error); });
    return () => { alive = false; };
  }, [projectId]);
  return mode;
}

/**
 * 页面扫描按钮与空态文案。
 * 源码模式说实话是扫源码；PRD 模式没有源码，走查线上页面，按钮就叫“走查建页”。
 */
function designScanTextOf(mode, hasScanned) {
  if (mode === "prd") {
    return {
      label: hasScanned ? "重新走查" : "走查建页",
      runningLabel: "走查中…",
      notFoundTitle: "没有走查到页面",
      notFoundHint: "前端地址能打开但没找到可走的页面；可以点「+ 手动添加」填写页面名称和路由。",
      emptyTitle: "还没有走查页面",
      emptyHint: "走查会打开项目配置里的前端地址，顺着链接和菜单收集页面；也可以点「+ 手动添加」。",
    };
  }
  return {
    label: hasScanned ? "重新扫描" : "扫描源码中的页面",
    runningLabel: "扫描中…",
    notFoundTitle: "没有识别到页面",
    notFoundHint: "可能是项目结构不常见，可以点「+ 手动添加」填写页面名称和路由。",
    emptyTitle: "还没有扫描页面",
    emptyHint: "扫描源码里的页面，或者点「+ 手动添加」填写页面名称和路由。",
  };
}
