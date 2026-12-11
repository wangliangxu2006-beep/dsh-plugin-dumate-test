"""站点走查：从首页按链接扩展，产出页面清单（路由 / 标题 / 可填控件数）。

用法：stdin 传 {"baseUrl": "...", "maxPages": 20, "maxDepth": 2}，stdout 输出 JSON。
约束：
- 只跟同源链接，跳过锚点/查询串/登出/删除这类危险入口；
- 限量（默认 20 页）限深（默认 2），避免把整站爬一遍；
- 识别不到任何页面时返回空数组并说明原因，绝不编造页面。
"""
import json
import sys
from urllib.parse import urlparse

COLLECT_JS = r"""
() => {
  const visible = (el) => {
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  };
  const links = [];
  document.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) return;
    if (!visible(a)) return;
    links.push(href);
  });
  const count = (sel) => Array.from(document.querySelectorAll(sel)).filter(visible).length;
  return {
    title: (document.title || '').trim(),
    links,
    inputs: count('input:not([type=hidden]), textarea'),
    selects: count('select'),
    buttons: count('button, input[type=submit]'),
  };
}
"""

SKIP_HINTS = ('logout', 'signout', 'sign-out', 'delete', 'remove', 'cart/delete')


def normalize(href, origin):
    raw = str(href or '').strip()
    if not raw:
        return ''
    if raw.startswith('http://') or raw.startswith('https://'):
        parsed = urlparse(raw)
        if '%s://%s' % (parsed.scheme, parsed.netloc) != origin:
            return ''
        raw = parsed.path or '/'
    if not raw.startswith('/'):
        return ''
    path = raw.split('?', 1)[0].split('#', 1)[0]
    lowered = path.lower()
    if any(hint in lowered for hint in SKIP_HINTS):
        return ''
    return path.rstrip('/') or '/'


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': 'bad_payload: %s' % exc}))
        return
    base_url = str(payload.get('baseUrl') or '').strip().rstrip('/')
    if not base_url:
        print(json.dumps({'ok': False, 'error': '缺少 baseUrl'}))
        return
    parsed = urlparse(base_url)
    origin = '%s://%s' % (parsed.scheme, parsed.netloc)
    max_pages = max(1, min(50, int(payload.get('maxPages') or 20)))
    max_depth = max(0, min(3, int(payload.get('maxDepth') or 2)))

    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': 'playwright 不可用：%s' % exc}))
        return

    pages = []
    seen = set()
    queue = [('/', 0)]
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True)
        page = browser.new_page()
        try:
            while queue and len(pages) < max_pages:
                route, depth = queue.pop(0)
                if route in seen:
                    continue
                seen.add(route)
                try:
                    response = page.goto(origin + route, wait_until='domcontentloaded', timeout=20000)
                    page.wait_for_timeout(400)
                    if response is not None and int(response.status or 0) >= 400:
                        continue
                    info = page.evaluate(COLLECT_JS) or {}
                except Exception:
                    continue
                title = str(info.get('title') or '').strip()
                pages.append({
                    'route': route,
                    'title': title,
                    'inputs': int(info.get('inputs') or 0),
                    'selects': int(info.get('selects') or 0),
                    'buttons': int(info.get('buttons') or 0),
                    'depth': depth,
                })
                if depth >= max_depth:
                    continue
                for href in info.get('links') or []:
                    sub = normalize(href, origin)
                    if sub and sub not in seen and len(queue) < max_pages * 4:
                        queue.append((sub, depth + 1))
        finally:
            browser.close()

    print(json.dumps({'ok': True, 'pages': pages}, ensure_ascii=False))


if __name__ == '__main__':
    main()
