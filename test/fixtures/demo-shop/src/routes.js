// 演示商城的 Express 接口声明。该文件只用于被扫描，真实服务器不依赖它。
import express from 'express'

const router = express.Router()
const app = express()

router.post('/auth/login', (request, response) => {
  const { username, password } = request.body || {}
  if (username === 'tester01' && password === 'pass123') {
    response.json({ token: 'demo-token' })
    return
  }
  response.status(401).json({ error: '用户名或密码错误' })
})

router.get('/orders', (request, response) => {
  response.json({ data: [] })
})

router.get('/orders/:id', (request, response) => {
  response.json({ data: { id: request.params.id } })
})

router.post('/orders/:id/cancel', (request, response) => {
  response.json({ ok: true })
})

router.delete('/orders/:id', (request, response) => {
  response.json({ ok: true })
})

app.use('/api', router)

export default app
