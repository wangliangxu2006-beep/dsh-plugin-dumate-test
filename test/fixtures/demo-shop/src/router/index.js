// 演示商城的 Vue Router 路由配置。该文件只用于被扫描，真实服务器不依赖它。
import { createRouter, createWebHistory } from 'vue-router'

import Login from '../views/Login.vue'
import OrderList from '../views/OrderList.vue'
import OrderDetail from '../views/OrderDetail.vue'

const routes = [
  { path: '/login', name: 'Login', component: Login, meta: { title: '登录' } },
  { path: '/orders', name: 'OrderList', component: OrderList, meta: { title: '订单列表' } },
  { path: '/orders/:id', name: 'OrderDetail', component: OrderDetail, meta: { title: '订单详情' } },
]

export default createRouter({
  history: createWebHistory(),
  routes,
})
