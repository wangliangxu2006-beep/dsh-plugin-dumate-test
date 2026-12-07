// T09 凭据加密验收测试：加密落盘、解密读回、前缀删除、打码，以及接口不返回明文。
// 全部使用临时状态目录（withStateDir），不触碰真实状态目录与宿主。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'

import { createConfirmStore } from '../server/confirm.mjs'
import { createRouter } from '../server/router.mjs'
import { createProject } from '../server/store/projects.mjs'
import {
  deleteSecret,
  getSecret,
  hasSecret,
  keyFilePath,
  mask,
  secretsFilePath,
  setSecret,
} from '../server/store/secrets.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

function createStubQueue() {
  return {
    async list() {
      return []
    },
  }
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

async function readStore() {
  return JSON.parse(await readFile(secretsFilePath(), 'utf8'))
}

test('凭据加密落盘：文件里找不到明文，getSecret 能原样读回', async () => {
  await withStateDir(async () => {
    const password = 'P@ssw0rd-测试'
    const apiKey = 'sk-live-abcdef1234567890'
    await setSecret('project:p_t09aaa:password', password)
    await setSecret('model:mdl_t09:apiKey', apiKey)

    const text = await readFile(secretsFilePath(), 'utf8')
    const fragments = [password, 'P@ssw0rd', '测试', apiKey, 'sk-live', 'abcdef1234567890']
    for (const fragment of fragments) {
      assert.equal(text.includes(fragment), false, `凭据文件不应包含明文片段：${fragment}`)
    }

    const raw = JSON.parse(text)
    assert.equal(raw.schemaVersion, 2)
    assert.deepEqual(
      Object.keys(raw.items).sort(),
      ['model:mdl_t09:apiKey', 'project:p_t09aaa:password'],
    )
    for (const record of Object.values(raw.items)) {
      assert.match(record.iv, BASE64_PATTERN)
      assert.match(record.tag, BASE64_PATTERN)
      assert.match(record.data, BASE64_PATTERN)
      assert.notEqual(record.iv, '')
      assert.notEqual(record.data, '')
    }

    assert.equal(await getSecret('project:p_t09aaa:password'), password)
    assert.equal(await getSecret('model:mdl_t09:apiKey'), apiKey)
  })
})

test('每次写入重新生成 iv，同一名称重复写入只保留一个条目（覆盖）', async () => {
  await withStateDir(async () => {
    await setSecret('project:p_t09uvw:password', 'first-value-123456')
    await setSecret('model:mdl_t09uvw:apiKey', 'second-value-123456')

    const before = await readStore()
    const first = before.items['project:p_t09uvw:password']
    const second = before.items['model:mdl_t09uvw:apiKey']
    assert.notEqual(first.iv, second.iv, '不同条目的 iv 不应重复')
    assert.notEqual(first.data, second.data, '不同条目的密文不应重复')

    await setSecret('project:p_t09uvw:password', 'replaced-value-654321')
    const after = await readStore()
    assert.equal(Object.keys(after.items).length, 2, '同一名称重复写入后仍应只有一个条目')
    assert.notEqual(
      after.items['project:p_t09uvw:password'].iv,
      first.iv,
      '同一名称再次写入时应重新生成 iv',
    )
    assert.equal(await getSecret('project:p_t09uvw:password'), 'replaced-value-654321')
  })
})

test('secret.key 是 32 字节随机密钥，Unix 上权限为 0600', async () => {
  await withStateDir(async () => {
    await setSecret('model:mdl_key:apiKey', 'key-value-123456')
    const key = await readFile(keyFilePath())
    assert.equal(key.length, 32, 'secret.key 应为 32 字节')
    if (process.platform !== 'win32') {
      const info = await stat(keyFilePath())
      assert.equal(info.mode & 0o777, 0o600, 'secret.key 在 Unix 上的权限应为 0600')
    }
  })
})

test('deleteSecret 只删除匹配前缀的条目，空前缀拒绝执行', async () => {
  await withStateDir(async () => {
    await setSecret('project:p_delaaa:password', 'a-password-1')
    await setSecret('project:p_delaaa:token', 'a-token-2')
    await setSecret('project:p_delbbb:password', 'b-password-1')
    await setSecret('model:mdl_del:apiKey', 'c-key-1')

    assert.equal(await deleteSecret('project:p_delaaa:'), 2)
    assert.equal(await hasSecret('project:p_delaaa:password'), false)
    assert.equal(await hasSecret('project:p_delaaa:token'), false)
    assert.equal(await getSecret('project:p_delbbb:password'), 'b-password-1')
    assert.equal(await getSecret('model:mdl_del:apiKey'), 'c-key-1')
    assert.equal(await deleteSecret('project:p_nothing:'), 0)

    await assert.rejects(deleteSecret(''), error => error?.code === 'BAD_INPUT')
    // 空前缀被拒绝后，所有剩余条目必须还在。
    assert.equal(Object.keys((await readStore()).items).length, 2)
  })
})

test('mask 保留前 4 后 4，短值全部打码，空值返回空字符串', () => {
  assert.equal(mask('123456789'), '1234****6789')
  assert.equal(mask('sk-live-abcdef1234567890'), 'sk-l****7890')
  assert.equal(mask('12345678'), '****')
  assert.equal(mask('1234567'), '****')
  assert.equal(mask(''), '')
  assert.equal(mask(null), '')
  assert.equal(mask(undefined), '')
})

test('密文损坏或主密钥被替换时 getSecret 返回 null 且不抛错', async () => {
  // 先在独立状态目录生成一份真实密文与配套主密钥。
  const fixture = await withStateDir(async () => {
    await setSecret('model:mdl_fixture:apiKey', 'fixture-value-123456')
    return {
      secrets: await readFile(secretsFilePath(), 'utf8'),
      key: await readFile(keyFilePath()),
    }
  })

  // 场景一：主密钥正确，但某条 data 被写成非法 base64。
  await withStateDir(async () => {
    const raw = JSON.parse(fixture.secrets)
    const name = Object.keys(raw.items)[0]
    raw.items[name].data = '!!!不是合法的base64!!!'
    await writeFile(secretsFilePath(), `${JSON.stringify(raw)}\n`)
    await writeFile(keyFilePath(), fixture.key)
    assert.equal(await getSecret(name), null)
  })

  // 场景二：密文不变，secret.key 被替换成另一把 32 字节密钥。
  await withStateDir(async () => {
    const raw = JSON.parse(fixture.secrets)
    const name = Object.keys(raw.items)[0]
    await writeFile(secretsFilePath(), fixture.secrets)
    await writeFile(keyFilePath(), randomBytes(32))
    assert.equal(await getSecret(name), null)
  })

  // 场景三：secret.key 被截断（长度不合法），读取时同样返回 null 而不抛错。
  await withStateDir(async () => {
    const raw = JSON.parse(fixture.secrets)
    const name = Object.keys(raw.items)[0]
    await writeFile(secretsFilePath(), fixture.secrets)
    await writeFile(keyFilePath(), randomBytes(16))
    assert.equal(await getSecret(name), null)
  })
})

test('project.get 与 app.bootstrap 的响应不含明文密码和 Key', async t => {
  await withStateDir(async () => {
    const source = await makeTempDir('zhice-secrets-src-')
    const password = 'P@ssw0rd-router-测试'
    const apiKey = 'sk-live-router-1234567890'
    try {
      const project = await createProject({
        name: '凭据验收项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
        username: 'tester',
        password,
      })
      await setSecret('model:mdl_router:apiKey', apiKey)

      const router = createRouter({
        queue: createStubQueue(),
        confirm: createConfirmStore(),
        runtime: { status: async () => ({ ready: false, problems: ['未安装'] }) },
      })

      const detail = await call(router, { action: 'project.get', projectId: project.id })
      assert.equal(detail.status, 200)
      assert.equal(detail.body.data.target.login.hasPassword, true)
      assert.equal(JSON.stringify(detail.body).includes(password), false, 'project.get 不应返回明文密码')
      assert.equal(JSON.stringify(detail.body).includes(apiKey), false, 'project.get 不应返回明文 Key')

      const boot = await call(router, { action: 'app.bootstrap' })
      assert.equal(boot.status, 200)
      assert.equal(JSON.stringify(boot.body).includes(password), false, 'app.bootstrap 不应返回明文密码')
      assert.equal(JSON.stringify(boot.body).includes(apiKey), false, 'app.bootstrap 不应返回明文 Key')

      const secretsText = await readFile(secretsFilePath(), 'utf8')
      assert.equal(secretsText.includes(password), false)
      assert.equal(secretsText.includes(apiKey), false)

      // models.list 在 T14 之前尚未实现；这里跳过该响应的明文检查，T14 会补上。
      if (router.routes['models.list'] === undefined) {
        t.diagnostic('models.list 在 T14 之前尚未实现，跳过该响应的明文 Key 检查；T14 补充 models 响应检查。')
      } else {
        const models = await call(router, { action: 'models.list' })
        assert.equal(JSON.stringify(models.body).includes(apiKey), false, 'models.list 不应返回明文 Key')
      }
    } finally {
      await removeDir(source)
    }
  })
})
