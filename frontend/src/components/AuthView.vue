<script setup>
import { ref } from "vue";
import { api, session } from "../api";

const emit = defineEmits(["logged-in"]);

const mode = ref("login");
const form = ref({ email: "", password: "", name: "" });
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    const payload =
      mode.value === "login"
        ? { email: form.value.email, password: form.value.password }
        : form.value;
    const result = mode.value === "login" ? await api.login(payload) : await api.signup(payload);
    session.save(result.token, result.user);
    emit("logged-in", result.user);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card" style="max-width: 420px; margin: 0 auto">
    <h2>{{ mode === "login" ? "로그인" : "회원가입" }}</h2>
    <p class="meta">모임을 열거나 참가를 신청하려면 로그인이 필요합니다.</p>

    <form @submit.prevent="submit">
      <label for="email">이메일</label>
      <input id="email" v-model.trim="form.email" type="email" autocomplete="email" required />

      <template v-if="mode === 'signup'">
        <label for="name">이름</label>
        <input id="name" v-model.trim="form.name" type="text" required />
      </template>

      <label for="password">비밀번호</label>
      <input
        id="password"
        v-model="form.password"
        type="password"
        minlength="8"
        autocomplete="current-password"
        required
      />
      <p v-if="mode === 'signup'" class="meta">8자 이상으로 입력해 주세요.</p>

      <p v-if="error" class="alert error">{{ error }}</p>

      <div class="actions">
        <button class="primary" type="submit" :disabled="busy">
          {{ busy ? "처리 중…" : mode === "login" ? "로그인" : "가입하고 시작하기" }}
        </button>
        <button
          class="ghost"
          type="button"
          @click="mode = mode === 'login' ? 'signup' : 'login'; error = ''"
        >
          {{ mode === "login" ? "회원가입" : "로그인으로" }}
        </button>
      </div>
    </form>
  </section>
</template>
