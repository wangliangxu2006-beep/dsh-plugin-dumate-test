<template>
  <section class="order-detail">
    <h1>订单详情</h1>
    <dl>
      <dt>订单号</dt><dd id="orderId">{{ order.id }}</dd>
      <dt>状态</dt><dd id="orderStatus">{{ order.status }}</dd>
      <dt>金额</dt><dd id="orderAmount">{{ order.amount }}</dd>
      <dt>客户</dt><dd id="orderCustomer">{{ order.customer }}</dd>
    </dl>
    <button id="cancelBtn" type="button" @click="cancel">取消订单</button>
    <p id="cancelMessage">{{ message }}</p>
  </section>
</template>

<script setup>
import { ref } from 'vue'

const order = ref({ id: '', status: '', amount: 0, customer: '' })
const message = ref('')

async function cancel() {
  const response = await fetch(`/api/orders/${encodeURIComponent(order.value.id)}/cancel`, { method: 'POST' })
  message.value = response.ok ? '订单已取消' : '取消失败，请稍后重试'
}
</script>
