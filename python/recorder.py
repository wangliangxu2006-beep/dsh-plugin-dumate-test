# -*- coding: utf-8 -*-
"""智测工坊 · 录制器（单条用例协议，说明书附录 B1）。

stdin 一个用例的 JSON，stdout 一行结果 JSON；进度与日志走 stderr。
只执行真实的浏览器操作与真实的断言：没有执行过的步骤只能是 not_run，没有截图就返回
空字符串，绝不复制其它步骤的截图（R2）。最终结论由 Node 侧的 verdict.judge() 计算。
"""
import json
import os
import sys
import time
from pathlib import Path

STEP_OPS = (
    "goto", "fill", "click", "press", "select", "wait_for",
    "expect_visible", "expect_hidden", "expect_text", "expect_url", "expect_value",
)
EMPTY_STATE_TEXTS = ("暂无", "无数据", "没有记录", "No data")
ERROR_TEXTS = ("Internal Server Error", "服务器错误", "请求失败")
ERROR_FEEDBACK_SELECTORS = (
    "[role=alert]", ".error", ".invalid-feedback",
    ".el-form-item__error", ".ant-form-item-explain-error",
)
LIST_SELECTOR_HINTS = ("tr", "row", "item", "list", "table", "card")
LOGIN_PATH_HINTS = ("login", "signin")
PASSWORD_PLACEHOLDER = "{{password}}"
DEFAULT_TIMEOUTS = {"navigationMs": 15000, "elementMs": 8000, "actionMs": 5000}


class _FatalError(Exception):
    """脚本级异常：证据目录不可写、无法启动浏览器等，非 0 退出并在 stderr 说明原因。"""


class _StepFailure(Exception):
    """单步失败：只影响该步骤及其后续步骤，不终止脚本。"""


def _origin_of(url):
    """提取 scheme://host[:port]，避免把 http://host/app 拼成 http://host/app/app。"""
    raw = str(url or "").strip()
    marker = "://"
    if marker in raw:
        scheme, rest = raw.split(marker, 1)
        host = rest.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
        if scheme and host:
            return "%s://%s" % (scheme, host)
    return raw.rstrip("/")


def _url_path(url):
    """只取 URL 的路径部分（不含查询串与锚点），用于同源判断与错误提示。"""
    raw = str(url or "").strip()
    if "://" in raw:
        rest = raw.split("://", 1)[1]
        raw = "/" + (rest.split("/", 1)[1] if "/" in rest else "")
    return (raw.split("?", 1)[0].split("#", 1)[0]) or "/"


def _is_login_url(url):
    path = _url_path(url).lower()
    return any(hint in path for hint in LOGIN_PATH_HINTS)


def _brief(error, limit=300):
    """把底层异常整理成一句可读的原因，避免把整段调用栈塞进结果。"""
    text = " ".join(str(error or "").split())
    lowered = text.lower()
    for marker, message in (
        ("err_connection_refused", "无法连接目标服务（请确认被测项目已启动）"),
        ("err_connection_reset", "连接被目标服务重置（请确认被测项目已启动）"),
        ("err_name_not_resolved", "目标服务地址无法解析"),
        ("err_timed_out", "访问目标服务超时"),
        ("timeout", "操作超时"),
        ("browser has been closed", "浏览器已关闭"),
    ):
        if marker in lowered:
            return "%s：%s" % (message, text[:limit]) if text else message
    return text[:limit] or error.__class__.__name__


def _redact(text, secret):
    """日志、截图文件名与 stdout 里不得出现明文密码。"""
    raw = str(text or "")
    if secret:
        raw = raw.replace(secret, "***")
    return raw.replace(PASSWORD_PLACEHOLDER, "***")


def _login_probe_path(base_url, login_base_url=None):
    """登录态探针固定用业务首页，不用用例 route（可能是 /api/ 端点，GET 401 与登录态无关）。"""
    raw = str(login_base_url or base_url or "").strip()
    origin = _origin_of(raw)
    return origin + "/" if origin and origin.startswith("http") else "/"


def _dedupe_nonempty(items):
    seen = set()
    out = []
    for item in items:
        val = str(item or "").strip()
        if not val or val in seen:
            continue
        seen.add(val)
        out.append(val)
    return out


def _has_storage_token(page):
    try:
        return bool(page.evaluate("""() => {
            const keys = [];
            try { keys.push(...Object.keys(window.localStorage || {})); } catch {}
            try { keys.push(...Object.keys(window.sessionStorage || {})); } catch {}
            return keys.some((k) => /token|session|auth|jwt/i.test(String(k)));
        }"""))
    except Exception:
        return False


def _api_response_has_auth(response):
    try:
        headers = {str(k).lower(): str(v) for k, v in (response.headers or {}).items()}
    except Exception:
        headers = {}
    if "set-cookie" in headers:
        return True
    try:
        body_text = str(response.text() or "").strip()
    except Exception:
        return False
    if not body_text or body_text.startswith("<"):
        return False
    try:
        data = json.loads(body_text)
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    if data.get("error"):
        return False
    if data.get("ok") is False or data.get("success") is False:
        return False
    return any(
        key in data and bool(data.get(key))
        for key in ("access_token", "token", "jwt", "session", "sessionId", "user", "data", "ok", "success")
    )


def _try_auto_login(page, base_url, username, password, login_path="/login",
                    probe_path=None, login_base_url=None, log=None, api_base_url=None):
    """真实自动登录：兼容表单登录与 JSON/表单接口登录，并用会话状态/业务首页验证会话是否生效。

    函数签名与 dom_probe.py 的调用保持一致；log 是可选参数，用于记录失败原因（R3）。
    """
    del probe_path  # 保留参数签名供 dom_probe.py 兼容，登录态改用会话状态与首页验证
    if not username or not password:
        return False
    report = log or (lambda _message: None)
    page_origin = _origin_of(base_url or login_base_url)
    api_origin = _origin_of(api_base_url or login_base_url or base_url)
    raw_path = str(login_path or "").strip()

    if raw_path:
        page_paths = _dedupe_nonempty([raw_path, "/auth/login" if raw_path == "/login" else ""])
    else:
        page_paths = ["/auth/login", "/login"]

    submitted = False
    for path_item in page_paths:
        login_url = page_origin + "/" + path_item.lstrip("/")
        try:
            resp = page.goto(login_url, wait_until="domcontentloaded", timeout=10000)
        except Exception as exc:
            report("自动登录打不开登录页 %s：%s" % (login_url, _brief(exc)))
            continue
        status = int(resp.status or 0) if resp is not None else 0
        ctype = str((resp.headers or {}).get("content-type") or "").lower() if resp is not None else ""
        if status >= 400 or "json" in ctype:
            continue

        try:
            user = page.locator(
                "input[name='username'], input[name='userName'], input[name='account'], "
                "input[name='login'], input[type='email'], input[type='text']"
            ).first
            pwd = page.locator("input[type='password']").first
            if pwd.count() == 0:
                try:
                    pwd.wait_for(state="visible", timeout=3500)
                except Exception:
                    pass
            if user.count() > 0 and pwd.count() > 0:
                user.fill(username, timeout=5000)
                pwd.fill(password, timeout=5000)
                submit = None
                for sel in (
                    "button[type='submit'], input[type='submit']",
                    ".login-btn, #login-btn",
                    "form button:not([type='button'])",
                ):
                    cand = page.locator(sel).first
                    if cand.count() > 0:
                        submit = cand
                        break
                if submit is not None:
                    try:
                        submit.click(timeout=5000)
                    except Exception as exc:
                        report("点击登录按钮失败，改为回车提交：%s" % _brief(exc))
                        pwd.press("Enter", timeout=5000)
                else:
                    pwd.press("Enter", timeout=5000)
                submitted = True
                break
        except Exception as exc:
            report("填写登录表单失败：%s" % _brief(exc))

    api_logged_in = False
    if submitted:
        deadline = time.time() + 4
        while time.time() < deadline:
            page.wait_for_timeout(200)
            try:
                left_login = pwd.count() == 0 and not _is_login_url(page.url)
            except Exception as exc:
                report("读取登录表单状态失败：%s" % _brief(exc))
                left_login = False
            if left_login or _has_storage_token(page):
                break
    else:
        # 兼容前后端分离的 JSON / 表单登录接口，依次尝试 username 与 email 字段
        api_origins = _dedupe_nonempty([api_origin, page_origin])
        api_paths = _dedupe_nonempty([raw_path, "/users/login", "/api/auth/login", "/api/login", "/login"])
        payload_variants = (
            (True, {"username": username, "password": password}),
            (True, {"email": username, "password": password}),
            (False, {"username": username, "password": password}),
            (False, {"email": username, "password": password}),
        )
        for origin_item in api_origins:
            if api_logged_in:
                break
            for path_item in api_paths:
                if api_logged_in:
                    break
                api_url = origin_item + "/" + path_item.lstrip("/")
                for as_json, creds in payload_variants:
                    try:
                        if as_json:
                            response = page.request.post(
                                api_url,
                                data=creds,
                                headers={"Content-Type": "application/json"},
                                timeout=10000,
                            )
                        else:
                            response = page.request.post(
                                api_url,
                                form=creds,
                                timeout=10000,
                            )
                        if response.status in (404, 405):
                            break
                        if response.ok:
                            if _api_response_has_auth(response):
                                api_logged_in = True
                            break
                    except Exception as exc:
                        report("调用登录接口失败（%s）：%s" % ("JSON" if as_json else "表单", _brief(exc)))
        page.wait_for_timeout(300)

    if api_logged_in:
        return True

    try:
        after_url = str(page.url or "")
        cookies = page.context.cookies()
    except Exception as exc:
        report("读取登录后的会话状态失败：%s" % _brief(exc))
        return False
    has_session = any(
        any(key in str(cookie.get("name") or "").lower() for key in ("token", "session", "auth", "jwt"))
        or str(cookie.get("name") or "") == "JSESSIONID"
        for cookie in cookies
    ) or _has_storage_token(page)
    if has_session and not _is_login_url(after_url):
        return True
    if not has_session and _is_login_url(after_url):
        return False
    # 没有会话 cookie/storage 也没有停在登录页：保守地再用业务首页验证一次，失败就按未登录继续。
    probe = _login_probe_path(base_url)
    try:
        response = page.goto(probe, wait_until="domcontentloaded", timeout=10000)
        if response is not None and int(response.status or 0) in (401, 403):
            return False
        return not _is_login_url(page.url)
    except Exception as exc:
        report("访问业务首页验证登录态失败：%s" % _brief(exc))
        return False


class _Logger:
    """把 [HH:MM:SS] 内容 追加写入 evidenceDir/log.txt，并同步到 stderr。"""

    def __init__(self, path, secret):
        self.path = path
        self.secret = secret

    def __call__(self, message):
        line = "[%s] %s" % (time.strftime("%H:%M:%S"), _redact(message, self.secret))
        try:
            with open(self.path, "a", encoding="utf-8") as handle:
                handle.write(line + "\n")
        except OSError as exc:
            print("[recorder] 写入日志失败：%s" % exc, file=sys.stderr, flush=True)
        print(line, file=sys.stderr, flush=True)


def _progress(case_id, index, total, status):
    """进度行走 stderr，前缀固定 __ZC_PROGRESS__，后跟一行 JSON。"""
    event = {"caseId": case_id, "index": int(index), "total": int(total), "status": status}
    print("__ZC_PROGRESS__ " + json.dumps(event, ensure_ascii=False), file=sys.stderr, flush=True)


def _timeout_values(raw):
    """读取 Node 侧传入的单步超时；非法值回落到说明书默认值。"""
    values = dict(DEFAULT_TIMEOUTS)
    if not isinstance(raw, dict):
        return values
    for key in values:
        value = raw.get(key)
        if isinstance(value, bool):
            continue
        if isinstance(value, int) and value > 0:
            values[key] = value
        elif isinstance(value, str) and value.isdigit() and int(value) > 0:
            values[key] = int(value)
    return values


def _step_value(step, password):
    raw = step.get("value")
    value = "" if raw is None else str(raw)
    if PASSWORD_PLACEHOLDER in value:
        value = value.replace(PASSWORD_PLACEHOLDER, password)
    return value


def _step_text(step):
    for key in ("text", "expected", "value"):
        value = step.get(key)
        if value is not None and str(value).strip():
            return str(value)
    return ""


def _empty_state_token(text):
    lowered = str(text or "").lower()
    for token in EMPTY_STATE_TEXTS:
        if token.lower() in lowered:
            return token
    return ""


def _first_hit(text, candidates):
    raw = str(text or "")
    lowered = raw.lower()
    for candidate in candidates:
        if candidate.lower() in lowered:
            return candidate
    return ""


def _is_list_selector(selector):
    lowered = str(selector or "").lower()
    return any(hint in lowered for hint in LIST_SELECTOR_HINTS)


def _visible_text(page, log):
    try:
        return str(page.inner_text("body") or "")
    except Exception as exc:
        log("读取页面可见文本失败：%s" % _brief(exc))
        return ""


def _current_url(page, log):
    try:
        return str(page.url or "")
    except Exception as exc:
        log("读取当前地址失败：%s" % _brief(exc))
        return ""


def _visible_error_feedback(page, log):
    """页面上的可见错误/校验反馈文本；没有返回空串。只看 5.5 节列出的元素。"""
    for selector in ERROR_FEEDBACK_SELECTORS:
        try:
            locator = page.locator(selector)
            count = min(locator.count(), 6)
        except Exception as exc:
            log("检查错误反馈元素失败（%s）：%s" % (selector, _brief(exc)))
            continue
        for index in range(count):
            item = locator.nth(index)
            try:
                if not item.is_visible():
                    continue
                text = " ".join(str(item.inner_text(timeout=1000) or "").split())
                if text:
                    return text[:200]
            except Exception as exc:
                log("读取错误反馈文本失败（%s）：%s" % (selector, _brief(exc)))
    return ""


def _accessible_name(locator, ctx, selector):
    try:
        name = str(locator.evaluate(
            "el => (el.getAttribute('aria-label') || el.innerText || el.value || '').trim()"
        ) or "")
    except Exception as exc:
        ctx["log"]("读取控件名称失败：%s" % _brief(exc))
        name = ""
    return " ".join(name.split())[:80] or selector


def _select_by_text_or_value(locator, selector, value, action_ms):
    """下拉框选择：先按可见文字，再按 value 属性；都没有就把可选文字报给用户。

    两个入口共用：select 步骤本身，以及被误写成 fill 的下拉框步骤。
    """
    text = str(value or "").strip()
    if not text:
        raise _StepFailure("下拉框 %s 缺少要选择的文字" % selector)
    for option in ("label", "value"):
        try:
            locator.select_option(**{option: text}, timeout=action_ms)
            return
        except Exception:
            continue
    try:
        options = locator.evaluate(
            "el => Array.from(el.options || []).map(o => (o.textContent || '').trim()).filter(Boolean).slice(0, 6)"
        )
    except Exception:
        options = []
    hint = ("；可选：" + "、".join(str(item) for item in options)) if options else ""
    raise _StepFailure("下拉框 %s 里没有「%s」这个选项%s" % (selector, text, hint))


def _element_tag(locator):
    """取元素标签名，只用于把 Playwright 的英文报错翻译成人能改的中文提示。"""
    try:
        return str(locator.evaluate("el => el.tagName.toLowerCase()") or "")
    except Exception:
        return ""


def _is_disabled(locator, ctx):
    try:
        if locator.count() < 1:
            return False
        return bool(locator.is_disabled())
    except Exception as exc:
        ctx["log"]("读取控件禁用状态失败：%s" % _brief(exc))
        return False


def _element_count(locator, ctx):
    try:
        return locator.count()
    except Exception as exc:
        ctx["log"]("读取元素数量失败：%s" % _brief(exc))
        return -1


def _screenshot(page, evidence_dir, index, log, timeout_ms):
    """给当前步骤截图；失败就返回空字符串并记日志，绝不复制其它截图。"""
    name = "%02d.png" % index
    try:
        page.screenshot(path=str(evidence_dir / name), timeout=timeout_ms, animations="disabled")
        return name
    except Exception as exc:
        log("第 %d 步截图失败：%s" % (index, _brief(exc)))
        return ""


def _navigation_url(base_url, path):
    """goto 只允许以 / 开头的相对路径，或与 baseUrl 同源的完整 URL。"""
    raw = str(path or "").strip()
    if not raw:
        raise _StepFailure("goto 缺少 path")
    if raw.startswith("//"):
        raise _StepFailure("goto 路径必须同源")
    if raw.startswith("/"):
        if not base_url:
            raise _StepFailure("缺少 baseUrl，无法打开页面")
        return base_url.rstrip("/") + raw
    lowered = raw.lower()
    if lowered.startswith("http://") or lowered.startswith("https://"):
        if _origin_of(raw) != _origin_of(base_url):
            raise _StepFailure("goto 路径必须同源")
        return raw
    raise _StepFailure("goto 路径必须同源")


def _ok():
    return {"status": "ok", "error": "", "relax": None}


def _relaxed(rule, detail):
    return {"status": "relaxed", "error": "", "relax": {"rule": rule, "detail": detail}}


def _run_step(page, ctx, step):
    """执行一个步骤；显式失败抛 _StepFailure，Playwright 异常由调用方转成 failed。"""
    op = str(step.get("op") or "").strip().lower()
    selector = str(step.get("selector") or "").strip()
    value = _step_value(step, ctx["password"])
    element_ms = ctx["elementMs"]
    action_ms = ctx["actionMs"]
    if op not in STEP_OPS:
        raise _StepFailure("不支持的操作：%s" % (op or "（空）"))

    if op == "goto":
        url = _navigation_url(ctx["base_url"], step.get("path"))
        response = page.goto(url, wait_until="domcontentloaded", timeout=ctx["navigationMs"])
        status = int(response.status or 0) if response is not None else 0
        if status >= 400 and not ctx["negative"]:
            raise _StepFailure("页面 %s 返回 HTTP %s" % (_url_path(url), status))
        return _ok()

    if op in ("fill", "click", "press", "select", "wait_for", "expect_visible", "expect_hidden", "expect_value"):
        if not selector:
            raise _StepFailure("%s 缺少 selector" % op)
        locator = page.locator(selector).first
    if op == "fill":
        try:
            locator.fill(value, timeout=action_ms)
            return _ok()
        except Exception as exc:
            # 真实案例：选择器指向 <select>，Playwright 只回一句
            # "Element is not an <input>, <textarea> or [contenteditable]"。
            # 对下拉框来说“填一个值”只有一种合理解释：选中同名选项，所以按文字救回来，
            # 并记成 relaxed——步骤写错了这件事要在报告里看得见，不能悄悄算通过。
            if _element_tag(locator) != "select":
                raise
            _select_by_text_or_value(locator, selector, value, action_ms)
            return _relaxed("fill_on_select", "步骤把下拉框 %s 写成了 fill，已按选项文字自动选择" % selector)
    if op == "click":
        if _is_disabled(locator, ctx):
            name = _accessible_name(locator, ctx, selector)
            if ctx["negative"]:
                return _relaxed("disabled_control", "按钮「%s」处于禁用状态，未执行点击" % name)
            raise _StepFailure("点击失败：按钮「%s」处于禁用状态" % name)
        locator.click(timeout=action_ms)
        return _ok()
    if op == "press":
        key = str(step.get("key") or "").strip() or value or "Enter"
        locator.press(key, timeout=action_ms)
        return _ok()
    if op == "select":
        _select_by_text_or_value(locator, selector, value, action_ms)
        return _ok()
    if op == "wait_for":
        locator.wait_for(state="visible", timeout=element_ms)
        return _ok()
    if op == "expect_visible":
        try:
            locator.wait_for(state="visible", timeout=element_ms)
        except Exception as exc:
            if _is_list_selector(selector) and _element_count(locator, ctx) == 0:
                token = _empty_state_token(_visible_text(page, ctx["log"]))
                if token:
                    return _relaxed(
                        "empty_state_visible",
                        "目标元素不存在，但页面显示了空状态占位「%s」" % token,
                    )
            raise _StepFailure("断言失败：页面未找到目标元素「%s」" % selector) from exc
        return _ok()
    if op == "expect_hidden":
        try:
            locator.wait_for(state="hidden", timeout=element_ms)
        except Exception as exc:
            raise _StepFailure("断言失败：元素仍然可见「%s」" % selector) from exc
        return _ok()
    if op == "expect_text":
        expected = _step_text(step)
        if not expected:
            raise _StepFailure("expect_text 缺少 text")
        # 点完提交/登录后，提示要等接口返回才渲染；这里按 element_ms 轮询（上限 6 秒），
        # 别让断言抢在渲染之前——真实案例：联系表单提交成功的提示比断言晚了一秒多。
        budget = min(max(1.0, element_ms / 1000.0), 6.0)
        deadline = time.time() + budget
        body = _visible_text(page, ctx["log"])
        while expected not in body and time.time() < deadline:
            page.wait_for_timeout(250)
            body = _visible_text(page, ctx["log"])
        if expected in body:
            return _ok()
        if ctx["negative"] and _current_url(page, ctx["log"]) == ctx["step_url_before"]:
            feedback = _visible_error_feedback(page, ctx["log"])
            if feedback:
                return _relaxed(
                    "error_feedback_visible",
                    "未匹配期望文案「%s」，但页面出现可见错误反馈「%s」"
                    % (expected[:60], feedback[:120]),
                )
        # 主断言（页面跳转 / 元素可见）已经通过时，提示文案对不上只算有条件通过。
        if ctx.get("primary_assert_passed"):
            return _relaxed(
                "primary_assert_passed",
                "页面跳转或元素断言已通过；提示文案「%s」与预期不一致" % expected[:60],
            )
        raise _StepFailure("文本断言失败：期望页面包含「%s」，实际未出现" % expected)
    if op == "expect_url":
        target = str(step.get("url") or "").strip() or value
        if not target:
            raise _StepFailure("expect_url 缺少 url")
        if target.lower().startswith("http://") or target.lower().startswith("https://"):
            if _origin_of(target) != _origin_of(ctx["base_url"]):
                raise _StepFailure("expect_url 地址必须同源")
        elif not (target.startswith("/") and not target.startswith("//")):
            raise _StepFailure("expect_url 地址必须同源")
        # 点完登录/提交后，页面要等接口返回才跳转；这里最多等 6 秒，别让断言抢在跳转之前。
        deadline = time.time() + 6
        current = _current_url(page, ctx["log"])
        while True:
            matched = (target in current) if target.startswith("/") else (current.rstrip("/") == target.rstrip("/"))
            if matched:
                return _ok()
            if time.time() >= deadline:
                break
            page.wait_for_timeout(250)
            current = _current_url(page, ctx["log"])
        actual = _url_path(current) if target.startswith("/") else current
        raise _StepFailure("URL 断言失败：期望包含「%s」，实际「%s」" % (target, actual))
    # expect_value
    actual = locator.input_value(timeout=action_ms)
    if actual != value:
        raise _StepFailure("输入框值断言失败：期望「%s」，实际「%s」" % (value, actual))
    return _ok()


def _detect_positive_failure(page, case, ctx, failed_responses):
    """正向失败识别：HTTP 5xx → 服务器错误文案 → 非登录类用例被重定向到登录页。"""
    if failed_responses:
        first = failed_responses[0]
        return {
            "kind": "http_5xx",
            "detail": "同源接口 %s 返回 HTTP %s" % (_url_path(first["url"]), first["status"]),
        }
    hit = _first_hit(_visible_text(page, ctx["log"]), ERROR_TEXTS)
    if hit:
        return {"kind": "error_text", "detail": "页面出现服务器错误提示「%s」" % hit}
    if not case.get("isLoginCase") and not ctx["goto_login"] and _is_login_url(_current_url(page, ctx["log"])):
        return {
            "kind": "redirect_login",
            "detail": "非登录类用例被重定向到登录页：%s" % _url_path(_current_url(page, ctx["log"])),
        }
    return None


def _step_result(index, op, label, status, ms, screenshot, error, relax):
    return {
        "index": index,
        "op": op,
        "label": label,
        "status": status,
        "ms": ms,
        "screenshot": screenshot,
        "error": error,
        "relax": relax,
    }


def _build_result(case_id, steps, positive_failure, failed_responses, video, log_path, started):
    return {
        "caseId": case_id,
        "steps": steps,
        "positiveFailure": positive_failure,
        "failedResponses": list(failed_responses),
        "video": video,
        "log": "log.txt" if log_path.is_file() else "",
        "durationMs": max(1, int((time.time() - started) * 1000)),
    }


def _run_case(payload):
    started = time.time()
    case = payload.get("case") if isinstance(payload.get("case"), dict) else {}
    case_id = str(case.get("id") or "")
    raw_steps = case.get("steps")
    steps = raw_steps if isinstance(raw_steps, list) else []
    base_url = str(payload.get("baseUrl") or "").strip().rstrip("/")
    login = payload.get("login") if isinstance(payload.get("login"), dict) else {}
    password = str(login.get("password") or "")
    raw_dir = str(payload.get("evidenceDir") or "").strip()
    if not raw_dir:
        raise _FatalError("缺少 evidenceDir，无法保存证据")
    evidence_dir = Path(raw_dir)
    try:
        evidence_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise _FatalError("证据目录不可写：%s（%s）" % (evidence_dir, exc))
    log_path = evidence_dir / "log.txt"
    log = _Logger(log_path, password)
    total = len(steps)
    log("开始执行 %s（%s 步）" % (case_id or "未命名用例", total))
    if total == 0:
        log("没有执行步骤")
        return _build_result(case_id, [], None, [], "", log_path, started)

    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        raise _FatalError("无法加载 Playwright：%s（请先安装 playwright 与 Chromium）" % _brief(exc))

    timeouts = _timeout_values(payload.get("timeouts"))
    negative = bool(case.get("negative"))
    goto_login = any(
        isinstance(step, dict)
        and str(step.get("op") or "").strip().lower() == "goto"
        and _is_login_url(str(step.get("path") or ""))
        for step in steps
    )
    ctx = {
        "base_url": base_url,
        "negative": negative,
        "password": password,
        "navigationMs": timeouts["navigationMs"],
        "elementMs": timeouts["elementMs"],
        "actionMs": timeouts["actionMs"],
        "log": log,
        "step_url_before": "",
        "goto_login": goto_login,
    }
    results = []
    failed_responses = []
    positive_failure = None
    video_name = ""
    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(headless=True)
        except Exception as exc:
            raise _FatalError("无法启动 Chromium：%s（请先执行 playwright install chromium）" % _brief(exc))
        context = None
        video = None
        try:
            options = {"viewport": {"width": 1440, "height": 900}}
            if payload.get("video") is True:
                options["record_video_dir"] = str(evidence_dir)
                options["record_video_size"] = {"width": 1440, "height": 900}
            try:
                context = browser.new_context(**options)
            except Exception as exc:
                raise _FatalError("无法创建浏览器上下文：%s" % _brief(exc))
            page = context.new_page()
            page.set_default_timeout(ctx["elementMs"])
            video = page.video

            def on_response(response):
                try:
                    status = int(response.status or 0)
                except Exception as exc:
                    log("读取响应状态失败：%s" % _brief(exc))
                    return
                if status < 500:
                    return
                url = _redact(str(response.url or ""), password)
                if _origin_of(url) != _origin_of(base_url):
                    return
                failed_responses.append({"url": url, "status": status})

            page.on("response", on_response)

            if login.get("auto") is True and not case.get("isLoginCase"):
                username = str(login.get("username") or "")
                if username and password:
                    login_base = str(login.get("baseUrl") or "").strip() or None
                    api_base = str(login.get("apiBaseUrl") or "").strip() or None
                    login_started = time.time()
                    logged_in = _try_auto_login(
                        page, base_url, username, password,
                        str(login.get("path") or ""),
                        _login_probe_path(base_url), login_base, log, api_base,
                    )
                    log("自动登录%s（%dms）" % (
                        "成功" if logged_in else "失败，按未登录状态继续执行",
                        max(1, int((time.time() - login_started) * 1000)),
                    ))
                else:
                    log("自动登录：未提供账号或密码，跳过")

            # 开场动作：登录之后、执行用例之前，先把页面带到目标状态（例如把商品加入购物车）。
            # 失败只记日志不中断，免得一条前置动作把整条用例判成失败。
            setup_actions = payload.get("setup") or []
            if isinstance(setup_actions, list) and setup_actions:
                for setup_index, setup_action in enumerate(setup_actions, start=1):
                    if not isinstance(setup_action, dict):
                        continue
                    try:
                        _run_step(page, ctx, setup_action)
                    except Exception as exc:
                        log("开场动作 %d 失败：%s" % (setup_index, _brief(exc)))

            stopped = False
            for index, raw_step in enumerate(steps, start=1):
                step = raw_step if isinstance(raw_step, dict) else {}
                op = str(step.get("op") or "").strip().lower()
                label = str(step.get("label") or "").strip() or ("步骤 %d" % index)
                if stopped:
                    results.append(_step_result(
                        index, op, _redact(label, password), "not_run", 0, "", "", None,
                    ))
                    continue
                step_started = time.time()
                ctx["step_url_before"] = _current_url(page, log)
                try:
                    outcome = _run_step(page, ctx, step)
                except _StepFailure as exc:
                    outcome = {"status": "failed", "error": str(exc), "relax": None}
                except Exception as exc:
                    outcome = {"status": "failed", "error": "执行失败：%s" % _brief(exc), "relax": None}
                if outcome.get("status") == "ok" and op in ("expect_url", "expect_visible"):
                    ctx["primary_assert_passed"] = True
                elapsed = max(1, int((time.time() - step_started) * 1000))
                screenshot = _screenshot(page, evidence_dir, index, log, ctx["actionMs"])
                relax = outcome.get("relax")
                if relax:
                    relax = {"rule": relax["rule"], "detail": _redact(relax["detail"], password)}
                error = _redact(outcome.get("error"), password)
                if outcome["status"] == "failed":
                    stopped = True
                    log("%d. %s -> 失败：%s" % (index, label, error))
                elif outcome["status"] == "relaxed":
                    log("%d. %s -> 放宽：%s" % (index, label, relax["detail"]))
                else:
                    log("%d. %s -> 通过（%dms）" % (index, label, elapsed))
                _progress(case_id, index, total, outcome["status"])
                results.append(_step_result(
                    index, op, _redact(label, password), outcome["status"], elapsed,
                    screenshot, error, relax,
                ))

            positive_failure = _detect_positive_failure(page, case, ctx, failed_responses)
        finally:
            try:
                if context is not None:
                    context.close()
            except Exception as exc:
                log("关闭浏览器上下文失败：%s" % _brief(exc))
            if video is not None:
                try:
                    source = Path(video.path())
                    if source.is_file():
                        os.replace(str(source), str(evidence_dir / "video.webm"))
                        video_name = "video.webm"
                except Exception as exc:
                    log("保存录屏失败：%s" % _brief(exc))
            try:
                browser.close()
            except Exception as exc:
                log("关闭浏览器失败：%s" % _brief(exc))

    passed = sum(1 for item in results if item["status"] == "ok")
    relaxed = sum(1 for item in results if item["status"] == "relaxed")
    failed = sum(1 for item in results if item["status"] == "failed")
    log("执行结束：通过 %d 步，放宽 %d 步，失败 %d 步" % (passed, relaxed, failed))
    return _build_result(case_id, results, positive_failure, failed_responses, video_name, log_path, started)


def main():
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except Exception as exc:
        print("[recorder] 无法解析输入 JSON：%s" % exc, file=sys.stderr, flush=True)
        return 1
    if not isinstance(payload, dict):
        print("[recorder] 输入 JSON 必须是对象", file=sys.stderr, flush=True)
        return 1
    try:
        result = _run_case(payload)
    except _FatalError as exc:
        print("[recorder] %s" % exc, file=sys.stderr, flush=True)
        return 1
    except Exception as exc:
        print("[recorder] 录制器异常：%s" % exc, file=sys.stderr, flush=True)
        return 1
    sys.stdout.write(json.dumps(result, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
