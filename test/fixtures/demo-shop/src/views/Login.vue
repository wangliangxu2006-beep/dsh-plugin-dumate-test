<template>
  <main class="login-page">
    <h1>演示商城登录</h1>
    <form id="loginForm" @submit.prevent="login">
      <p>
        <label for="username">用户名</label>
        <input id="username" v-model="username" placeholder="请输入用户名" />
      </p>
      <p>
        <label for="password">密码</label>
        <input id="password" v-model="password" type="password" placeholder="请输入密码" />
      </p>
      <p><button type="submit">登录</button></p>
    </form>
    <p id="loginMessage">{{ message }}</p>
  </main>
</template>

<script setup>
import { ref } from 'vue'

const username = ref('')
const password = ref('')
const message = ref('')

async function login() {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.value, password: password.value }),
  })
  message.value = response.ok ? '登录成功' : '登录失败，请检查用户名和密码'
}
</script>
