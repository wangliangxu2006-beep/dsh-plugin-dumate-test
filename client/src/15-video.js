// 录屏播放器：Playwright 录出的 webm 没有 Duration 元素，
// 浏览器只显示 0:00，进度条也拖不动。读完元数据后先 seek 到文件靠后的位置，
// 让浏览器把真实时长算出来，再把播放头放回开头；算不出来就如实说明，不编时长。
/** 播放器角标：把总长直接标在画面上，避免只看到原生控件的 0:00。 */
function videoClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes + ":" + (rest < 10 ? "0" + rest : String(rest));
}

function EvidenceVideo(props) {
  const { src, zcId, downloadName, className } = props || {};
  const ref = useRef(null);
  const [seconds, setSeconds] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return undefined;
    let stopped = false;
    const accept = total => {
      if (stopped) return false;
      if (!Number.isFinite(total) || total <= 0) return false;
      setSeconds(total);
      return true;
    };
    const onDuration = () => {
      if (!accept(el.duration)) return;
      el.removeEventListener("durationchange", onDuration);
      try { el.currentTime = 0; } catch (error) { setFailed(true); }
    };
    const start = () => {
      if (stopped) return;
      if (accept(el.duration)) return;
      el.addEventListener("durationchange", onDuration);
      try { el.currentTime = 1e7; } catch (error) { setFailed(true); }
    };
    const onFail = () => { if (!stopped) setFailed(true); };
    if (el.readyState >= 1) start();
    else el.addEventListener("loadedmetadata", start, { once: true });
    el.addEventListener("error", onFail);
    return () => {
      stopped = true;
      el.removeEventListener("loadedmetadata", start);
      el.removeEventListener("durationchange", onDuration);
      el.removeEventListener("error", onFail);
    };
  }, [src]);
  // 尺寸同时写在元素上：即使外部样式没跟上，视频也不会撑破结论栏。
  const tall = typeof className === "string" && className.indexOf("zc-vid--tall") >= 0;
  const boxStyle = { position: "relative", display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 };
  const videoStyle = {
    display: "block", width: "-webkit-fill-available", maxHeight: tall ? "320px" : "140px",
    objectFit: "contain", background: "var(--zc-log-bg)", border: "1px solid var(--zc-rule)", borderRadius: "2px",
  };
  const length = seconds !== null
    ? "录屏 · " + formatDuration(seconds * 1000)
    : (failed ? "录屏 · 浏览器读不出时长，可下载后观看" : "录屏 · 正在读取时长");
  return h("div", { className: "zc-vid" + (className ? " " + className : ""), style: boxStyle, "data-zc-id": zcId || "evidence.video" },
    h("video", {
      ref, className: "zc-vid__el", controls: true, preload: "metadata", src, style: videoStyle,
      onError: () => setFailed(true),
    }),
    seconds !== null ? h("span", { className: "zc-vid__badge", "aria-hidden": "true" }, videoClock(seconds)) : null,
    h("div", { className: "zc-vid__bar" },
      h("span", { className: "zc-vid__len" }, length),
      h("a", { className: "zc-vid__dl", href: src, download: downloadName || "evidence.webm" }, "下载录屏")));
}
