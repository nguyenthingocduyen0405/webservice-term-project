<script setup>
import { ref } from "vue";
import { api } from "../api";

const emit = defineEmits(["created", "cancel"]);

/** datetime-local 입력은 로컬 시각 문자열이므로 Date 로 바꿔 ISO 로 보냅니다. */
const toIso = (local) => (local ? new Date(local).toISOString() : null);

/** 지금부터 h시간 뒤를 datetime-local 형식으로. */
function localAfter(hours) {
  const d = new Date(Date.now() + hours * 3600 * 1000 - new Date().getTimezoneOffset() * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

const form = ref({
  title: "",
  place: "",
  menu: "",
  description: "",
  capacity: 3,
  meetAt: localAfter(48),
  deadlineAt: localAfter(24),
});
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    const created = await api.createMeeting({
      ...form.value,
      capacity: Number(form.value.capacity),
      meetAt: toIso(form.value.meetAt),
      deadlineAt: toIso(form.value.deadlineAt),
    });
    emit("created", created.id);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card">
    <h2>모임 열기</h2>
    <p class="meta">
      신청 마감은 모임 시각보다 앞서야 하고, 현재보다 뒤여야 합니다. 정원은 주최자를 뺀 모집 인원입니다.
    </p>

    <form @submit.prevent="submit">
      <label for="title">제목</label>
      <input id="title" v-model.trim="form.title" maxlength="120" required placeholder="예: 신시가지 초밥 같이 드실 분" />

      <div class="row">
        <div>
          <label for="place">장소</label>
          <input id="place" v-model.trim="form.place" maxlength="120" required placeholder="예: 신시가지 초밥집" />
        </div>
        <div>
          <label for="menu">메뉴 (선택)</label>
          <input id="menu" v-model.trim="form.menu" maxlength="120" placeholder="예: 연어 초밥" />
        </div>
      </div>

      <div class="row">
        <div>
          <label for="meetAt">모임 시각</label>
          <input id="meetAt" v-model="form.meetAt" type="datetime-local" required />
        </div>
        <div>
          <label for="deadlineAt">신청 마감</label>
          <input id="deadlineAt" v-model="form.deadlineAt" type="datetime-local" required />
        </div>
        <div>
          <label for="capacity">정원</label>
          <input id="capacity" v-model="form.capacity" type="number" min="1" max="50" required />
        </div>
      </div>

      <label for="description">설명 (선택)</label>
      <textarea id="description" v-model.trim="form.description" rows="3" maxlength="2000" />

      <p v-if="error" class="alert error">{{ error }}</p>

      <div class="actions">
        <button class="primary" type="submit" :disabled="busy">{{ busy ? "등록 중…" : "모임 등록" }}</button>
        <button class="ghost" type="button" @click="emit('cancel')">취소</button>
      </div>
    </form>
  </section>
</template>
