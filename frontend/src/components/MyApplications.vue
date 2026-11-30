<script setup>
import { ref, onMounted } from "vue";
import { api } from "../api";

const emit = defineEmits(["open"]);

const items = ref([]);
const error = ref("");
const notice = ref("");
const busy = ref(false);

const APP_LABEL = { PENDING: "승인 대기", APPROVED: "참가 승인", REJECTED: "거절", CANCELED: "취소함" };
const fmt = (iso) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");

/** 거절 직후에도 이어서 돌기 때문에, 여기서 error 를 지우지 않습니다. */
async function load() {
  try {
    const res = await api.myApplications();
    items.value = res.items;
  } catch (err) {
    error.value = err.message;
  }
}

async function cancel(a) {
  error.value = "";
  notice.value = "";
  busy.value = true;
  try {
    await api.cancelApplication(a.id);
    notice.value = "신청을 취소했습니다.";
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
    await load(); // 실패했더라도 현재 상태를 다시 확인한다
  }
}

onMounted(load);
</script>

<template>
  <section class="card">
    <h2>내 신청</h2>
    <p class="meta">대기 중인 신청만 취소할 수 있습니다.</p>

    <p v-if="error" class="alert error">{{ error }}</p>
    <p v-if="notice" class="alert success">{{ notice }}</p>

    <table>
      <thead>
        <tr><th>모임</th><th>신청 시각</th><th>상태</th><th>처리</th></tr>
      </thead>
      <tbody>
        <tr v-for="a in items" :key="a.id">
          <td>
            <a href="#" @click.prevent="emit('open', a.meetingId)">{{ a.meetingTitle }}</a>
            <br /><span class="meta">모임 {{ fmt(a.meetAt) }}</span>
          </td>
          <td>{{ fmt(a.createdAt) }}</td>
          <td><span class="badge" :class="a.status">{{ APP_LABEL[a.status] }}</span></td>
          <td>
            <button class="small danger" :disabled="busy || a.status !== 'PENDING'" @click="cancel(a)">
              취소
            </button>
          </td>
        </tr>
        <tr v-if="!items.length">
          <td colspan="4" class="empty">아직 신청한 모임이 없습니다.</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
