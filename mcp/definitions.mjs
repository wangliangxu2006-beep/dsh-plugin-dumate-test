// 9 个 MCP Tool 的名称、中文描述与严格 JSON Schema。
// Schema 与 server 侧参数校验保持一致：不声明多余字段，必填项写在 required 里。
const PROJECT_ID = {
  type: 'string',
  pattern: '^p_[a-z0-9]{10}$',
  description: '项目 ID，形如 p_ab12cd34ef；可先用 zhice_list_projects 查询。',
}

const PROJECT_ONLY = {
  type: 'object',
  properties: { projectId: PROJECT_ID },
  required: ['projectId'],
  additionalProperties: false,
}

const STATE_DIR_NOTE = '状态目录由 DUMATE_STATE_DIR 决定（默认 E:\\zhice-data）。'

export const TOOL_DEFINITIONS = [
  {
    name: 'zhice_list_projects',
    description: '列出智测工坊里所有已配置的测试项目，返回项目 ID、名称、当前出题模式（code=源码出题 / prd=需求出题）、各阶段状态与数据量。只读，不会改动任何项目。' + STATE_DIR_NOTE,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'zhice_get_project_summary',
    description: '获取指定项目的概况：页面数、用例数（含纳入评审数）、用例定稿版本、最近一次评审通过率、最近一次接口测试结果与报告文件的绝对路径。只读。',
    inputSchema: PROJECT_ONLY,
  },
  {
    name: 'zhice_scan_pages',
    description: '扫描被测系统的页面清单并写入项目。mode=code 时扫描本地源码的路由与页面组件；mode=prd 时用真实浏览器走查线上链接。省略 mode 时沿用项目当前模式。返回页面清单（id、name、route、controls）。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        mode: {
          type: 'string',
          enum: ['code', 'prd'],
          description: 'code=扫源码，prd=走查线上页面；省略则使用项目当前出题模式。',
        },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_probe_dom',
    description: '用真实 Chromium 打开项目里的指定路由（含自动登录与单页应用子路由探测），抓取每个路由当前真实存在的 DOM 选择器白名单。返回 whitelist、subRoutes、disabledSelectors，供后续写执行步骤使用。需要本机已准备运行环境。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        routes: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 300 },
          minItems: 1,
          maxItems: 20,
          description: '要探测的路由列表，例如 ["/orders", "/user"]。',
        },
      },
      required: ['projectId', 'routes'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_list_cases',
    description: '查询项目测试用例。支持按页面 pageId、优先级 priority 与「是否纳入评审」过滤；返回用例编号、标题、所属页面、优先级、步骤与预期。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        pageId: { type: 'string', minLength: 1, maxLength: 64, description: '只返回该页面下的用例，例如 pg_01。' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2'], description: '只返回该优先级的用例。' },
        onlyIncluded: { type: 'boolean', description: '为 true 时只返回已纳入评审（included=true）的用例。' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_run_review',
    description: '对指定 caseIds（或全部已纳入评审且已生成执行步骤的用例）启动真实 Chromium 评审执行并录屏。返回 runId、汇总（passed/conditional/failed/skipped/passRate）、失败用例的失败步骤与证据目录绝对路径。前置条件不满足（未定稿、无执行步骤、运行环境缺失、前端不可达）时返回中文错误。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        caseIds: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 64 },
          maxItems: 200,
          description: '要执行的用例编号；省略时执行全部已纳入评审的用例。',
        },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_scan_and_run_apis',
    description: '扫描后端源码里的接口定义并（默认）对只读接口做探活。只执行 GET/HEAD 等安全方法，写请求一律只统计不发送，DELETE 永远不会发出。runReadonly=false 时只扫描不请求。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        runReadonly: {
          type: 'boolean',
          description: '默认 true：扫描后执行只读接口探活；false：只扫描接口清单。',
        },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_build_report',
    description: '基于最近一次评审运行生成单文件离线 HTML 报告，返回报告绝对路径与核心摘要（通过率、失败数、门禁结论）。withAi=true 时会尝试调用本地配置的模型做结论分析，没有可用模型时自动跳过并说明原因，不影响报告生成。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        withAi: { type: 'boolean', description: '默认 false：只做规则结论；true 时额外尝试模型分析。' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'zhice_push_gitee',
    description: '把结果推送到研发平台（外部写入）。kind=test_cases 把用例推送或覆盖到 Gitee 企业版测试用例库（按标题同名覆盖，含结构化 case_steps）；kind=defect 把失败用例推送为 Gitee/GitHub/GitLab 缺陷 Issue。必须传 confirm=true 才会真正调用外部接口；confirm=false 只返回待推送预览清单。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: PROJECT_ID,
        kind: { type: 'string', enum: ['test_cases', 'defect'], description: 'test_cases=推送到测试用例库；defect=创建缺陷 Issue。' },
        caseIds: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 64 },
          maxItems: 200,
          description: 'kind=test_cases 时要推送的用例编号；省略时推送全部已纳入评审的用例。',
        },
        runId: { type: 'string', minLength: 1, maxLength: 64, description: 'kind=defect 时指定评审运行编号；省略时取最近一次运行。' },
        caseId: { type: 'string', minLength: 1, maxLength: 64, description: 'kind=defect 时指定用例编号；省略时取该运行里第一条失败用例。' },
        targetUrl: { type: 'string', minLength: 1, maxLength: 500, description: 'kind=test_cases 时的 Gitee 企业版测试用例页网址；省略时使用设置里的值。' },
        confirm: { type: 'boolean', description: '必须为 true 才执行真实写入；false 只返回预览。' },
      },
      required: ['projectId', 'kind', 'confirm'],
      additionalProperties: false,
    },
  },
]

/** 工具名集合，供调用分发与测试断言使用。 */
export const TOOL_NAMES = TOOL_DEFINITIONS.map(item => item.name)
