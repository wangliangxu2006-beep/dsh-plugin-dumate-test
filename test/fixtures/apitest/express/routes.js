import express from 'express'

const app = express()
const router = express.Router()

router.get('/orders', listOrders)
router.post('/orders', createOrder)
router.route('/orders/:id')
  .get(orderDetail)
  .put(updateOrder)
  .delete(removeOrder)
router.post('/auth/login', loginUser)

app.use('/api', router)

app.get('/health', healthCheck)

export default app

function listOrders() {}

function createOrder() {}

function orderDetail() {}

function updateOrder() {}

function removeOrder() {}

function loginUser() {}

function healthCheck() {}
