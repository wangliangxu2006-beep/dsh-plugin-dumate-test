// 弹层组件：对话框、确认框、抽屉与菜单。
// 焦点规则：打开时移入，Tab 在弹层内循环，Esc 关闭，关闭后回到打开前的元素。
var ZC_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), '
  + 'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function zcFocusable(panel) {
  if (!panel || typeof panel.querySelectorAll !== "function") return [];
  return Array.prototype.slice.call(panel.querySelectorAll(ZC_FOCUSABLE))
    .filter(element => !element.hasAttribute("hidden") && element.getAttribute("aria-hidden") !== "true");
}

function zcFocusElement(element) {
  if (!element || typeof element.focus !== "function") return;
  try {
    element.focus({ preventScroll: true });
  } catch (error) {
    element.focus();
  }
}

/**
 * 弹层焦点管理：
 * 记录打开前的焦点；打开后聚焦第一个可聚焦元素；Tab / Shift+Tab 循环；
 * Esc 调用 onClose；关闭时把焦点还给原来的元素。
 */
function useOverlayFocus(open, panelRef, onClose) {
  const previousRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;
    previousRef.current = document.activeElement;
    const panel = panelRef.current;
    const timer = setTimeout(() => {
      const items = zcFocusable(panel);
      zcFocusElement(items.length > 0 ? items[0] : panel);
    }, 0);

    const onKeyDown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (typeof onCloseRef.current === "function") onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = zcFocusable(panel);
      if (items.length === 0) {
        event.preventDefault();
        zcFocusElement(panel);
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        zcFocusElement(last);
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        zcFocusElement(first);
      } else if (!panel || !panel.contains(document.activeElement)) {
        event.preventDefault();
        zcFocusElement(first);
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown, true);
      const previous = previousRef.current;
      if (previous && previous.isConnected !== false) zcFocusElement(previous);
      previousRef.current = null;
    };
  }, [open, panelRef]);
}

var zcDialogSeq = 0;

function Dialog(props) {
  const {
    open = false,
    title,
    onClose,
    children,
    footer,
    width,
    closeOnBackdrop = true,
    zcId,
    className = "",
    placement = "dialog",
  } = props || {};
  const panelRef = useRef(null);
  const [titleId] = useState(() => {
    zcDialogSeq += 1;
    return `zc-dialog-title-${zcDialogSeq}`;
  });
  useOverlayFocus(open, panelRef, onClose);
  if (!open) return null;

  const widthValue = width === undefined || width === null || width === ""
    ? undefined
    : (typeof width === "number" ? `${width}px` : String(width));
  const classes = ["zc-overlay__panel", "zc-dialog"];
  if (placement === "drawer") classes.push("zc-drawer");
  if (className) classes.push(className);

  return h(
    "div",
    {
      className: "zc-overlay",
      onMouseDown: event => {
        if (!closeOnBackdrop) return;
        if (event.target !== event.currentTarget) return;
        if (typeof onClose === "function") onClose();
      },
    },
    h(
      "div",
      {
        ref: panelRef,
        className: classes.join(" "),
        style: widthValue ? { width: widthValue } : undefined,
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": titleId,
        tabIndex: -1,
        "data-zc-id": zcId,
      },
      h(
        "div",
        { className: "zc-dialog__head" },
        h("h2", { className: "zc-dialog__title", id: titleId }, title || "对话框"),
        h(
          IconButton,
          {
            ariaLabel: "关闭对话框",
            zcId: zcId ? `${zcId}.close` : "dialog.close",
            onClick: onClose,
          },
          "×",
        ),
      ),
      h("div", { className: "zc-dialog__body" }, children),
      footer ? h("div", { className: "zc-dialog__foot" }, footer) : null,
    ),
  );
}

function ConfirmDialog(props) {
  const {
    open = false,
    title = "请确认",
    description,
    children,
    confirmText = "确认",
    cancelText = "取消",
    onConfirm,
    onCancel,
    danger = false,
    busy = false,
    zcId,
  } = props || {};
  const close = () => {
    if (busy) return;
    if (typeof onCancel === "function") onCancel();
  };
  const confirm = () => {
    if (busy) return;
    if (typeof onConfirm === "function") onConfirm();
  };
  const footer = h(
    Fragment,
    null,
    h(
      Button,
      {
        zcId: zcId ? `${zcId}.cancel` : "confirm.cancel",
        onClick: close,
        disabled: busy,
        disabledReason: "正在处理，请稍候。",
      },
      cancelText,
    ),
    h(
      Button,
      {
        zcId: zcId ? `${zcId}.confirm` : "confirm.ok",
        variant: danger ? "danger" : "primary",
        onClick: confirm,
        disabled: busy,
        disabledReason: "正在处理，请稍候。",
      },
      confirmText,
    ),
  );
  return h(
    Dialog,
    { open, title, onClose: close, footer, zcId, width: 480 },
    description ? h("p", { className: "zc-muted" }, description) : null,
    children,
  );
}

/** 抽屉复用 Dialog 的焦点与 Esc 逻辑，只改变面板位置和宽度。 */
function Drawer(props) {
  const {
    open = false,
    title,
    onClose,
    children,
    width = 420,
    footer,
    zcId,
    closeOnBackdrop = true,
  } = props || {};
  return h(Dialog, {
    open,
    title,
    onClose,
    children,
    footer,
    width,
    zcId,
    placement: "drawer",
    closeOnBackdrop,
  });
}

function Menu(props) {
  const { open = false, items = [], onClose, zcId, label = "操作菜单", style } = props || {};
  const panelRef = useRef(null);
  const itemRefs = useRef([]);
  const itemsRef = useRef(items);
  const activeRef = useRef(-1);
  const onCloseRef = useRef(onClose);
  itemsRef.current = items;
  onCloseRef.current = onClose;
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;
    const previous = document.activeElement;
    const firstIndex = (itemsRef.current || []).findIndex(item => !item.disabled);
    activeRef.current = firstIndex;
    setActiveIndex(firstIndex);
    const timer = setTimeout(() => {
      const target = itemRefs.current[firstIndex] || panelRef.current;
      zcFocusElement(target);
    }, 0);

    const move = step => {
      const list = itemsRef.current || [];
      if (list.length === 0) return;
      let next = activeRef.current;
      for (let count = 0; count < list.length; count += 1) {
        next = (next + step + list.length) % list.length;
        if (!list[next].disabled) break;
      }
      activeRef.current = next;
      setActiveIndex(next);
      zcFocusElement(itemRefs.current[next]);
    };

    const onKeyDown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (typeof onCloseRef.current === "function") onCloseRef.current();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        move(1);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        move(-1);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const item = (itemsRef.current || [])[activeRef.current];
        if (!item || item.disabled) return;
        event.preventDefault();
        if (typeof item.onSelect === "function") item.onSelect(item);
        if (typeof onCloseRef.current === "function") onCloseRef.current();
      }
    };

    const onDocumentMouseDown = event => {
      if (panelRef.current && !panelRef.current.contains(event.target)) {
        if (typeof onCloseRef.current === "function") onCloseRef.current();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onDocumentMouseDown, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onDocumentMouseDown, true);
      if (previous && previous.isConnected !== false) zcFocusElement(previous);
    };
  }, [open]);

  if (!open) return null;
  return h(
    "div",
    {
      ref: panelRef,
      className: "zc-menu",
      role: "menu",
      "aria-label": label,
      "data-zc-id": zcId,
      style,
      tabIndex: -1,
    },
    items.map((item, index) => h(
      "button",
      {
        key: item.id === undefined ? `menu-item-${index}` : String(item.id),
        ref: element => {
          itemRefs.current[index] = element;
        },
        type: "button",
        role: "menuitem",
        tabIndex: -1,
        className: `zc-menu__item${index === activeIndex ? " zc-is-active" : ""}`
          + `${item.danger ? " zc-menu__item--danger" : ""}`,
        disabled: Boolean(item.disabled),
        title: item.disabled ? (item.disabledReason || "当前不可用。") : item.title,
        "data-zc-id": item.zcId || (zcId ? `${zcId}.item.${index}` : `menu.item.${index}`),
        onClick: () => {
          if (item.disabled) return;
          if (typeof item.onSelect === "function") item.onSelect(item);
          if (typeof onClose === "function") onClose();
        },
      },
      item.label,
    )),
  );
}
