// 接口目录只读读取（T28 第三步补齐，说明书 6.4 / S3）。
// S3 需要展示真实接口清单与最近一次运行结果，但已有 action 里没有读 catalog 的入口，
// 因此补一个只读 action：不扫描、不发请求、不写盘；文件不存在时返回 null，不伪造内容（R2）。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { readLatestApitestRun } from '../gate.mjs'
import { projectFile } from '../paths.mjs'
import { readJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

/**
 * 读取项目的接口目录、接口用例与最近一次接口测试运行记录。
 * 三个文件都可能不存在：不存在或损坏时对应字段为 null，界面据此显示空状态。
 * 返回 { catalog, cases, latestRun }。
 */
export async function getCatalog(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw projectNotFound()

  const [catalog, cases, latestRun] = await Promise.all([
    readJson(projectFile(projectId, 'apitest', 'catalog.json'), null, { log }),
    readJson(projectFile(projectId, 'apitest', 'cases.json'), null, { log }),
    readLatestApitestRun(projectId, { log }),
  ])

  return {
    catalog: isPlainObject(catalog) ? catalog : null,
    cases: isPlainObject(cases) ? cases : null,
    latestRun: isPlainObject(latestRun) ? latestRun : null,
  }
}

/** 路由登记的 apitest.getCatalog：同步只读，不需要确认令牌。 */
export function apitestCatalogHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'apitest.getCatalog': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        return await getCatalog(projectId, { log })
      },
    },
  }
}
