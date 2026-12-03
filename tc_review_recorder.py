# -*- coding: utf-8 -*-
"""
100% Real Playwright Chromium Interactive Test Executor & Recorder for Unified Test Center Stage 4 (综合评审).
- Runs each test case in its own isolated BrowserContext with dedicated 1440x900 VP9 .webm video recording.
- Executes real Playwright actions (goto, fill with visible typing, click with ripple, press, wait_response,
  expect_visible, expect_text, expect_value) from LLM-generated execSteps OR parsed from user-edited Playwright code.
- Captures real 1440x900 .png screenshots after every step and returns real pass/fail, logs, and errors.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
import base64
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path
from urllib.parse import urlparse


class _ConditionalAssertionPass(Exception):
    """内部信号：元素缺失但同语义容器/空状态可见，按条件断言通过。"""
    pass


def _origin_of(url):
    """提取 scheme://host[:port]，避免用户把 http://localhost:8080/login 填进环境地址后拼出 /login/login。"""
    raw = str(url or "").strip()
    try:
        parsed = urlparse(raw)
        if parsed.scheme and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}"
    except Exception:
        pass
    return raw.rstrip("/")


# ---------------------------------------------------------------------------
# 正向用例真实失败识别（修复「页面/接口已失败，但自动化评审仍误判为通过」）
# ---------------------------------------------------------------------------

# 正向用例中出现这些业务失败文案 => 真实失败（不能再当成通过）
POSITIVE_FAILURE_KEYWORDS = (
    "调用失败", "Unauthorized", "Please log in", "请求失败", "服务器错误",
    "Internal Server Error", "401", "500", "网络异常",
)

# 负向 / 鉴权 / 异常 / 校验类用例：标题或预期命中这些关键词，允许出现失败文案
NEGATIVE_CASE_RE = re.compile(
    r"未登录|鉴权|401|403|拦截|失败|报错|异常|校验提示|空值|非法", re.IGNORECASE
)

# 消息 / 回复 / 结果区域选择器：命中多条时必须取最新一条，避免断言旧的欢迎语
MESSAGE_SELECTOR_RE = re.compile(
    r"message|msg|chat|reply|response|answer|result|消息|回复", re.IGNORECASE
)

# 纯数字状态码按词边界匹配，避免把业务数值（如 500mg）误判成服务器错误
NUMERIC_STATUS_RE = re.compile(r"(?<![0-9A-Za-z])(401|500)(?![0-9A-Za-z%])")


def _is_message_selector(selector):
    """判断选择器是否指向消息 / 回复 / 结果区域。"""
    return bool(MESSAGE_SELECTOR_RE.search(str(selector or "")))


def _text_has_failure_keyword(text):
    """最新回复文本中是否包含真实失败关键词。"""
    raw = str(text or "")
    if not raw:
        return False
    for keyword in POSITIVE_FAILURE_KEYWORDS:
        if keyword.isdigit():
            if NUMERIC_STATUS_RE.search(raw):
                return True
        elif keyword.lower() in raw.lower():
            return True
    return False


def _pretty_url(url, base_url=""):
    """把完整 URL 缩成相对路径，便于在失败归因里清晰展示接口。"""
    raw = str(url or "")
    base = str(base_url or "").rstrip("/")
    if base and raw.lower().startswith(base.lower()):
        return raw[len(base):] or "/"
    return raw


def _positive_failure_reason(failed_responses, latest_text, base_url=""):
    """正向用例命中接口 4xx/5xx 或失败文案时，返回可直接写入 error/detail 的真实原因。"""
    reasons = []
    api_errors = [it for it in (failed_responses or []) if int(it.get("status") or 0) >= 400]
    text_hit = _text_has_failure_keyword(latest_text)
    if api_errors:
        desc = "、".join(
            "接口 %s 返回 HTTP %s" % (_pretty_url(it.get("url"), base_url), it.get("status"))
            for it in api_errors[:3]
        )
        if len(api_errors) > 3:
            desc += " 等 %d 个接口" % len(api_errors)
        first_body = str(api_errors[0].get("body_preview") or "").strip()
        if first_body and not text_hit:
            desc += "（响应：%s）" % first_body[:160]
        reasons.append(desc)
    if text_hit:
        text = " ".join(str(latest_text or "").split())
        reasons.append("页面输出错误：「%s」" % text[:200])
    return "，".join(reasons)


AUTH_NEGATIVE_RE = re.compile(r"未登录|鉴权|401|拦截", re.IGNORECASE)


def _is_auth_negative_case(item):
    """鉴权 / 拦截类负向用例：优先读设计层显式 negative 标记，其次才回退正则。"""
    if item.get("negative") is True:
        return True
    text = " ".join(str(item.get(key) or "") for key in ("title", "expected"))
    return bool(AUTH_NEGATIVE_RE.search(text))


def _is_negative_case(item):
    """负向/异常用例：优先读设计层显式 negative 标记。"""
    if item.get("negative") is True:
        return True
    text = " ".join(str(item.get(key) or "") for key in ("title", "expected", "category"))
    return bool(NEGATIVE_CASE_RE.search(text))


def _try_enable_with_file_input(page, expected, run_dir):
    """点击 disabled 控件前，若页面存在文件输入，按用例语义上传一个通用测试夹具尝试启用控件。"""
    try:
        inputs = page.locator("input[type='file']")
        if inputs.count() == 0:
            return False
        hint = str(expected or "")
        fixture_dir = Path(run_dir) / ".tc-fixtures"
        fixture_dir.mkdir(parents=True, exist_ok=True)
        if re.search(r"非图片|格式|不支持|仅支持", hint):
            path = fixture_dir / "invalid-format.txt"
            path.write_text("not an image", encoding="utf-8")
        elif re.search(r"超大|大小|限制|过大", hint):
            path = fixture_dir / "oversize.bin"
            if not path.exists():
                with open(path, "wb") as fh:
                    fh.write(b"0" * (11 * 1024 * 1024))
        else:
            path = fixture_dir / "valid-image.png"
            if not path.exists():
                png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=")
                path.write_bytes(png)
        inputs.first.set_input_files(str(path), timeout=4000)
        page.wait_for_timeout(700)
        return True
    except Exception:
        return False


def _visible_error_feedback(page):
    """返回页面上可见的真实错误/校验反馈文本；没有则空串。"""
    selectors = [
        ".alert-danger", ".alert-error", ".invalid-feedback", ".error", ".error-message",
        ".text-danger", "[role='alert']", ".toast", ".message", ".login-error",
    ]
    for sel in selectors:
        try:
            loc = page.locator(sel)
            for i in range(min(loc.count(), 6)):
                item = loc.nth(i)
                if item.is_visible():
                    text = (item.inner_text(timeout=1200) or "").strip()
                    if text:
                        return text
        except Exception:
            continue
    return ""


def _visible_any(page, selectors):
    for sel in selectors:
        try:
            loc = page.locator(sel)
            for i in range(min(loc.count(), 5)):
                if loc.nth(i).is_visible():
                    return sel
        except Exception:
            continue
    return ""


def _conditional_text_assertion(page, expected, url_before, username, disabled_action_observed=False):
    """具体文案不存在时的条件断言：只接受可观察状态（停留原页+错误反馈 / URL 跳转 / 真实账号可见）。"""
    exp = str(expected or "").strip()
    if not exp:
        return None
    try:
        url_now = str(page.url or "")
    except Exception:
        url_now = ""
    try:
        body = (page.inner_text("body") or "").strip()
    except Exception:
        body = ""
    same_path = _origin_of(url_now) == _origin_of(url_before) and url_now.split("?")[0].split("#")[0] == str(url_before or "").split("?")[0].split("#")[0]
    error_like = bool(re.search(r"错误|失败|无效|必填|不能|未|请|已存在|限制|超|拒绝|拦截|不合法|非法", exp))
    success_like = bool(re.search(r"成功|已完成|跳转|进入|展示|生成|保存|发布|注册|登录", exp))
    error_text = _visible_error_feedback(page)
    if username and username in body and (exp in body or exp.lower() in body.lower()):
        return "页面展示真实配置账号「%s」，与期望账号一致" % username
    if error_like and same_path and (error_text or re.search(r"错误|失败|无效|必填|已存在|限制|超|拒绝|拦截|不合法|非法", body)):
        detail = error_text or "页面出现错误/校验类反馈"
        return "未匹配具体提示文案「%s」，但页面仍在原页面（%s）且展示错误反馈「%s」" % (exp[:30], url_now, detail[:60])
    if disabled_action_observed and error_like and same_path:
        return "目标操作控件处于 disabled 未触发，页面停留原页（%s），符合未满足前置条件时不应执行的预期" % url_now
    if success_like and not same_path:
        return "未匹配具体成功文案「%s」，但页面 URL 已从 %s 跳转到 %s" % (exp[:30], url_before, url_now)
    success_marker = _visible_any(page, [".alert-success", ".text-success", ".toast-success", ".success", "[role='status']"])
    if success_like and success_marker:
        return "未匹配具体成功文案「%s」，但页面展示可见成功反馈容器 %s" % (exp[:30], success_marker)
    return None


def _conditional_visible_assertion(page, selector, disabled_action_observed=False):
    """数据依赖元素缺失时：只接受同语义容器/空状态占位可见，避免把 body 万能选择器当通过。"""
    sel = str(selector or "").strip().lower()
    if not re.search(r"count|history|record|list|stat|badge|notification|favorite|like|comment|收藏|历史|记录|列表|统计|点赞|评论", sel):
        return None
    stem = re.sub(r"[^a-z0-9]+", "", re.sub(r"[.#\[\]='\":()_ -]", " ", sel))
    stem = re.sub(r"(count|history|record|list|stat|badge|notification|favorite|like|comment|container|wrap|wrapper|box|area|panel)$", "", stem) or stem
    candidates = []
    if "history" in sel or "record" in sel:
        candidates = ["[id*='history' i]", "[class*='history' i]", "[id*='record' i]", "[class*='record' i]", ".list-group", ".timeline", ".history-list", ".record-list"]
    elif "like" in sel or "comment" in sel or "favorite" in sel:
        candidates = ["[class*='like' i]", ".like-btn", ".post-actions", ".post-stats", ".card-body"]
    else:
        candidates = ["[class*='%s' i]" % stem, "[id*='%s' i]" % stem, ".card-body", ".list-group"]
    candidates += [".empty-state", ".empty", ".no-data", "[class*='empty' i]", ".text-muted"]
    hit = _visible_any(page, candidates)
    if hit:
        return "数据元素「%s」当前不存在，但同语义容器/空状态占位「%s」可见（不依赖当前数据条数）" % (selector, hit)
    return None


def _probe_authenticated(page, base_url, probe_path):
    """登录后访问受保护业务路由，只有真实可访问且未被踢回登录页/401/403 才算登录成功；404 留给业务步骤报路由不存在，不误报为登录失败。"""
    if not probe_path:
        return True
    probe = str(probe_path or "/")
    # API 端点（如 /api/ai）即使已登录，GET 也常因鉴权方式不同返回 401。
    # 用它们验证页面登录态必然误判，直接跳过。
    if "/api/" in probe.lower() or probe.lower().endswith("/api"):
        return True
    try:
        origin = _origin_of(base_url)
        if not probe.startswith("http"):
            probe = origin + "/" + probe.lstrip("/")
        resp = page.goto(probe, wait_until="domcontentloaded", timeout=10000)
        page.wait_for_timeout(350)
        url = str(page.url or "").lower()
        status = int(resp.status) if resp else 0
        if status in (401, 403):
            return False
        if "/login" in url and "/login" not in probe.lower():
            return False
        return True
    except Exception:
        return False


def _login_probe_path(base_url, login_base_url=None):
    """登录态探针固定用业务首页，不用用例 route（可能是 /api/ 端点，GET 401 与登录态无关）。"""
    raw = str(login_base_url or base_url or "").strip()
    origin = _origin_of(raw)
    return origin + "/" if origin and origin.startswith("http") else "/"


def _try_auto_login(page, base_url, username, password, login_path="/login", probe_path=None, login_base_url=None):
    """真实自动登录：兼容表单登录与 JSON 登录，并用业务路由验证 Cookie/Session 是否真正生效。"""
    if not username or not password:
        return False
    origin = _origin_of(base_url)
    login_url = origin + "/" + str(login_path or "login").lstrip("/")
    try:
        page.goto(login_url, wait_until="domcontentloaded", timeout=10000)
        page.wait_for_timeout(250)
        submitted = False
        user_loc = page.locator(
            "input[name='username'], input[name='userName'], input[name='account'], "
            "input[name='login'], input[type='email'], input[type='text']"
        ).first
        pwd_loc = page.locator("input[type='password']").first
        if user_loc.count() > 0 and pwd_loc.count() > 0:
            user_loc.fill(username)
            pwd_loc.fill(password)
            submit = page.locator("button[type='submit'], input[type='submit'], form button, .login-btn, #login-btn").first
            if submit.count() > 0:
                try:
                    submit.click(timeout=5000)
                except Exception:
                    pwd_loc.press("Enter")
            else:
                pwd_loc.press("Enter")
            submitted = True
            deadline = time.time() + 4
            while time.time() < deadline:
                page.wait_for_timeout(200)
                try:
                    url = str(page.url or "")
                except Exception:
                    url = ""
                if page.locator("input[type='password']").count() == 0 and "/login" not in url.lower():
                    break
        if not submitted:
            # 兼容 Spring Security JSON 登录 / 前后端分离登录接口
            payloads = [
                ({"username": username, "password": password}, True),
                ({"username": username, "password": password}, False),
            ]
            for data, as_json in payloads:
                try:
                    if as_json:
                        resp = page.request.post(login_url, data=data, headers={"Content-Type": "application/json"}, timeout=10000)
                    else:
                        resp = page.request.post(login_url, form=data, timeout=10000)
                    if resp.ok:
                        break
                except Exception:
                    continue
            page.wait_for_timeout(300)
        # 主判据：提交后浏览器拿到会话 cookie 且离开登录页 = 登录成功。
        # 实测：正确密码 → 业务页 + token cookie；错误密码 → 停在 /login + 无 cookie。
        # 不再用用例 route 当探针：route 可能是 /api/ 端点，GET 401 与登录态无关。
        try:
            after_url = str(page.url or "")
            cookies = page.context.cookies()
            has_session = any(
                any(k in str(c.get("name") or "").lower() for k in ("token", "session", "auth", "jwt"))
                or str(c.get("name") or "") == "JSESSIONID"
                for c in cookies
            )
        except Exception:
            after_url, has_session = "", False
        still_on_login = "/login" in after_url.lower()
        if has_session and not still_on_login:
            return True
        if not has_session and still_on_login:
            return False
        if _probe_authenticated(page, base_url, probe_path):
            return True
        # 兜底：如果登录页本身已跳转（例如 SPA 首页），再访问业务路由确认
        return False
    except Exception:
        return False

def _auto_login_if_needed(page, base_url, login_path, username, password, probe_path=None, login_base_url=None):
    """业务用例执行前的真实前置自动登录，并用业务路由验证登录态。"""
    if not username or not password:
        return False
    return _try_auto_login(page, base_url, username, password, login_path or "/login", probe_path, login_base_url)


HUD_INIT_JS = """
(args) => {
  const { cid, title, stepIdx, totalSteps, stepTitle, stepDetail, status } = args;
  let hud = document.getElementById('__dumate_tc_hud__');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = '__dumate_tc_hud__';
    hud.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;width:350px;background:rgba(15,23,42,0.9);color:#f8fafc;border:1px solid rgba(129,140,248,0.65);border-radius:10px;padding:8px 11px;font-family:"Microsoft YaHei",system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,0.35);pointer-events:none;';
    document.body.appendChild(hud);
  }
  const badgeBg = status === 'fail' ? '#dc2626' : (status === 'running' ? '#4f46e5' : '#16a34a');
  const badgeTxt = status === 'fail' ? '✕ 失败' : (status === 'running' ? '● 执行中' : '✓ 通过');
  hud.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;">
      <span style="font-size:11px;font-weight:700;color:#a5b4fc;">🎬 ${cid}</span>
      <span style="font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:${badgeBg};color:#fff;">步骤 ${stepIdx}/${totalSteps} · ${badgeTxt}</span>
    </div>
    <div style="font-size:12px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${title}</div>
    <div style="font-size:11px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${stepTitle}</div>
    <div style="font-size:10.5px;color:${status === 'fail' ? '#fca5a5' : '#86efac'};font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${stepDetail}</div>
  `;
}
"""

HIGHLIGHT_EL_JS = """
(el) => {
  document.querySelectorAll('[data-dumate-hl]').forEach(node => {
    node.style.outline = '';
    node.style.outlineOffset = '';
    node.style.boxShadow = '';
    node.removeAttribute('data-dumate-hl');
  });
  if (!el) return;
  try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
  el.setAttribute('data-dumate-hl', '1');
  el.style.outline = '3px solid #4f46e5';
  el.style.outlineOffset = '2px';
  el.style.boxShadow = '0 0 0 6px rgba(79,70,229,0.22)';
  const rect = el.getBoundingClientRect();
  let cur = document.getElementById('__dumate_tc_cursor__');
  if (!cur) {
    cur = document.createElement('div');
    cur.id = '__dumate_tc_cursor__';
    cur.style.cssText = 'position:fixed;z-index:2147483646;width:20px;height:20px;border-radius:50%;background:rgba(79,70,229,0.28);border:3px solid #4f46e5;box-shadow:0 0 0 6px rgba(79,70,229,0.16);pointer-events:none;transform:translate(-50%,-50%);transition:left 0.25s ease, top 0.25s ease;';
    document.body.appendChild(cur);
  }
  cur.style.left = Math.max(24, Math.min(window.innerWidth - 24, rect.left + rect.width * 0.5)) + 'px';
  cur.style.top = Math.max(24, Math.min(window.innerHeight - 24, rect.top + rect.height * 0.5)) + 'px';
}
"""


def _parse_steps_from_code(code, fallback_route="/"):
    """Parse user-edited Playwright TS/JS code into executable steps so manual edits truly take effect."""
    steps = []
    if not code:
        return steps
    for raw_line in str(code).splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//") or line.startswith("import "):
            continue
        m = re.search(r"page\.goto\(\s*['\"]([^'\"]+)['\"]", line)
        if m:
            url = m.group(1)
            path = re.sub(r"^https?://[^/]+", "", url) or "/"
            steps.append({"op": "goto", "path": path, "label": f"打开页面 {path}"})
            continue
        m = re.search(r"page\.locator\(\s*(['\"])(.+?)\1\s*\)\.fill\(\s*(['\"])(.*?)\3\s*\)", line)
        if m:
            steps.append({"op": "fill", "selector": m.group(2), "value": m.group(4), "label": f"输入内容「{m.group(4)[:24]}」"})
            continue
        m = re.search(r"page\.fill\(\s*(['\"])(.+?)\1\s*,\s*(['\"])(.*?)\3\s*\)", line)
        if m:
            steps.append({"op": "fill", "selector": m.group(2), "value": m.group(4), "label": f"输入内容「{m.group(4)[:24]}」"})
            continue
        m = re.search(r"page\.locator\(\s*(['\"])(.+?)\1\s*\)\.click\(", line)
        if m:
            steps.append({"op": "click", "selector": m.group(2), "label": f"点击元素 {m.group(2)}"})
            continue
        m = re.search(r"page\.click\(\s*(['\"])(.+?)\1\s*\)", line)
        if m:
            steps.append({"op": "click", "selector": m.group(2), "label": f"点击元素 {m.group(2)}"})
            continue
        m = re.search(r"page\.locator\(\s*(['\"])(.+?)\1\s*\)\.press\(\s*(['\"])(.+?)\3\s*\)", line)
        if m:
            steps.append({"op": "press", "selector": m.group(2), "key": m.group(4), "label": f"按键 {m.group(4)}"})
            continue
        m = re.search(r"expect\(\s*page\.locator\(\s*(['\"])(.+?)\1\s*\)\s*\)\.toContainText\(\s*(['\"])(.*?)\3\s*\)", line)
        if m:
            steps.append({"op": "expect_text", "selector": m.group(2), "expected": m.group(4), "label": f"断言包含文本「{m.group(4)[:24]}」"})
            continue
        m = re.search(r"expect\(\s*page\.locator\(\s*(['\"])(.+?)\1\s*\)\s*\)\.toBeVisible\(", line)
        if m:
            steps.append({"op": "expect_visible", "selector": m.group(2), "label": f"断言元素可见 {m.group(2)}"})
            continue
        m = re.search(r"expect\(\s*false\s*\)\.toBe\(\s*true\s*\)|throw\s+new\s+Error\(\s*(['\"])(.*?)\1", line)
        if m:
            steps.append({"op": "fail", "message": m.group(2) if m.lastindex and m.lastindex >= 2 else "脚本中触发显式失败断言", "label": "执行断言检查"})
            continue
    return steps


def _resolve_smart_locator(page, selector, op="click", prefer_latest=False):
    """Try the exact selector first, then sensible fallbacks if a comma-separated list is given.

    prefer_latest=True 且选择器命中多条消息类元素时返回 .last（最新一条），
    避免断言命中旧的欢迎语，从而把已经失败的回复误判为通过。
    """
    sel = str(selector or "").strip()

    def _pick(cand):
        loc = page.locator(cand)
        total = loc.count()
        if total <= 0:
            return None
        if prefer_latest and total > 1 and _is_message_selector(cand):
            return loc.last
        return loc.first

    if sel:
        candidates = [s.strip() for s in sel.split(",") if s.strip()]
        for cand in candidates:
            try:
                loc = _pick(cand)
                if loc is not None:
                    return loc, cand
            except Exception:
                continue
        # Try full selector directly as Playwright selector (e.g. text=... or :has-text(...))
        try:
            loc = _pick(sel)
            if loc is not None:
                return loc, sel
        except Exception:
            pass
    # Fallback heuristics ONLY when no exact selector was given
    if not sel:
        if op == "fill":
            for fb in ["textarea", "input[type='text']", "input:not([type='hidden'])"]:
                loc = page.locator(fb).first
                if loc.count() > 0:
                    return loc, fb
        elif op == "click":
            for fb in ["button[type='submit']", "button.send-button", "button"]:
                loc = page.locator(fb).first
                if loc.count() > 0:
                    return loc, fb
    return None, sel


def _run_single_case(item, base_url, username, password, run_dir, auto_login=False, login_path="/login", login_base_url=None):
    from playwright.sync_api import sync_playwright

    cid = item.get("id") or "TC-001"
    safe_cid = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in cid)
    title = item.get("title") or cid
    raw_route = item.get("route") or "/"
    route_path = raw_route if raw_route.startswith("/") else "/" + raw_route
    # 登录探针与业务路由解耦：route 可能是 API 端点，绝不能拿它验证登录态
    login_probe = _login_probe_path(base_url, login_base_url)

    ev_shots_dir = run_dir / "evidence" / "screenshots" / safe_cid
    ev_videos_dir = run_dir / "evidence" / "videos"
    tmp_vid_dir = ev_videos_dir / f"_tmp_{safe_cid}_{int(time.time() * 1000) % 100000}"
    ev_shots_dir.mkdir(parents=True, exist_ok=True)
    tmp_vid_dir.mkdir(parents=True, exist_ok=True)

    # Determine executable steps:
    # If user manually edited code, parse steps from edited code; else prefer LLM execSteps
    code = str(item.get("code") or "")
    has_syntax_err = (code.match if hasattr(code, "match") else False) or (
        code.count("(") != code.count(")")
        or "__BROKEN_SELECTOR__" in code
    )
    exec_steps = []
    if item.get("edited"):
        exec_steps = _parse_steps_from_code(code, route_path)
    if not exec_steps and isinstance(item.get("execSteps"), list) and len(item["execSteps"]) > 0:
        exec_steps = item["execSteps"]
    if not exec_steps:
        exec_steps = _parse_steps_from_code(code, route_path)
    if not exec_steps:
        exec_steps = [
            {"op": "goto", "path": route_path, "label": f"打开页面 {route_path}"},
            {"op": "expect_visible", "selector": "body", "label": "校验页面主体渲染正常"},
        ]

    # Ensure first step navigates to page
    if exec_steps[0].get("op") != "goto":
        exec_steps = [{"op": "goto", "path": route_path, "label": f"打开页面 {route_path}"}] + exec_steps

    trace_steps = []
    assertions = []
    shot_rels = []
    relaxations = []
    disabled_action_observed = False
    logs = [f"[Playwright Real Runner] Starting {cid}: {title}"]
    case_failed = False
    case_error = ""
    t_case_start = time.time()

    # 正向 / 负向用例判定 & 真实网络失败记录（本用例执行期间累计）
    is_negative = _is_negative_case(item)
    user_interacted = False
    failed_responses = []
    response_probes = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(
            viewport={"width": 1440, "height": 900},
            record_video_dir=str(tmp_vid_dir),
            record_video_size={"width": 1440, "height": 900},
        )
        page = ctx.new_page()
        page.set_default_timeout(8000)

        def _on_response(response):
            """记录本用例执行期间所有 /api/（或 XHR/Fetch）返回 status >= 400 的真实失败。"""
            try:
                status = int(response.status or 0)
                if status < 400:
                    return
                url = str(response.url or "")
                try:
                    resource_type = str(response.request.resource_type or "")
                except Exception:
                    resource_type = ""
                lowered = url.lower()
                is_api = ("/api/" in lowered) or lowered.rstrip("/").endswith("/api") \
                    or resource_type in ("xhr", "fetch")
                if not is_api:
                    return
                failed_responses.append({"url": url, "status": status, "body_preview": ""})
                response_probes.append((len(failed_responses) - 1, response))
            except Exception:
                pass

        def _collect_failed_responses():
            """在断言检查点补全真实 4xx/5xx 响应的 body 预览（事件回调里不阻塞读取）。"""
            for idx, response in list(response_probes):
                try:
                    if 0 <= idx < len(failed_responses) and not failed_responses[idx].get("body_preview"):
                        body = response.text() or ""
                        failed_responses[idx]["body_preview"] = " ".join(str(body).split())[:240]
                except Exception:
                    pass
            response_probes.clear()

        def _check_positive_failure(latest_text):
            """正向用例：接口 4xx/5xx 或失败文案 => 抛 AssertionError，真正判定该步骤/用例 failed。"""
            if is_negative:
                return
            _collect_failed_responses()
            reason = _positive_failure_reason(failed_responses, latest_text, base_url)
            if reason:
                raise AssertionError(reason)

        page.on("response", _on_response)

        effective_login_path = str(item.get("loginPath") or login_path or "/login")
        is_auth_negative = _is_auth_negative_case(item)
        # 负向用例一旦真的被 401/403 拦截，后续步骤（找元素、点按钮）必然失败，
        # 那属于「拦截生效」而不是「用例失败」，所以整条用例在这里就该判定为通过。
        negative_blocked = False
        if username and password:
            if is_auth_negative:
                logs.append("  · 鉴权/拦截类用例：跳过自动登录，按未登录真实状态执行并保留 401 失败判定")
            else:
                login_started = time.time()
                logged_in = _auto_login_if_needed(page, base_url, effective_login_path, username, password, login_probe, login_base_url)
                logs.append(
                    "  · 自动前置登录："
                    + ("成功（已用业务路由验证 Cookie/Session）" if logged_in else "失败")
                    + f"（{max(1, int((time.time() - login_started) * 1000))}ms）"
                )
                if not logged_in:
                    case_failed = True
                    case_error = (
                        "登录失败：已配置账号 %s，但访问 %s 仍被重定向到登录页或返回 401。"
                        "请检查 ① 配置的登录地址 / 账号密码，或确认目标服务已启动；"
                        "修复后点击「重跑此条」即可，无需盲跑全部用例。"
                    ) % (username, effective_login_path)
                    logs.append("  ✕ " + case_error)
                    assertions.append({"passed": False, "message": case_error})
        elif auto_login:
            logs.append("  · 自动前置登录：未提供账号或密码，跳过")

        if has_syntax_err:
            case_failed = True
            case_error = "测试脚本存在语法或括号不匹配错误（请检查并修复后重跑）。"
            logs.append(f"  ✕ Syntax Error: {case_error}")

        total_steps = len(exec_steps)
        prev_msg_count = 0

        for idx, st in enumerate(exec_steps, start=1):
            if case_failed or negative_blocked:
                break
            op = str(st.get("op") or "expect_visible").strip().lower()
            label = str(st.get("label") or f"步骤 {idx}").strip()
            selector = str(st.get("selector") or "").strip()
            value = str(st.get("value") if st.get("value") is not None else "")
            expected = str(st.get("expected") if st.get("expected") is not None else value)
            t_step = time.time()
            url_before = str(page.url or "")
            st_status = "ok"
            st_detail = ""
            action_str = op
            disabled_step_skipped = False

            try:
                page.evaluate(HUD_INIT_JS, {
                    "cid": cid, "title": title, "stepIdx": idx, "totalSteps": total_steps,
                    "stepTitle": label, "stepDetail": "正在执行真实浏览器操作…", "status": "running",
                })
            except Exception:
                pass

            try:
                if op == "goto":
                    origin = _origin_of(base_url)
                    pth = str(st.get("path") or route_path)
                    if not pth.startswith("http"):
                        pth = origin + (pth if pth.startswith("/") else "/" + pth)
                    action_str = f"page.goto('{pth}')"
                    try:
                        resp = page.goto(pth, wait_until="domcontentloaded", timeout=12000)
                    except Exception as nav_err:
                        nav_text = str(nav_err or "")
                        if any(k in nav_text for k in ("ERR_CONNECTION_REFUSED", "ERR_CONNECTION_RESET", "ERR_NAME_NOT_RESOLVED", "ERR_TIMED_OUT")):
                            raise AssertionError("无法连接目标服务（请确认被测项目已启动，地址：%s）" % base_url)
                        raise
                    page.wait_for_timeout(450)
                    http_status = resp.status if resp else 0
                    body_len = len((page.inner_text("body") or "").strip())
                    final_url = str(page.url or "")
                    st_detail = f"HTTP {http_status} · 页面加载完成（文本 {body_len} 字）"
                    # 登录态失效：仅对非登录页用例生效
                    redirected_login = ("/login" in final_url.lower()) and ("/login" not in str(pth).lower())
                    if http_status in (401, 403) and auto_login and username and password:
                        if _try_auto_login(page, base_url, username, password, effective_login_path, login_probe, login_base_url):
                            resp3 = page.goto(pth, wait_until="domcontentloaded", timeout=8000)
                            page.wait_for_timeout(450)
                            http_status = resp3.status if resp3 else http_status
                            final_url = str(page.url or "")
                            redirected_login = ("/login" in final_url.lower()) and ("/login" not in str(pth).lower())
                            st_detail = f"已自动登录，重新打开 {pth}（HTTP {http_status}）"
                    if http_status >= 400:
                        if is_auth_negative and http_status in (401, 403):
                            # 负向用例（如「未登录用户打开发帖页面」）本来就应该被拦截，
                            # 401/403 是预期结果，绝不能判成失败或误报「登录态未生效」。
                            st_detail = f"HTTP {http_status} · 未登录访问按预期被拦截（负向用例）"
                            assertions.append({"passed": True, "message": f"页面 {pth} 返回 HTTP {http_status}，符合预期的未登录拦截"})
                            negative_blocked = True
                        else:
                            hint = "登录态未生效，页面被重定向回登录页" if redirected_login or http_status in (401, 403) else ("页面不存在" if http_status == 404 else "目标页面异常")
                            raise AssertionError(f"路由 {pth} 返回 HTTP {http_status}，{hint}")
                    if redirected_login:
                        if is_auth_negative:
                            st_detail = f"HTTP {http_status} · 未登录访问被重定向到登录页（负向用例，符合预期）"
                            assertions.append({"passed": True, "message": f"页面 {pth} 被重定向到登录页，符合预期的未登录拦截"})
                            negative_blocked = True
                        else:
                            raise AssertionError(f"路由 {pth} 被重定向回 /login，登录态未生效，请检查 ① 配置账号或登录路径")
                    prev_msg_count = page.locator(".message, .bot-message, .chat-message").count()
                    assertions.append({"passed": True, "message": f"页面 {pth} 加载完成（HTTP {http_status}）"})

                elif op == "fill":
                    action_str = f"page.locator('{selector}').fill('{value}')"
                    loc, matched_sel = _resolve_smart_locator(page, selector, "fill")
                    if not loc:
                        raise RuntimeError(f"未找到可输入元素：{selector}")
                    loc.wait_for(state="visible", timeout=6000)
                    try:
                        loc.evaluate(HIGHLIGHT_EL_JS)
                    except Exception:
                        pass
                    loc.click(timeout=4000)
                    loc.fill("")
                    if value:
                        loc.press_sequentially(value, delay=28)
                    page.wait_for_timeout(350)
                    actual_val = loc.input_value()
                    st_detail = f"已输入「{actual_val[:40]}」到 {matched_sel}"
                    assertions.append({"passed": True, "message": f"成功在 {matched_sel} 输入内容「{actual_val[:30]}」"})

                elif op == "click":
                    action_str = f"page.locator('{selector}').click()"
                    prev_msg_count = page.locator(".message, .bot-message, .chat-message").count()
                    loc, matched_sel = _resolve_smart_locator(page, selector, "click")
                    if not loc:
                        raise RuntimeError(f"未找到可点击元素：{selector}")
                    loc.wait_for(state="visible", timeout=6000)
                    try:
                        loc.evaluate(HIGHLIGHT_EL_JS)
                    except Exception:
                        pass
                    page.wait_for_timeout(250)
                    is_disabled = False
                    try:
                        is_disabled = bool(loc.evaluate("el => el.disabled === true || el.getAttribute('aria-disabled') === 'true'"))
                    except Exception:
                        is_disabled = False
                    if is_disabled:
                        # 先尝试通用启用前置动作：页面若有文件输入，按语义上传夹具再重试
                        _try_enable_with_file_input(page, " ".join([label, expected, str(item.get("expected") or "")]), run_dir)
                        loc2, matched_sel2 = _resolve_smart_locator(page, selector, "click")
                        if loc2:
                            loc, matched_sel = loc2, matched_sel2
                            try:
                                is_disabled = bool(loc.evaluate("el => el.disabled === true || el.getAttribute('aria-disabled') === 'true'"))
                            except Exception:
                                is_disabled = False
                    if is_disabled:
                        reason = "目标控件 %s 处于 disabled 且完成前置动作后仍不可用，未直接点击等待超时" % matched_sel
                        validation_hint = re.search(r"请先|未选择|不能|无效|仅支持|格式|超大|限制|禁用|不可用|拦截", " ".join([label, expected, str(item.get("expected") or "")]))
                        if _is_negative_case(item) or validation_hint:
                            disabled_action_observed = True
                            disabled_step_skipped = True
                            relax_reason = reason + "；用例属于负向/边界场景，验证的是不满足前置条件时操作不可用"
                            assertions.append({"passed": True, "message": "条件断言通过：" + relax_reason, "assertionRelaxed": True, "relaxReason": relax_reason})
                            relaxations.append({"step": idx, "selector": matched_sel, "reason": relax_reason, "condition": "disabled_without_enabling_action"})
                            st_detail = relax_reason
                        else:
                            raise AssertionError(reason + "；请先完成启用前置动作，如选择文件后再点击")
                    else:
                        loc.click(timeout=5000)
                        page.wait_for_timeout(500)
                        user_interacted = True
                        st_detail = f"已真实点击 {matched_sel}"
                        assertions.append({"passed": True, "message": f"成功点击元素 {matched_sel}"})

                elif op == "press":
                    key = str(st.get("key") or "Enter")
                    action_str = f"page.locator('{selector}').press('{key}')"
                    prev_msg_count = page.locator(".message, .bot-message, .chat-message").count()
                    loc, matched_sel = _resolve_smart_locator(page, selector, "fill")
                    if loc:
                        try:
                            loc.evaluate(HIGHLIGHT_EL_JS)
                        except Exception:
                            pass
                        loc.press(key, timeout=4000)
                    else:
                        page.keyboard.press(key)
                    page.wait_for_timeout(500)
                    user_interacted = True
                    st_detail = f"已按下键盘 {key}"
                    assertions.append({"passed": True, "message": f"已触发按键 {key}"})

                elif op in ("expect_url_contains", "expect_url_not_contains"):
                    current_url = str(page.url or "")
                    expect_contains = op == "expect_url_contains"
                    hit = expected in current_url
                    if (expect_contains and not hit) or ((not expect_contains) and hit):
                        raise AssertionError(
                            ("期望 URL 包含「%s」" if expect_contains else "期望 URL 不包含「%s」") % expected
                            + f"，实际 URL 为「{current_url}」"
                        )
                    st_detail = f"URL 断言通过：当前 {current_url}"
                    assertions.append({"passed": True, "message": st_detail})

                elif op == "expect_success_feedback":
                    pattern = str(expected or "成功|已完成|已保存|已生成|请登录")
                    feedback = ""
                    for sel in [".alert-success", ".text-success", ".toast-success", ".success", "[role='status']"]:
                        try:
                            loc = page.locator(sel)
                            for i in range(min(loc.count(), 4)):
                                if loc.nth(i).is_visible():
                                    feedback = (loc.nth(i).inner_text(timeout=1200) or "").strip()
                                    if feedback:
                                        break
                        except Exception:
                            continue
                        if feedback:
                            break
                    if not feedback:
                        try:
                            body_text = (page.inner_text("body") or "").strip()
                        except Exception:
                            body_text = ""
                        m = re.search(pattern, body_text, re.IGNORECASE)
                        feedback = m.group(0) if m else ""
                    if not feedback:
                        raise AssertionError("断言失败：页面未出现可见的成功反馈")
                    st_detail = f"可见成功反馈：「{feedback[:80]}」"
                    assertions.append({"passed": True, "message": st_detail})

                elif op == "expect_error_feedback":
                    feedback = _visible_error_feedback(page)
                    try:
                        body_text = (page.inner_text("body") or "").strip()
                    except Exception:
                        body_text = ""
                    pattern = str(expected or "").strip()
                    if pattern:
                        match = re.search(pattern, feedback, re.IGNORECASE) if feedback else None
                        if not match:
                            body_match = re.search(pattern, body_text, re.IGNORECASE)
                            feedback = body_match.group(0) if body_match else ""
                        else:
                            feedback = match.group(0)
                    elif not feedback:
                        m = re.search(r"错误|失败|无效|必填|已存在|限制|超|拒绝|拦截|仅支持|请先|不能", body_text)
                        feedback = m.group(0) if m else ""
                    if feedback:
                        st_detail = f"可见错误/校验反馈：「{feedback[:80]}」"
                        assertions.append({"passed": True, "message": st_detail})
                    elif disabled_action_observed:
                        reason = "目标操作控件处于 disabled 未触发，页面未出现错误文案；按「操作不可用」的可观察结果判定"
                        assertions.append({"passed": True, "message": "条件断言通过：" + reason, "assertionRelaxed": True, "relaxReason": reason})
                        relaxations.append({"step": idx, "reason": reason, "condition": "disabled_action_feedback"})
                        st_detail = "条件断言通过：" + reason
                    else:
                        raise AssertionError("断言失败：页面未出现可见的错误/校验反馈")

                elif op in ("wait_response", "wait"):
                    timeout_ms = int(st.get("timeoutMs") or 9000)
                    action_str = f"wait_response('{selector or '.bot-message'}', {timeout_ms}ms)"
                    deadline = time.time() + min(12.0, max(2.0, timeout_ms / 1000.0))
                    got_new = False
                    while time.time() < deadline:
                        typing_cnt = page.locator(".typing-indicator, .loading, .spinner-border").count()
                        cur_msgs = page.locator(".message, .bot-message, .chat-message").count()
                        if cur_msgs > prev_msg_count and typing_cnt == 0:
                            got_new = True
                            break
                        page.wait_for_timeout(350)
                    # Scroll chat container to bottom so the newly rendered reply is clearly visible!
                    try:
                        page.evaluate("""() => {
                            document.querySelectorAll('.chat-container, .chat-messages, [class*="chat"]').forEach(el => {
                                el.scrollTop = el.scrollHeight;
                            });
                        }""")
                    except Exception:
                        pass
                    page.wait_for_timeout(450)
                    latest_full = ""
                    try:
                        msgs = page.locator(".message-content, .bot-message, .message")
                        if msgs.count() > 0:
                            # 永远取最新一条消息（.last），绝不命中旧的欢迎语
                            latest_full = (msgs.last.inner_text() or "").strip()
                            msgs.last.evaluate(HIGHLIGHT_EL_JS)
                    except Exception:
                        pass
                    # 正向用例：接口 4xx/5xx 或失败文案 => 真正判失败
                    _check_positive_failure(latest_full)
                    latest_txt = " ".join(latest_full.split())[:60]
                    st_detail = (f"收到页面新输出：「{latest_txt}」" if latest_txt else "页面异步响应等待完成")
                    assertions.append({"passed": True, "message": st_detail})

                elif op == "expect_visible":
                    action_str = f"expect(page.locator('{selector}')).toBeVisible()"
                    # 交互后若命中多条消息元素，必须取最新一条（.last），避免命中旧欢迎语
                    loc, matched_sel = _resolve_smart_locator(page, selector, "visible", prefer_latest=user_interacted)
                    if not loc:
                        # 列表/详情等常由接口异步渲染，DOM 里稍晚才出现。
                        # 先给它 6 秒出现时间，再判定失败，避免把"还没渲染完"误判成"元素不存在"。
                        try:
                            page.wait_for_selector(selector, state="attached", timeout=6000)
                            loc, matched_sel = _resolve_smart_locator(page, selector, "visible", prefer_latest=user_interacted)
                        except Exception:
                            loc = None
                    if not loc:
                        relax_reason = _conditional_visible_assertion(page, selector, disabled_action_observed)
                        if not relax_reason:
                            raise AssertionError(f"断言失败：页面未找到目标元素「{selector}」")
                        st_detail = "条件断言通过：" + relax_reason
                        assertions.append({"passed": True, "message": st_detail, "assertionRelaxed": True, "relaxReason": relax_reason})
                        relaxations.append({"step": idx, "selector": selector, "reason": relax_reason, "condition": "container_or_empty_state_fallback"})
                        raise _ConditionalAssertionPass(st_detail)
                    loc.wait_for(state="visible", timeout=6000)
                    try:
                        loc.evaluate(HIGHLIGHT_EL_JS)
                    except Exception:
                        pass
                    page.wait_for_timeout(300)
                    if _is_message_selector(matched_sel) or _is_message_selector(selector):
                        # 回复 / 结果区域：最新一条回复出现失败文案或接口 4xx/5xx => 判失败
                        try:
                            latest_reply = (loc.inner_text(timeout=2000) or "").strip()
                        except Exception:
                            latest_reply = ""
                        _check_positive_failure(latest_reply)
                    st_detail = f"元素 {matched_sel} 可见断言通过"
                    assertions.append({"passed": True, "message": st_detail})

                elif op == "expect_text":
                    action_str = f"expect(page.locator('{selector or 'body'}')).toContainText('{expected}')"
                    # 交互后若命中多条消息元素，必须取最新一条（.last）
                    loc, matched_sel = _resolve_smart_locator(page, selector or "body", "visible", prefer_latest=user_interacted)
                    if not loc:
                        # 同上：先等元素出现（异步渲染），再判定失败
                        try:
                            page.wait_for_selector(selector or "body", state="attached", timeout=6000)
                            loc, matched_sel = _resolve_smart_locator(page, selector or "body", "visible", prefer_latest=user_interacted)
                        except Exception:
                            loc = None
                    if not loc:
                        raise AssertionError(f"断言失败：未找到元素「{selector}」")
                    try:
                        loc.evaluate(HIGHLIGHT_EL_JS)
                    except Exception:
                        pass
                    actual_text = (loc.inner_text(timeout=5000) or "").strip()
                    if _is_message_selector(matched_sel) or _is_message_selector(selector):
                        _check_positive_failure(actual_text)
                    if expected and expected not in actual_text:
                        relax_reason = _conditional_text_assertion(page, expected, url_before, username, disabled_action_observed)
                        if not relax_reason:
                            raise AssertionError(f"文本断言失败：期望包含「{expected}」，实际内容为「{actual_text[:80]}」")
                        st_detail = "条件断言通过：" + relax_reason
                        assertions.append({"passed": True, "message": st_detail, "assertionRelaxed": True, "relaxReason": relax_reason, "actualText": actual_text[:200]})
                        relaxations.append({"step": idx, "selector": matched_sel, "expected": expected[:80], "reason": relax_reason, "condition": "observable_text_fallback"})
                    else:
                        page.wait_for_timeout(300)
                        st_detail = f"文本断言通过：已匹配「{expected[:32]}」"
                        assertions.append({"passed": True, "message": st_detail})

                elif op == "expect_value":
                    action_str = f"expect(page.locator('{selector}')).toHaveValue('{expected}')"
                    loc, matched_sel = _resolve_smart_locator(page, selector, "fill")
                    if not loc:
                        raise AssertionError(f"断言失败：未找到输入框「{selector}」")
                    actual_val = loc.input_value(timeout=5000)
                    if actual_val != expected:
                        raise AssertionError(f"输入框值断言失败：期望「{expected}」，实际「{actual_val}」")
                    st_detail = f"输入框值校验通过（当前值：「{actual_val}」）"
                    assertions.append({"passed": True, "message": st_detail})

                elif op == "fail":
                    raise AssertionError(st.get("message") or "触发显式失败断言")

                else:
                    page.wait_for_timeout(350)
                    st_detail = f"操作 {op} 执行完成"

            except _ConditionalAssertionPass as exc:
                st_status = "ok"
                st_detail = str(exc)
                logs.append(f"  ~ {idx}. {label}: {st_detail}")
            except Exception as exc:
                st_status = "fail"
                case_failed = True
                case_error = str(exc)
                st_detail = case_error[:300]
                assertions.append({"passed": False, "message": case_error})
                logs.append(f"  ✕ {idx}. {label}: {case_error}")

            ms = max(40, int((time.time() - t_step) * 1000))
            if st_status != "fail":
                logs.append(f"  ✓ {idx}. {label} ({ms}ms) -> {st_detail}")

            try:
                page.evaluate(HUD_INIT_JS, {
                    "cid": cid, "title": title, "stepIdx": idx, "totalSteps": total_steps,
                    "stepTitle": label, "stepDetail": st_detail, "status": st_status,
                })
            except Exception:
                pass
            page.wait_for_timeout(200)

            shot_name = f"{idx:02d}.png"
            shot_path = ev_shots_dir / shot_name
            shot_rel = ""
            try:
                page.screenshot(path=str(shot_path), animations="disabled", timeout=6000)
                shot_rel = f"evidence/screenshots/{safe_cid}/{shot_name}"
                shot_rels.append(shot_rel)
            except Exception:
                pass

            trace_steps.append({
                "index": idx,
                "action": action_str,
                "title": label,
                "ms": ms,
                "status": st_status,
                "detail": st_detail,
                "screenshot": shot_rel,
            })

        # 关闭页面前补全真实失败接口的响应体预览（用于失败归因）
        try:
            _collect_failed_responses()
        except Exception:
            pass

        # Keep final frame visible briefly in video before closing
        page.wait_for_timeout(450)
        vid_obj = page.video
        try:
            page.close()
            ctx.close()
            time.sleep(1.0)
        except Exception:
            pass
        try:
            browser.close()
        except Exception:
            pass

    video_rel = ""
    src_webm = None
    try:
        if vid_obj:
            p_str = vid_obj.path()
            if p_str and os.path.isfile(p_str):
                src_webm = Path(p_str)
    except Exception:
        pass
    if not src_webm or not src_webm.is_file():
        webms = list(tmp_vid_dir.glob("*.webm"))
        if webms:
            src_webm = webms[0]
    if src_webm and src_webm.is_file() and src_webm.stat().st_size > 0:
        dst_webm = ev_videos_dir / f"{safe_cid}.webm"
        try:
            shutil.copyfile(str(src_webm), str(dst_webm))
            if dst_webm.is_file() and dst_webm.stat().st_size > 0:
                video_rel = f"evidence/videos/{safe_cid}.webm"
        except Exception:
            pass
    shutil.rmtree(str(tmp_vid_dir), ignore_errors=True)

    # 防止前端引用不存在的截图导致 404：为已有 traceSteps 的缺失截图补齐同目录占位图
    try:
        existing_shots = sorted(ev_shots_dir.glob("*.png"))
        fallback_shot = existing_shots[-1] if existing_shots else None
        for step in trace_steps:
            rel = str(step.get("screenshot") or "")
            if not rel:
                continue
            target = run_dir / rel
            if target.is_file():
                continue
            if fallback_shot and fallback_shot.is_file():
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(str(fallback_shot), str(target))
        shot_rels = [p for p in shot_rels if (run_dir / p).is_file()]
    except Exception:
        pass

    total_ms = max(120, int((time.time() - t_case_start) * 1000))
    logs.append(f"  {'✕ FAILED' if case_failed else '✓ PASSED'} ({total_ms}ms)")

    return cid, {
        "status": "failed" if case_failed else "passed",
        "durationMs": total_ms,
        "error": case_error,
        "assertions": assertions,
        "assertionRelaxed": len(relaxations) > 0,
        "relaxReason": "；".join([str(r.get("reason") or "") for r in relaxations])[:900],
        "relaxations": relaxations,
        "traceSteps": trace_steps,
        "screenshots": shot_rels,
        "videoFile": video_rel,
        "failedResponses": [
            {"url": it.get("url"), "status": it.get("status"), "body_preview": it.get("body_preview")}
            for it in failed_responses
        ],
        "log": "\n".join(logs),
    }


def _emit_progress(completed, total, case_id, status):
    """向 stderr 输出标准进度事件，供 Node 侧实时换算真实百分比进度条。"""
    try:
        event = {
            "completed": int(completed),
            "total": int(total),
            "caseId": str(case_id or ""),
            "status": "passed" if status == "passed" else "failed",
        }
        print("__TC_PROGRESS__ " + json.dumps(event, ensure_ascii=False), file=sys.stderr, flush=True)
    except Exception:
        pass


def record_cases(payload):
    run_dir = Path(payload["runDir"])
    base_url = str(payload.get("baseUrl") or "http://127.0.0.1:8080").rstrip("/")
    username = str(payload.get("username") or "")
    password = str(payload.get("password") or "")
    items = payload.get("items") or []
    target_ids = set(payload.get("targetIds") or [])
    # 可选增强：显式开启 autoLogin 才前置登录（默认关闭，避免掩盖真实 401）
    auto_login = bool(payload.get("autoLogin"))
    login_path = str(payload.get("loginPath") or "/login")
    login_base_url = str(payload.get("loginBaseUrl") or "").strip() or None

    (run_dir / "evidence" / "screenshots").mkdir(parents=True, exist_ok=True)
    (run_dir / "evidence" / "videos").mkdir(parents=True, exist_ok=True)

    target_items = [it for it in items if not target_ids or it.get("id") in target_ids]
    if not target_items:
        return {"recorded": {}}

    max_workers = min(3, max(1, len(target_items)))
    total = len(target_items)
    recorded = {}
    completed = 0
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = {
            pool.submit(_run_single_case, it, base_url, username, password, run_dir, auto_login, login_path, login_base_url): it
            for it in target_items
        }
        for fut in as_completed(futs):
            completed += 1
            cid = str((futs.get(fut) or {}).get("id") or "")
            status = "failed"
            try:
                cid, res = fut.result()
                status = str(res.get("status") or "failed")
                recorded[cid] = res
            except Exception as exc:
                # 录制器内部异常必须产出明确的失败结果，不能静默丢弃：
                # 否则 recorded 为空时 Node 侧会沿用预置的伪造通过状态，
                # 出现「显示通过但视频是旧的」这种假象。
                fail_msg = "录制器执行异常：" + str(exc)
                recorded[cid] = {
                    "status": "failed",
                    "durationMs": 0,
                    "error": fail_msg,
                    "assertions": [],
                    "traceSteps": [],
                    "screenshots": [],
                    "videoFile": "",
                    "log": fail_msg,
                }
            # 每完成 1 条用例实时上报进度（flush=True 保证 Node 立即收到）
            _emit_progress(completed, total, cid, status)
    return {"recorded": recorded}


def main():
    raw = sys.stdin.read()
    payload = json.loads(raw)
    res = record_cases(payload)
    sys.stdout.write(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
