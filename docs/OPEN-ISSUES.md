# 待修问题（更新于 2026-12-10 下午）

来源：PRD 模式（项目 `p_aiw0sqcsi0`）多轮验证。

## 已完成

### ISSUE-2　goto 只允许当前页面路由　（已修，`80aa5f5`）
提示词改为「goto 可以使用项目已扫描的页面路由」，`runBatch` 传入路由表；
有步骤的用例从 42 条升到 44–45 条。

### ISSUE-1　断言照抄验收标准　（代码已改，但暴露下面的 ISSUE-4）
- `expect_text` 只允许页面固定文案；提示类必须 `expect_visible` 指向提示容器；
- 白名单无容器时返回 `unsupported`；
- 拦截英文原文与语义描述两种写法。
效果：英文原文断言归零（假断言堵住），但有 29 条用例因无容器可用而生成不了步骤。

## 已实现但未解决问题

### ISSUE-4　错误提示容器抓不到（A 方案已验证不可行）

**已实现**（`python/dom_probe.py`）：
- 元素收集新增 `errors` 类别（`[role=alert]`、`[data-test*=error]`、`[class*=error|invalid|toast|danger|message|help]`、`.alert`、`.invalid-feedback`）；
- 有输入框但没抓到提示容器时，先**空提交一次表单**再重抓，期望触发前端必填校验；
- 这些容器会进入选择器白名单，供 `expect_visible` 使用。

**实测结果（practicesoftwaretesting.com /auth）**：
- 抓到的 3 个对象全是 Angular 表单本身（`form[data-test=login-form]`、`input#email`、`app-password-input`），class 是 `ng-invalid` 状态类；
- **空提交后并没有渲染出任何错误提示节点**，放宽到 toast/danger/message/help 仍然抓不到。

**结论**：该站点的校验提示是提交时才动态生成、可能以 toast 呈现，静态+空提交的探测抓不到。
A 方案依赖站点渲染行为，不可靠。

## 建议的下一步（B 方案）

### ISSUE-4b　执行器支持「多选择器任一可见」

- 新操作或扩展 `expect_visible`：`selector` 允许写成候选数组，任一在页面上可见即通过；
- 候选来自通用提示容器清单（`[role=alert]`、`.alert`、`[class*=toast]`、`[data-test*=error]` 等），不要求探测时存在；
- 配合 `expect_text` 只查固定文案，提示类断言就有可落地的写法。

**验收**：登录页空提交后，`expect_visible` 对提示候选组能通过；不再出现「白名单中没有错误提示容器」。

## 未处理

### ISSUE-5　登录后没跳 /account（6 条 URL 断言失败）
`URL 断言失败：期望包含「/account」，实际「/auth/login」`；`review.run` 的 `auth` 字段为 null，登录结果没写进运行记录。
待查：项目里存的测试账号密码是否仍然有效。

### ISSUE-3　两套步骤共用一个 `steps.json`（不阻断）
PRD 用 `C-1001…` 独立号段，按 id 匹配不会串号。
