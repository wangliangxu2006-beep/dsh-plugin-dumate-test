import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const DEFAULT_API_BASE = 'https://api.gitee.com/enterprises'

function configFilePath(projectDirectory) {
  return join(projectDirectory, 'runs', 'workbench-jobs', 'gitee-config.json')
}

export function maskGiteeToken(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (trimmed.length <= 8) return '****'
  return trimmed.slice(0, 4) + '••••' + trimmed.slice(-4)
}

export function parseGiteeProjectUrl(rawUrl) {
  const text = String(rawUrl || '').trim()
  if (!text) return { valid: false, error: '请输入 Gitee 项目测试用例页面的网址。' }
  let parsed
  try {
    parsed = new URL(text.includes('://') ? text : 'https://' + text)
  } catch {
    return { valid: false, error: 'Gitee 网址格式不正确，请复制浏览器地址栏中的完整网址。' }
  }
  const segments = parsed.pathname.split('/').map(s => s.trim()).filter(Boolean)
  // Support URLs like:
  // https://edu.gitee.com/dalian-neusoft-information/projects/906742/tests/test_cases
  // https://e.gitee.com/ent-path/projects/123456/...
  const projIdx = segments.findIndex(s => s === 'projects' || s === 'programs')
  if (projIdx >= 1 && segments[projIdx + 1] && /^\d+$/.test(segments[projIdx + 1])) {
    const enterprisePath = segments[projIdx - 1]
    const programId = Number.parseInt(segments[projIdx + 1], 10)
    const cleanWebUrl = `${parsed.origin}/${enterprisePath}/projects/${programId}/tests/test_cases`
    return {
      valid: true,
      webOrigin: parsed.origin,
      enterprisePath,
      programId,
      cleanWebUrl,
    }
  }
  return {
    valid: false,
    error: '未能从网址中识别出企业路径与项目编号（格式示例：https://edu.gitee.com/企业名/projects/906742/tests/test_cases）。',
  }
}

export async function readGiteeConfig(projectDirectory) {
  const path = configFilePath(projectDirectory)
  try {
    const data = JSON.parse(await readFile(path, 'utf8'))
    return {
      projectUrl: typeof data?.projectUrl === 'string' ? data.projectUrl.trim() : '',
      accessToken: typeof data?.accessToken === 'string' ? data.accessToken.trim() : '',
      apiBase: typeof data?.apiBase === 'string' && data.apiBase.trim() ? data.apiBase.trim() : DEFAULT_API_BASE,
      enterpriseId: Number.isInteger(data?.enterpriseId) && data.enterpriseId > 0 ? data.enterpriseId : 0,
      enterpriseName: typeof data?.enterpriseName === 'string' ? data.enterpriseName : '',
      updatedAt: data?.updatedAt || '',
    }
  } catch (err) {
    if (err.code === 'ENOENT') {
      return {
        projectUrl: '',
        accessToken: '',
        apiBase: DEFAULT_API_BASE,
        enterpriseId: 0,
        enterpriseName: '',
        updatedAt: '',
      }
    }
    throw err
  }
}

export async function getGiteeConfigForClient(projectDirectory) {
  const cfg = await readGiteeConfig(projectDirectory)
  const parsed = cfg.projectUrl ? parseGiteeProjectUrl(cfg.projectUrl) : { valid: false }
  return {
    projectUrl: cfg.projectUrl,
    hasToken: Boolean(cfg.accessToken),
    maskedToken: maskGiteeToken(cfg.accessToken),
    apiBase: cfg.apiBase || DEFAULT_API_BASE,
    enterpriseId: cfg.enterpriseId || 0,
    enterpriseName: cfg.enterpriseName || '',
    enterprisePath: parsed.valid ? parsed.enterprisePath : '',
    programId: parsed.valid ? parsed.programId : 0,
    cleanWebUrl: parsed.valid ? parsed.cleanWebUrl : '',
    configured: Boolean(cfg.accessToken && parsed.valid),
    updatedAt: cfg.updatedAt,
  }
}

export async function saveGiteeConfig(projectDirectory, input = {}) {
  const current = await readGiteeConfig(projectDirectory)
  const nextUrl = typeof input.projectUrl === 'string' ? input.projectUrl.trim() : current.projectUrl
  const parsed = parseGiteeProjectUrl(nextUrl)
  if (!parsed.valid) {
    throw new Error(parsed.error)
  }
  let nextToken = current.accessToken
  if (typeof input.accessToken === 'string') {
    const raw = input.accessToken.trim()
    if (raw && !raw.includes('••••') && raw !== '****') {
      nextToken = raw
    }
  }
  if (!nextToken) {
    throw new Error('请填写 Gitee 私人令牌（Access Token）。')
  }
  const nextApiBase = typeof input.apiBase === 'string' && input.apiBase.trim()
    ? input.apiBase.trim().replace(/\/+$/, '')
    : (current.apiBase || DEFAULT_API_BASE)
  const nextEntId = Number.isInteger(Number(input.enterpriseId)) && Number(input.enterpriseId) > 0
    ? Number(input.enterpriseId)
    : (parsed.enterprisePath === parseGiteeProjectUrl(current.projectUrl).enterprisePath ? current.enterpriseId : 0)

  const record = {
    projectUrl: parsed.cleanWebUrl,
    accessToken: nextToken,
    apiBase: nextApiBase,
    enterpriseId: nextEntId,
    enterpriseName: current.enterpriseName || '',
    updatedAt: new Date().toISOString(),
  }
  const path = configFilePath(projectDirectory)
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, JSON.stringify(record, null, 2), 'utf8')
  await rename(temp, path)
  return getGiteeConfigForClient(projectDirectory)
}

async function giteeRequest(apiBase, urlPath, { method = 'GET', token, query, body, fetchImpl = fetch } = {}) {
  const base = (apiBase || DEFAULT_API_BASE).replace(/\/+$/, '')
  const url = new URL(base + urlPath)
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }
  }
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'mcp-gitee-ent 0.3.0 Go/windows/amd64/go1.23.0',
  }
  if (token.includes('=') && token.includes(';')) {
    headers.Cookie = token
  } else {
    headers.Authorization = `Bearer ${token}`
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
  }
  const response = await fetchImpl(url.toString(), {
    method,
    headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch {}
  if (!response.ok) {
    const msg = data?.message || data?.error || text.slice(0, 300) || ('HTTP ' + response.status)
    const isAppTypeError = String(msg).includes('应用类型不符合此次授权')
    const error = new Error(
      isAppTypeError
        ? '您当前填写的是普通开源仓库私人令牌，Gitee 企业版接口要求使用【企业版 MCP 专属令牌】。请前往 https://gitee.com/profile/mcp_gitee_ent_access_tokens 生成令牌后填入！'
        : 'Gitee 接口返回错误 (HTTP ' + response.status + ')：' + msg
    )
    error.status = response.status
    error.responseBody = data ?? text
    throw error
  }
  return data
}

async function resolveEnterprise(apiBase, token, enterprisePath, cachedEnterpriseId = 0, fetchImpl = fetch) {
  const listData = await giteeRequest(apiBase, '/list', {
    method: 'GET',
    token,
    query: { per_page: 100 },
    fetchImpl,
  })
  const list = Array.isArray(listData?.data) ? listData.data : (Array.isArray(listData) ? listData : [])
  const lower = String(enterprisePath || '').toLowerCase()
  const matched = list.find(item => String(item?.path || '').toLowerCase() === lower)
    || (cachedEnterpriseId > 0 ? list.find(item => Number(item?.id) === cachedEnterpriseId) : null)
    || (list.length === 1 ? list[0] : null)
  if (!matched && !cachedEnterpriseId) {
    const available = list.map(i => `${i.name}(${i.path})`).join('、') || '无'
    throw new Error(`未在当前令牌账号下找到企业「${enterprisePath}」（当前账号可见企业：${available}）。请确认令牌具备 enterprises 权限。`)
  }
  return {
    id: Number(matched?.id || cachedEnterpriseId),
    name: matched?.name || enterprisePath,
    path: matched?.path || enterprisePath,
  }
}

export async function testGiteeConnection(projectDirectory, input = {}, fetchImpl = fetch) {
  const saved = await readGiteeConfig(projectDirectory)
  const projectUrl = typeof input.projectUrl === 'string' && input.projectUrl.trim() ? input.projectUrl.trim() : saved.projectUrl
  const parsed = parseGiteeProjectUrl(projectUrl)
  if (!parsed.valid) return { ok: false, error: parsed.error }

  let token = saved.accessToken
  if (typeof input.accessToken === 'string') {
    const raw = input.accessToken.trim()
    if (raw && !raw.includes('••••') && raw !== '****') token = raw
  }
  if (!token) return { ok: false, error: '请先填写 Gitee 私人令牌（Access Token）。' }

  const apiBase = (typeof input.apiBase === 'string' && input.apiBase.trim()) ? input.apiBase.trim() : (saved.apiBase || DEFAULT_API_BASE)
  try {
    const ent = await resolveEnterprise(apiBase, token, parsed.enterprisePath, saved.enterpriseId, fetchImpl)
    const treeData = await giteeRequest(apiBase, `/${ent.id}/case_modules/as_tree`, {
      method: 'GET',
      token,
      query: { program_id: parsed.programId },
      fetchImpl,
    })
    const treeList = Array.isArray(treeData?.data) ? treeData.data : (Array.isArray(treeData) ? treeData : [])
    // Save resolved enterpriseId & config automatically on successful test
    await saveGiteeConfig(projectDirectory, {
      projectUrl: parsed.cleanWebUrl,
      accessToken: token,
      apiBase,
      enterpriseId: ent.id,
    })
    return {
      ok: true,
      enterpriseId: ent.id,
      enterpriseName: ent.name,
      enterprisePath: ent.path,
      programId: parsed.programId,
      cleanWebUrl: parsed.cleanWebUrl,
      moduleCount: treeList.length,
      moduleNames: treeList.map(m => m?.name).filter(Boolean).slice(0, 12),
    }
  } catch (err) {
    return { ok: false, error: err.message || '连接 Gitee 失败，请检查网址与私人令牌权限。' }
  }
}

function cleanJargon(text, isUi = true) {
  let val = String(text ?? '').trim()
  if (!val || !isUi) return val
  val = val.replace(/接口返回\s*code\s*为\s*200\s*时[，,]?\s*/gi, '等待处理完成后，')
  val = val.replace(/状态码\s*\d{3}/g, '页面提示')
  val = val.replace(/[；;，,]\s*验收要求原文[:：][^；;\n]*/g, '')
  val = val.replace(/结合源码真实控件的测试要点[:：]\s*/g, '')
  val = val.replace(/依据\s*[A-Za-z0-9_./-]+\.(?:vue|tsx?|jsx?|html|svelte)\s*第?\s*\d+\s*行[^，,；;。]*[，,；;]?\s*/gi, '')
  val = val.replace(/按?源码第?\s*\d+\s*行(?:条件)?/g, '')
  val = val.replace(/[（(]\s*(?:compact\s*模式|aria-[a-z-]+[^）)]*|route\s*与\s*query[^）)]*|[a-zA-Z_][a-zA-Z0-9_.]*\s*(?:===?|!==?|=)\s*[^）)]*)\s*[）)]/gi, '')
  val = val.replace(/[，,]\s*子组件以\s*compact\s*模式渲染/gi, '')
  val = val.replace(/[；;，,]?\s*(?:监控页|当前页面)?以\s*compact\s*模式(?:传入|渲染)[，,]?\s*/gi, '')
  val = val.replace(/[；;，,]?\s*compact\s*(?:为\s*true|模式下?|文案)/gi, '')
  val = val.replace(/\b(?:v-if|v-else-if|v-show|v-model|:disabled|@click)\s*=\s*"[^"]*"/gi, '')
  val = val.replace(/\b(?:v-if|v-model|:disabled)\s*=\s*[^\s，,；;。]+/gi, '')
  val = val.replace(/\bv-if\b\s*/gi, '')
  val = val.replace(/\b(?:aria-label|aria-live)\s*=\s*[a-zA-Z0-9_-]+/gi, '')
  val = val.replace(/[（(]\s*\/[a-zA-Z0-9_:/-]+\s*[）)]/g, '')
  val = val.replace(/(?<![A-Za-z0-9_.])\/(?:[a-zA-Z][a-zA-Z0-9_-]*)(?:\/[a-zA-Z0-9_:-]+)*/g, '')
  val = val.replace(/「[“"]([^”"]+)[”"]按钮」/g, '「$1」按钮')
  val = val.replace(/「[“"]([^”"]+)[”"]输入框」/g, '「$1」输入框')
  val = val.replace(/「[“"]([^”"]+)[”"]」/g, '「$1」')
  val = val.replace(/\s+([，,。；;])/g, '$1')
  val = val.replace(/[，,]{2,}/g, '，')
  val = val.replace(/[；;]{2,}/g, '；')
  val = val.replace(/｜\s*[，,；;]/g, '｜ ')
  val = val.replace(/\s{2,}/g, ' ')
  return val.replace(/^[ ，,；;]+|[ ，,；;]+$/g, '')
}

function deriveStepExpectation(op, primaryExp, isLast = false) {
  if (isLast) return primaryExp
  const mFill = op.match(/^在「(.+?)」(?:输入|填写)「(.*)」$/)
  if (mFill) return mFill[2] ? `「${mFill[1]}」正常显示所填内容「${mFill[2]}」` : `「${mFill[1]}」保持为空`
  const mEmpty = op.match(/^(?:将|清空)「(.+?)」/)
  if (mEmpty) return `「${mEmpty[1]}」内容已清空，当前处于空值状态`
  const mPress = op.match(/^在「(.+?)」按下「(.+?)」$/)
  if (mPress) return `在「${mPress[1]}」触发「${mPress[2]}」按键响应`
  const mSel = op.match(/^在「(.+?)」(?:选择|上传)「(.+?)」$/)
  if (mSel) return `「${mSel[1]}」已选定「${mSel[2]}」`
  const targetMatch = op.match(/「(.+)」/)
  const ctrl = targetMatch ? `「${targetMatch[1]}」` : '目标控件'
  if (op.startsWith('取消勾选')) return `${ctrl}切换为未勾选状态`
  if (op.startsWith('勾选')) return `${ctrl}切换为已勾选状态`
  if (op.startsWith('查看')) return `${ctrl}正常显示，当前状态清晰可见`
  if (op.startsWith('核对')) return `${ctrl}展示状态清晰可辨`
  if (op.startsWith('点击')) return `${ctrl}正常响应点击操作`
  return `${ctrl}正常响应当前操作`
}

function buildGiteeApiCasePayload(item, pathsMap, number) {
  const isUi = item?.testLayer !== 'api'
  const rawStepsOrig = (item?.steps || []).map(s => String(s ?? '').trim()).filter(Boolean)
  const hasLeadingOpen = Boolean(isUi && rawStepsOrig.length > 0 && /^打开.+[（(]\//.test(rawStepsOrig[0]))
  let stepsList = rawStepsOrig.filter(s => !(isUi && /^打开.+[（(]\//.test(s))).map(s => cleanJargon(s, isUi)).filter(Boolean)
  const title = cleanJargon(item?.title || '', isUi)
  const area = cleanJargon(item?.area || '当前功能区', isUi)
  const feature = cleanJargon(item?.feature || pathsMap.get(item?.pathId) || title || '目标功能', isUi)
  const bigModule = cleanJargon(item?.page?.title || '', isUi) || feature || pathsMap.get(item?.pathId) || item?.pathId || '默认模块'

  const combined = `${title} ${feature}`
  const stripped = combined.replace(/输入框(?:内容)?(?:被|自动)?清空|清空输入框/g, '')
  const isEmptyInput = /空输入|为空时|输入框为空|未输入|仅输入空格|纯空白|纯空格|空值|留空/.test(stripped)
  const isErrorCase = /调用失败|网络异常|异常反馈|失败提示|请求异常|服务不可用|报错/.test(stripped)
  const isBoundary = /边界|上限|下限|最大|最小|超长|字数|超出范围/.test(stripped)
  const isNegative = isEmptyInput || isErrorCase || isBoundary || /不合法|非法|拒绝|禁止|无权限|未登录|取消|被拦下|重复/.test(stripped)

  if (!stepsList.length) {
    stepsList = [`查看「${area}」中「${feature}」的展示状态与内容`]
  }

  const rawAssertions = (item?.assertions || []).filter(a => a && cleanJargon(a.expected, isUi))
  let rawExpected = [...new Set(rawAssertions.map(a => cleanJargon(a.expected, isUi)))]
  if (isEmptyInput) {
    const filtered = rawExpected.filter(e => !((e.includes('用户消息显示在聊天区') || e.includes('出现该问题的用户消息')) && !e.includes('不') && !e.includes('无')))
    rawExpected = filtered.length ? filtered : [`不提交空值操作，「${area}」保持原有记录与状态不变`]
  }
  const primaryExp = rawExpected.length ? rawExpected.join('；') : `「${area}」按预期响应“${title || feature}”`

  const byStep = new Map()
  const offset = hasLeadingOpen ? 1 : 0
  for (const check of rawAssertions) {
    let expText = cleanJargon(check.expected, isUi)
    if (isEmptyInput && (expText.includes('用户消息显示在聊天区') || expText.includes('出现该问题的用户消息')) && !expText.includes('不') && !expText.includes('无')) {
      expText = primaryExp
    }
    if (Number.isInteger(check.step)) {
      const adj = Math.max(0, Math.min(stepsList.length - 1, check.step - 1 - offset))
      if (!byStep.has(adj)) byStep.set(adj, [])
      const arr = byStep.get(adj)
      if (!arr.includes(expText)) arr.push(expText)
    }
  }

  let expList = []
  if (rawExpected.length === stepsList.length) {
    expList = [...rawExpected]
  } else {
    let primaryPlaced = byStep.size > 0
    expList = stepsList.map((op, idx) => {
      if (byStep.has(idx)) return byStep.get(idx).join('；')
      if (idx === stepsList.length - 1 && !primaryPlaced) {
        primaryPlaced = true
        return primaryExp
      }
      return deriveStepExpectation(op, primaryExp, idx === stepsList.length - 1)
    })
    if (!expList.join('；').includes(primaryExp)) {
      expList[expList.length - 1] = primaryExp
    }
  }
  if (expList.length > 1) {
    const finalExp = expList[expList.length - 1]
    for (let idx = 0; idx < expList.length - 1; idx++) {
      const cur = expList[idx]
      if (cur === finalExp || (cur && finalExp.includes(cur) && cur.length >= 6)) {
        expList[idx] = deriveStepExpectation(stepsList[idx], finalExp, false)
      }
    }
  }

  const priorityStr = ['P0', 'P1', 'P2', 'P3', 'P4'].includes(String(item?.priority || '').toUpperCase())
    ? String(item.priority).toUpperCase()
    : ((isNegative || /回车|Enter/.test(title)) ? 'P1' : 'P0')
  const priorityNum = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4 }[priorityStr] ?? 0

  let remark = cleanJargon(item?.remark || '', isUi)
  if (!remark) {
    let method = '场景法 + 有效等价类'
    if (isBoundary) method = '边界值分析法'
    else if (isEmptyInput) method = '等价类划分（无效等价类）'
    else if (isErrorCase) method = '场景法（异常分支）'
    else if (/未登录|已登录|权限|组合/.test(combined)) method = '决策表法'
    const subLabel = feature && feature !== bigModule ? `子功能：${feature}` : `功能区：${area}`
    remark = `方法：${method} ｜ ${subLabel}`
  }

  const rawPre = (item?.preconditions || []).map(p => cleanJargon(p, isUi)).filter(Boolean)
  const prevNum = String(Math.max(1, number - 1)).padStart(2, '0')
  let precondition = ''
  if (rawPre.length && !rawPre.every(p => p.includes('测试环境已准备') || p.includes('可正常访问'))) {
    precondition = rawPre.map(p => p.replace(/^\d+[.、]\s*/, '')).join('；')
  } else if (number === 1) {
    precondition = `浏览器已打开并进入「${bigModule}」页面，页面各区域已完成初始加载。`
  } else {
    precondition = `接着第 ${prevNum} 条，停在「${bigModule}」页面，「${area}」处于正常可交互状态。`
  }

  const displayTitle = /^\d+/.test(title) ? title : `${String(number).padStart(2, '0')} ${title}`
  const caseSteps = stepsList.map((desc, idx) => ({
    description: desc,
    expected_result: expList[idx] || primaryExp,
  }))

  return {
    bigModule,
    title: displayTitle,
    precondition,
    case_type: 2, // 2 = 功能测试
    priority: priorityNum,
    remark,
    case_steps: caseSteps,
  }
}

export async function pushCasesToGitee(projectDirectory, {
  cases = [],
  analysis = null,
  pathIds = [],
  customModuleName = '',
  moduleNameMap = null,
  projectUrl = '',
  accessToken = '',
} = {}, fetchImpl = fetch) {
  const saved = await readGiteeConfig(projectDirectory)
  const targetUrl = (typeof projectUrl === 'string' && projectUrl.trim()) ? projectUrl.trim() : saved.projectUrl
  const parsed = parseGiteeProjectUrl(targetUrl)
  if (!parsed.valid) throw new Error(parsed.error)

  let token = saved.accessToken
  if (typeof accessToken === 'string') {
    const raw = accessToken.trim()
    if (raw && !raw.includes('••••') && raw !== '****') token = raw
  }
  if (!token) throw new Error('尚未配置 Gitee 私人令牌（Access Token），请先在导出弹窗中保存配置。')

  const apiBase = saved.apiBase || DEFAULT_API_BASE
  const filterSet = Array.isArray(pathIds) && pathIds.length > 0 ? new Set(pathIds) : null
  const filteredCases = filterSet ? cases.filter(c => filterSet.has(c.pathId)) : cases
  if (!filteredCases.length) throw new Error('当前没有可上传的测试用例。')

  const ent = await resolveEnterprise(apiBase, token, parsed.enterprisePath, saved.enterpriseId, fetchImpl)
  await saveGiteeConfig(projectDirectory, {
    projectUrl: parsed.cleanWebUrl,
    accessToken: token,
    apiBase,
    enterpriseId: ent.id,
  })

  // Fetch existing modules tree
  const treeData = await giteeRequest(apiBase, `/${ent.id}/case_modules/as_tree`, {
    method: 'GET',
    token,
    query: { program_id: parsed.programId },
    fetchImpl,
  })
  const treeList = Array.isArray(treeData?.data) ? treeData.data : (Array.isArray(treeData) ? treeData : [])
  const moduleByName = new Map()
  function collectModules(nodes) {
    for (const node of nodes || []) {
      if (node?.name && node?.id) moduleByName.set(String(node.name).trim(), Number(node.id))
      if (Array.isArray(node?.children)) collectModules(node.children)
    }
  }
  collectModules(treeList)

  const pathsMap = new Map((analysis?.paths || []).map(p => [p.id, p.name]))
  const cleanedGlobalOverride = (typeof customModuleName === 'string' && customModuleName.trim())
    ? customModuleName.trim().replace(/\.(xlsx|csv)$/i, '')
    : ''
  const customMap = (moduleNameMap && typeof moduleNameMap === 'object') ? moduleNameMap : {}

  const moduleCounters = new Map()
  let createdCount = 0
  const createdModules = []
  const usedModules = new Set()
  const errors = []

  for (const item of filteredCases) {
    const defaultMod = cleanJargon(item?.page?.title || '') || pathsMap.get(item?.pathId) || '默认模块'
    const mappedMod = typeof customMap[defaultMod] === 'string' && customMap[defaultMod].trim()
      ? customMap[defaultMod].trim().replace(/\.(xlsx|csv)$/i, '')
      : ''
    const rawMod = cleanedGlobalOverride || mappedMod || defaultMod
    const num = (moduleCounters.get(rawMod) || 0) + 1
    moduleCounters.set(rawMod, num)
    const built = buildGiteeApiCasePayload(item, pathsMap, num)
    const modName = cleanedGlobalOverride || mappedMod || built.bigModule
    usedModules.add(modName)

    let moduleId = moduleByName.get(modName)
    if (!moduleId) {
      const createdMod = await giteeRequest(apiBase, `/${ent.id}/case_modules`, {
        method: 'POST',
        token,
        body: { program_id: parsed.programId, name: modName },
        fetchImpl,
      })
      moduleId = Number(createdMod?.id || createdMod?.data?.id)
      if (!moduleId) {
        throw new Error(`在 Gitee 项目 #${parsed.programId} 下创建功能模块「${modName}」失败。`)
      }
      moduleByName.set(modName, moduleId)
      createdModules.push(modName)
    }

    try {
      await giteeRequest(apiBase, `/${ent.id}/test_cases`, {
        method: 'POST',
        token,
        body: {
          program_id: parsed.programId,
          module_id: moduleId,
          title: built.title,
          precondition: built.precondition,
          case_type: built.case_type,
          priority: built.priority,
          remark: built.remark,
          case_steps: built.case_steps,
        },
        fetchImpl,
      })
      createdCount += 1
    } catch (err) {
      errors.push(`${built.title}：${err.message}`)
    }
  }

  return {
    ok: createdCount > 0,
    createdCount,
    totalCount: filteredCases.length,
    enterpriseName: ent.name,
    programId: parsed.programId,
    targetUrl: parsed.cleanWebUrl,
    createdModules,
    targetModules: [...usedModules],
    errors: errors.slice(0, 5),
  }
}

/**
 * 用与推用例完全相同的 Gitee 企业版 V8 鉴权方式创建缺陷（Issue）。
 * 兼容企业版 MCP 专属令牌（Bearer / Cookie），并携带 program_id / project_id / issue_type。
 * 失败时返回真实 HTTP 状态与接口返回信息，便于用户定位权限问题。
 */
export async function createGiteeEnterpriseIssue(projectDirectory, options = {}, fetchImpl = fetch) {
  const opts = options || {}
  const cleanTitle = String(opts.title || '').trim()
  if (!cleanTitle) return { ok: false, status: 0, error: '缺陷标题不能为空。' }
  const saved = await readGiteeConfig(projectDirectory)
  const targetUrl = (typeof opts.projectUrl === 'string' && opts.projectUrl.trim()) ? opts.projectUrl.trim() : saved.projectUrl
  const parsed = parseGiteeProjectUrl(targetUrl)
  if (!parsed.valid) return { ok: false, status: 0, error: parsed.error }
  let token = saved.accessToken
  if (typeof opts.accessToken === 'string') {
    const raw = opts.accessToken.trim()
    if (raw && !raw.includes('••••') && raw !== '****') token = raw
  }
  if (!token) return { ok: false, status: 0, error: '尚未配置 Gitee 企业版令牌（Access Token）。请先在 ⚙ 模型与设置 → Gitee 中填写企业版 MCP 专属令牌。' }
  const apiBase = saved.apiBase || DEFAULT_API_BASE
  try {
    const ent = await resolveEnterprise(apiBase, token, parsed.enterprisePath, saved.enterpriseId, fetchImpl)
    await saveGiteeConfig(projectDirectory, {
      projectUrl: parsed.cleanWebUrl,
      accessToken: token,
      apiBase,
      enterpriseId: ent.id,
    })
    const payload = {
      program_id: parsed.programId,
      project_id: parsed.programId,
      title: cleanTitle,
      description: String(opts.description || ''),
      issue_type: String(opts.issueType || 'bug'),
    }
    const data = await giteeRequest(apiBase, '/' + ent.id + '/issues', {
      method: 'POST',
      token: token,
      body: payload,
      fetchImpl: fetchImpl,
    })
    const issue = (data && typeof data.data === 'object' && data.data) ? data.data : (data || {})
    const issueNumber = issue.number !== undefined ? issue.number : (issue.ident !== undefined ? issue.ident : (issue.id !== undefined ? issue.id : ''))
    const issueId = issue.id !== undefined ? issue.id : issueNumber
    const webUrl = String(issue.html_url || issue.web_url || issue.url || '')
    return {
      ok: true,
      status: 201,
      enterpriseId: ent.id,
      enterpriseName: ent.name,
      programId: parsed.programId,
      issueId: issueId,
      defectNumber: issueNumber === '' ? '' : String(issueNumber),
      defectUrl: webUrl,
      targetUrl: parsed.cleanWebUrl,
    }
  } catch (error) {
    const status = Number(error && error.status) || 0
    const body = error && error.responseBody
    let detail = ''
    if (body) {
      try { detail = typeof body === 'string' ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300) } catch (e) { detail = '' }
    }
    const baseMessage = error && error.message ? error.message : String(error)
    return {
      ok: false,
      status: status,
      error: baseMessage + (detail && !baseMessage.includes(detail) ? '（接口返回：' + detail + '）' : ''),
      targetUrl: parsed.cleanWebUrl,
    }
  }
}

