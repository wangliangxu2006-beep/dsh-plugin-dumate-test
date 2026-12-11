# -*- coding: utf-8 -*-
"""
Real DOM element inventory prober for the Unified Test Center (stage: 生成测试代码).

Why this exists
---------------
The LLM used to invent CSS selectors (".post-list", "#username", "button:has-text('上传图片')")
because the only context it received was a Java Controller source file, which contains no
markup at all. Those cases then failed instantly at runtime.

This prober opens each real page in Chromium (with a real login session), harvests the
elements that actually exist, and returns them as a selector whitelist. The generator then
only allows selectors from this whitelist, and validates the produced code against it.

Protocol
--------
stdin  : JSON payload { baseUrl, loginPath, loginBaseUrl, username, password, routes[] }
stdout : JSON result  { ok, loggedIn, loginDetail, routes: { route: { url, status, title, selectors[], elements{} } } }
"""
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).parent))

try:
    from recorder import _login_probe_path, _origin_of, _run_step, _try_auto_login
except Exception:  # pragma: no cover - fallback keeps the script standalone
    from urllib.parse import urlparse

    def _origin_of(url):
        raw = str(url or "").strip()
        try:
            parsed = urlparse(raw)
            if parsed.scheme and parsed.netloc:
                return "%s://%s" % (parsed.scheme, parsed.netloc)
        except Exception:
            pass
        return raw.rstrip("/")

    def _login_probe_path(base_url, login_base_url=None):
        return _origin_of(login_base_url or base_url) + "/"

    def _try_auto_login(*args, **kwargs):
        return False

    def _run_step(page, ctx, step):
        raise RuntimeError("recorder 不可用，无法执行开场动作")


COLLECT_JS = r"""
() => {
  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  // 只收录「页面上真正可见、能被交互」的元素：
  // display:none / hidden / opacity:0 / 零尺寸的节点会让 visible 断言必然超时，
  // 例如 <input type="file" style="display:none">，交给模型只会产出必失败的用例。
  const isVisible = (el) => {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    if (el.hasAttribute('hidden')) return false;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  // 导航/页头/页脚里的链接与按钮不是测试目标，排除后清单能压到几十条，
  // 既避免污染提示词，也避免推理模型被超长输入拖到超时。
  const inChrome = (el) => !!(el.closest && el.closest('nav, header, footer, .navbar, .nav, .sidebar, .footer, .header'));
  const out = { inputs: [], buttons: [], links: [], selects: [], containers: [], errors: [], classes: [] };
  const classCount = {};
  const bump = (cls) => {
    String(cls || '').split(/\s+/).filter(Boolean).forEach((c) => {
      classCount[c] = (classCount[c] || 0) + 1;
    });
  };
  document.querySelectorAll('*').forEach((el) => {
    if (!isVisible(el) || inChrome(el) || (el.closest && el.closest('svg'))) return;
    bump(el.getAttribute('class'));
  });
  document.querySelectorAll('input, textarea').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    out.inputs.push({
      tag: el.tagName.toLowerCase(),
      name: el.getAttribute('name') || '',
      id: el.id || '',
      type: el.getAttribute('type') || '',
      placeholder: el.getAttribute('placeholder') || '',
      aria: el.getAttribute('aria-label') || '',
    });
  });
  document.querySelectorAll('select').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    // 选项文字必须一起抓：模型只看到“主题”二字，就会编一个“产品咨询”这种不存在的选项，
    // 执行到浏览器才报“没有这个选项”。
    const opts = Array.from(el.options || [])
      .map((o) => clean(o.textContent || ''))
      .filter(Boolean).slice(0, 12);
    out.selects.push({ id: el.id || '', name: el.getAttribute('name') || '', options: opts });
  });
  document.querySelectorAll('button, input[type=submit], input[type=button], [role=button]').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    out.buttons.push({
      tag: el.tagName.toLowerCase(),
      text: clean(el.innerText || el.value || '').slice(0, 40),
      id: el.id || '',
      cls: clean(el.getAttribute('class')).slice(0, 80),
      type: el.getAttribute('type') || '',
      disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
    });
  });
  document.querySelectorAll('a').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    out.links.push({
      text: clean(el.innerText).slice(0, 40),
      href: el.getAttribute('href') || '',
      id: el.id || '',
      cls: clean(el.getAttribute('class')).slice(0, 80),
    });
  });
  // 错误/提示容器：空提交后才出现，是「出现提示」类断言唯一可靠的落点。
  document.querySelectorAll('[role=alert], [data-test*=error], [data-test*=invalid], [class*=error], [class*=invalid], [class*=toast], [class*=danger], [class*=message], [class*=help], .alert, .invalid-feedback').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    out.errors.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      cls: clean(el.getAttribute('class')).slice(0, 60),
      test: el.getAttribute('data-test') || '',
    });
  });
  // 可点击的容器（如拖拽上传区 #uploadArea）也要收，否则模型无从下手
  document.querySelectorAll('div[id], span[id], section[id], div[onclick], label[for]').forEach((el) => {
    if (!isVisible(el) || inChrome(el)) return;
    out.containers.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      cls: clean(el.getAttribute('class')).slice(0, 80),
      text: clean(el.innerText).slice(0, 30),
    });
  });
  out.classes = Object.keys(classCount)
    .filter((c) => c && c.length <= 60 && !/^(ng-|css-|sc-)/.test(c))
    .sort((a, b) => classCount[b] - classCount[a])
    .slice(0, 40)
    .map((c) => ({ name: c, count: classCount[c] }));
  return out;
}
"""

# 纯布局/工具类（Bootstrap/Tailwind 风格）：对写选择器没有帮助，只会撑大提示词
LAYOUT_CLASS_RE = re.compile(
    r"^(?:navbar|nav|brand|container|row|col|flex|justify|align|gap|order|float|clear|"
    r"d-|m[btsepx]?-|p[btsepx]?-|w-|h-|text-|bg-|border|rounded|shadow|fs-|fw-|font-|"
    r"leading|tracking|opacity|duration|transition|overflow|position|top-|left-|right-|"
    r"bottom-|inset|z-|pe-|ps-|user-|visible|invisible|collapse|show)$",
    re.IGNORECASE,
)


def _selector_candidates(elements):
    """Turn harvested elements into a selector whitelist the model is allowed to use."""
    seen = set()
    out = []
    types = {}
    labels = {}
    options_map = {}

    def add(sel, kind="", label="", opts=None):
        s = str(sel or "").strip()
        if not s or s in seen:
            return
        seen.add(s)
        out.append(s)
        if kind:
            types[s] = kind
        if label:
            labels[s] = label
        if opts:
            options_map[s] = opts

    def add_class(cls):
        """只收语义类名；布局/工具类对写选择器没有帮助，只会撑大提示词。"""
        for c in str(cls or "").split()[:2]:
            c = c.strip()
            if not c or LAYOUT_CLASS_RE.match(c):
                continue
            add("." + c, "class")

    for el in elements.get("inputs", []):
        tag = el.get("tag") or "input"
        input_type = (el.get("type") or "").lower()
        # 类型必须跟着选择器一起交给模型：否则 #subject 这类只靠语义猜，会被当成输入框生成 fill，
        # Playwright 到运行时才报 "Element is not an <input>"。
        kind = "textarea" if tag == "textarea" else ("input:" + input_type if input_type else "input")
        # 占位符/aria 就是人在页面上看到的“姓名/邮箱/密码”，必须一起交给模型，
        # 否则 #first_name 在提示词里只是三个字母，模型会说“白名单里没有姓名输入框”。
        label = (el.get("placeholder") or el.get("aria") or "").strip()
        if el.get("id"):
            add("#" + el["id"], kind, label)
        if el.get("name"):
            add("[name='%s']" % el["name"], kind, label)
        if el.get("placeholder"):
            add("[placeholder='%s']" % el["placeholder"], kind, label)
        if el.get("aria"):
            add("[aria-label='%s']" % el["aria"], kind, label)
    for el in elements.get("selects", []):
        opts = [str(item).strip()[:40] for item in (el.get("options") or []) if str(item).strip()][:12]
        if el.get("id"):
            add("#" + el["id"], "select", "", opts)
        if el.get("name"):
            add("[name='%s']" % el["name"], "select", "", opts)
    for el in elements.get("buttons", []):
        if el.get("id"):
            add("#" + el["id"], "button")
        tag = el.get("tag") or "button"
        text = el.get("text") or ""
        if tag == "input" and (el.get("type") or "").lower() == "submit":
            add("input[type='submit']", "input:submit", text)
            if text:
                add("input[value='%s']" % text, "input:submit", text)
        elif text:
            add("%s:has-text('%s')" % (tag, text), "button", text)
        add_class(el.get("cls"))
    for el in elements.get("containers", []):
        if el.get("id"):
            add("#" + el["id"], "container")
        add_class(el.get("cls"))
    # 错误提示容器：给 expect_visible 一个可靠落点
    for el in elements.get("errors", []):
        if el.get("test"):
            add("[data-test*='%s']" % el["test"], "error")
        if el.get("id"):
            add("#" + el["id"], "error")
        add_class(el.get("cls"))
    link_text_count = 0
    for el in elements.get("links", []):
        if el.get("id"):
            add("#" + el["id"], "link")
        text = el.get("text") or ""
        # 列表页的帖子标题可能有几十条，只留前面几个代表，避免提示词被内容数据撑爆
        if text and link_text_count < 12:
            add("a:has-text('%s')" % text, "link", text)
            link_text_count += 1
        add_class(el.get("cls"))
    add("body", "body")
    for c in elements.get("classes", []):
        if c.get("count", 0) >= 1:
            add_class(c.get("name"))
    kept = out[:75]
    return (kept,
            {sel: types[sel] for sel in kept if sel in types},
            {sel: labels[sel] for sel in kept if sel in labels},
            {sel: options_map[sel] for sel in kept if sel in options_map})


def _merge_elements(base, extra):
    merged = {}
    for key in ("inputs", "selects", "buttons", "links", "containers", "errors", "classes"):
        merged[key] = list(base.get(key) or []) + list(extra.get(key) or [])
    return merged


FORM_HINTS = ("register", "signup", "sign-up", "forgot", "reset", "checkout", "contact",
              "address", "profile", "create", "new", "register-form")


def _same_origin_path(href, base):
    """把链接归一成站内绝对路径；跨域、锚点、外链一律丢弃。"""
    raw = str(href or "").strip()
    if not raw or raw.startswith("#"):
        return ""
    if raw.startswith("http://") or raw.startswith("https://"):
        raw = urlparse(raw).path or ""
    elif not raw.startswith("/"):
        raw = base.rstrip("/") + "/" + raw.lstrip("./")
    return raw.split("?", 1)[0].split("#", 1)[0].rstrip("/")


def _child_probe_paths(path, elements, probed=()):
    """找出这个页面下值得单独探一次的表单类子路由。

    真实教训：/auth 只有登录表单，注册表单在 /auth/register；旧逻辑要求
    “父页面完全没有输入框”才探子页，于是注册用例永远拿不到注册控件。
    """
    base = path.rstrip("/") or "/"
    prefix = base + "/"
    skip = {base}
    skip.update(str(item).rstrip("/") for item in (probed or []))
    ranked = []
    for el in (elements.get("links") or []):
        sub = _same_origin_path(el.get("href"), base)
        if not sub or sub in skip:
            continue
        if not sub.startswith(prefix):
            continue
        text = str(el.get("text") or "").lower()
        lowered = sub.lower()
        score = 0
        if any(hint in text or hint in lowered for hint in FORM_HINTS):
            score += 2
        if "logout" in lowered or "delete" in lowered:
            score -= 5
        if "login" in lowered:
            score -= 1
        skip.add(sub)
        ranked.append((score, sub))
    ranked.sort(key=lambda item: (-item[0], item[1]))
    out = [sub for score, sub in ranked if score > 0][:3]
    if base == "/auth" and "/auth/login" not in skip and len(out) < 3:
        out.append("/auth/login")
    return out


def _collect_page_elements(page, timeout_ms=3000):
    try:
        page.wait_for_load_state("networkidle", timeout=timeout_ms)
    except Exception:
        pass
    page.wait_for_timeout(350)
    # SPA 的表单是分片渲染的：只等 networkidle 仍可能抓到“半张表单”（例如有下拉框、没有姓名/邮箱），
    # 后续校验就会把真实存在的选择器判成不存在。等控件数量连续两次不变再抓。
    try:
        last = -1
        for _ in range(8):
            count = page.evaluate("() => document.querySelectorAll('input,select,textarea,button').length")
            if count == last:
                break
            last = count
            page.wait_for_timeout(250)
    except Exception:
        pass
    try:
        return page.evaluate(COLLECT_JS) or {}, ""
    except Exception as exc:
        return {}, "collect_failed: %s" % str(exc)[:120]


SUBMIT_HINTS = (
    "登录", "提交", "保存", "继续", "注册", "搜索",
    "login", "sign in", "signin", "submit", "save", "continue", "register", "search",
)


def _trigger_validation(page):
    """空提交一次表单，让前端必填/格式校验的提示容器进入 DOM。

    不填任何内容就点提交，通常只触发校验、不会真的写入数据；点完由调用方重新抓元素。
    """
    try:
        buttons = page.locator("button, input[type=submit]")
        total = min(buttons.count(), 10)
    except Exception:
        return False
    for index in range(total):
        try:
            element = buttons.nth(index)
            text = (element.inner_text(timeout=800) or "").strip().lower()
        except Exception:
            continue
        if not text or not any(hint in text for hint in SUBMIT_HINTS):
            continue
        try:
            element.click(timeout=2500)
            page.wait_for_timeout(900)
            return True
        except Exception:
            return False
    return False


def _probe_routes(page, origin, routes, per_route_timeout=12000):
    result = {}
    for route in routes:
        path = route if str(route).startswith("/") else "/" + str(route)
        url = origin + path
        entry = {"url": url, "status": 0, "title": "", "selectors": [], "elements": {}, "selectorTypes": {}, "selectorLabels": {}, "selectorOptions": {}, "error": ""}
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=per_route_timeout)
            entry["status"] = int(resp.status) if resp else 0
            try:
                entry["title"] = page.title()
            except Exception:
                entry["title"] = ""
            elements, collect_err = _collect_page_elements(page)
            # 子路由发现靠页面链接；SPA 首屏常常“输入框有了、链接还没渲染”，
            # 所以只要没抓到链接就再等一轮并合并，避免就此判定“没有表单子页”。
            if not elements.get("links"):
                page.wait_for_timeout(800)
                retry_el, retry_err = _collect_page_elements(page, timeout_ms=2500)
                if retry_el.get("links"):
                    elements = _merge_elements(elements, retry_el)
                collect_err = collect_err or retry_err
            if collect_err:
                entry["error"] = collect_err
            if entry["status"] < 400:
                # 表单子路由最多下钻两层、总共不超过 3 个：
                # 实测 /auth 是空壳页（只有 Sign in 链接），登录在 /auth/login，
                # 而“注册”入口又在登录页上，只下钻一层永远拿不到注册表单。
                sub_routes = []
                tried = set()
                for _depth in range(2):
                    children = [item for item in _child_probe_paths(path, elements, routes) if item not in tried]
                    if not children:
                        break
                    progressed = False
                    for sub_path in children:
                        if len(sub_routes) >= 3:
                            break
                        tried.add(sub_path)
                        try:
                            sub_resp = page.goto(origin + sub_path, wait_until="domcontentloaded", timeout=per_route_timeout)
                            if sub_resp is None or int(sub_resp.status or 0) >= 400:
                                continue
                            sub_el, _ = _collect_page_elements(page, timeout_ms=2500)
                            # 子页同样可能“先有表单、后有链接”，再补一抓，便于继续下钻。
                            if sub_el.get("links"):
                                page.wait_for_timeout(400)
                                more, _ = _collect_page_elements(page, timeout_ms=2500)
                                sub_el = _merge_elements(sub_el, more)
                            if sub_el.get("inputs") or sub_el.get("selects") or sub_el.get("buttons"):
                                elements = _merge_elements(elements, sub_el)
                                sub_routes.append(sub_path)
                                progressed = True
                        except Exception:
                            pass
                    if not progressed or len(sub_routes) >= 3:
                        break
                if sub_routes:
                    entry["subRoutes"] = sub_routes
            # 只有还停在父页面时才空提交一次：探完子页后当前页面是子页，
            # 在那里空提交等于真的去注册/登录，不能干。
            parent_url = (origin + path).rstrip("/")
            current_url = str(page.url or "").split("?")[0].split("#")[0].rstrip("/")
            if current_url == parent_url and elements.get("inputs") and not elements.get("errors"):
                if _trigger_validation(page):
                    more, _ = _collect_page_elements(page, timeout_ms=2500)
                    elements = _merge_elements(elements, more)
            entry["elements"] = elements
            entry["selectors"], entry["selectorTypes"], entry["selectorLabels"], entry["selectorOptions"] = _selector_candidates(elements)
            disabled = []
            for b in (elements.get("buttons") or []):
                if not b.get("disabled"):
                    continue
                if b.get("id"):
                    disabled.append("#" + str(b["id"]))
                elif b.get("text"):
                    disabled.append("%s:has-text('%s')" % (b.get("tag") or "button", b["text"]))
            entry["disabledSelectors"] = disabled
            entry["buttons"] = elements.get("buttons") or []
        except Exception as exc:
            entry["error"] = "goto_failed: %s" % str(exc)[:160]
        result[path] = entry
    return result


def main():
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except Exception as exc:
        print(json.dumps({"ok": False, "error": "bad_payload: %s" % str(exc)[:120]}, ensure_ascii=False))
        return

    base_url = str(payload.get("baseUrl") or "http://127.0.0.1:8080")
    login_path = str(payload.get("loginPath") or "/login")
    login_base_url = str(payload.get("loginBaseUrl") or "").strip() or None
    username = str(payload.get("username") or "")
    password = str(payload.get("password") or "")
    routes = [str(r) for r in (payload.get("routes") or []) if str(r).strip()]

    if not routes:
        print(json.dumps({"ok": True, "loggedIn": False, "routes": {}}, ensure_ascii=False))
        return

    from playwright.sync_api import sync_playwright

    origin = _origin_of(base_url or login_base_url)
    out = {"ok": True, "loggedIn": False, "loginDetail": "", "routes": {}}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            try:
                if username and password:
                    probe = _login_probe_path(base_url, login_base_url)
                    logged = _try_auto_login(page, base_url, username, password, login_path, probe, login_base_url)
                    out["loggedIn"] = bool(logged)
                    out["loginDetail"] = "已登录" if logged else "自动登录未成功（未提供账号或登录失败）"
                else:
                    out["loginDetail"] = "未提供账号密码，未登录"
                # 开场动作：先登录、再按配置把页面带到目标状态，然后才抓元素。
                setup_actions = payload.get("setup") or []
                if isinstance(setup_actions, list) and setup_actions:
                    step_ctx = {
                        "password": password, "elementMs": 4000, "actionMs": 8000,
                        "base_url": base_url, "negative": False, "navigationMs": 15000,
                    }
                    for setup_index, setup_action in enumerate(setup_actions, start=1):
                        if not isinstance(setup_action, dict):
                            continue
                        try:
                            _run_step(page, step_ctx, setup_action)
                        except Exception as exc:
                            out["loginDetail"] = "%s；开场动作 %d 失败：%s" % (
                                out.get("loginDetail") or "", setup_index, str(exc)[:120])
                out["routes"] = _probe_routes(page, origin, routes)
            finally:
                try:
                    browser.close()
                except Exception:
                    pass
    except Exception as exc:
        out["ok"] = False
        out["error"] = "probe_failed: %s" % str(exc)[:200]
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
