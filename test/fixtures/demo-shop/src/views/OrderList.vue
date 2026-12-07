<template>
  <section class="order-page">
    <h1>订单列表</h1>
    <div class="filters">
      <input id="orderNo" v-model="orderNo" placeholder="请输入订单号" />
      <button id="search" type="button" @click="search">查询</button>
    </div>
    <table id="orderTable" class="order-table">
      <thead>
        <tr><th>订单号</th><th>状态</th><th>金额</th><th>客户</th></tr>
      </thead>
      <tbody>
        <tr v-for="order in orders" :key="order.id" class="order-row">
          <td>{{ order.id }}</td>
          <td>{{ order.status }}</td>
          <td>{{ order.amount }}</td>
          <td>{{ order.customer }}</td>
        </tr>
      </tbody>
    </table>
    <div id="emptyState" v-show="orders.length === 0">暂无数据</div>
  </section>
</template>

<script setup>
import { ref } from 'vue'

const orderNo = ref('')
const orders = ref([])

async function search() {
  const keyword = orderNo.value.trim()
  const response = await fetch(`/api/orders?orderNo=${encodeURIComponent(keyword)}`)
  const result = await response.json()
  orders.value = result.data || []
}
</script>
