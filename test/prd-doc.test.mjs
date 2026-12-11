// PRD 文档解析：md/txt 纯文本 + docx（zip 里取 word/document.xml）两条路径。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { draftRequirements, extractText } from '../server/design/prd-doc.mjs'

function zipStored(name, content) {
  const nameBuf = Buffer.from(name, 'utf8')
  const data = Buffer.from(content, 'utf8')
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(0, 6)
  header.writeUInt16LE(0, 8)
  header.writeUInt32LE(0, 14)
  header.writeUInt32LE(data.length, 18)
  header.writeUInt32LE(data.length, 22)
  header.writeUInt16LE(nameBuf.length, 26)
  header.writeUInt16LE(0, 28)
  return Buffer.concat([header, nameBuf, data])
}

test('markdown 正文能抽出验收标准草稿', () => {
  const text = [
    '# 登录模块',
    '用户输入正确账号密码后应该进入首页。',
    '密码错误时必须给出提示。',
    '## 其他',
    '这一行只是背景描述。',
  ].join('\n')
  const draft = draftRequirements(text, '登录需求.md')
  assert.equal(draft.sourceName, '登录需求.md')
  assert.equal(draft.acs.length, 2)
  assert.equal(draft.acs[0].id, 'AC-01')
  assert.match(draft.acs[0].text, /进入首页/)
  assert.equal(draft.acs[1].checked, true)
})

test('docx 能从 zip 里读出正文并参与抽取', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>下单成功后必须显示订单号。</w:t></w:r></w:p></w:body></w:document>'
  const buffer = zipStored('word/document.xml', xml)
  const text = extractText(buffer, '订单需求.docx')
  assert.match(text, /下单成功后必须显示订单号/)
  const draft = draftRequirements(text, '订单需求.docx')
  assert.equal(draft.acs.length, 1)
  assert.match(draft.acs[0].text, /订单号/)
})

test('不支持的格式给出明确原因，不返回空串', () => {
  assert.throws(() => extractText(Buffer.from('%PDF-1.4'), '需求.pdf'), /PDF/)
  assert.throws(() => extractText(Buffer.from('x'), '需求.doc'), /doc/)
  assert.throws(() => extractText(Buffer.from('x'), '需求.xlsx'), /docx/)
})

test('requirements.importDoc 按 base64 解 docx 出 AC 草稿，PDF 明确报错', async () => {
  const { requirementsHandlers } = await import('../server/design/requirements.mjs')
  const handler = requirementsHandlers({ log: { debug() {}, info() {}, warn() {}, err() {} } })['requirements.importDoc'].handler
  const xml = '<w:document><w:body><w:p><w:r><w:t>提交订单后必须显示订单号。</w:t></w:r></w:p></w:body></w:document>'
  const docx = zipStored('word/document.xml', xml)
  const draft = await handler({ projectId: 'p_test01', fileName: '订单需求.docx', contentBase64: docx.toString('base64') })
  assert.equal(draft.sourceName, '订单需求.docx')
  assert.ok(draft.acs.some(item => /订单号/.test(item.text)))
  assert.equal(draft.acs[0].checked, true)
  await assert.rejects(
    () => handler({ projectId: 'p_test01', fileName: '需求.pdf', contentBase64: Buffer.from('%PDF-1.4').toString('base64') }),
    /PDF/,
  )
})
