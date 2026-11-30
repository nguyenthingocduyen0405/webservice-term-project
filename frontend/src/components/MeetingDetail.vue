<script setup>
import { ref, computed, onMounted, inject } from "vue";
import { api } from "../api";

const props = defineProps({ id: { type: Number, required: true } });
const emit = defineEmits(["back"]);

const { user, go } = inject("session");

const meeting = ref(null);
const applications = ref([]);
const myApplication = ref(null);
const message = ref("");
const error = ref("");
const notice = ref("");
const busy = ref(false);

const isOwner = computed(() => !!user.value && meeting.value?.ownerId === user.value.id);
const canApply = computed(
  () => meeting.value?.status === "OPEN" && !isOwner.value && !myApplication.value
);

const STATUS_LABEL = { OPEN: "모집중", CLOSED: "마감", COMPLETED: "완료", CANCELED: "취소" };
const APP_LABEL = { PENDING: "승인 대기", APPROVED: "참가 승인", REJECTED: "거절", CANCELED: "취소함" };

const fmt = (iso) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");

/** 현재 상태를 서버에서 다시 읽습니다.
 *  여기서 error 를 지우면 안 됩니다. 어떤 동작이 거절된 직후에도 load() 가 이어서 돌기 때문에,
 *  지워 버리면 "왜 실패했는지"가 화면에서 사라집니다. */
async function load() {
  try {
    meeting.value = await api.getMeeting(props.id);

    // 주최자에게만 신청 명단을 보여 줍니다(서버도 같은 조건으로 막습니다).
    if (isOwner.value) {
      const res = await api.listApplications(props.id);
      applications.value = res.items;
    } else if (user.value) {
      const mine = await api.myApplications();
      myApplication.value = mine.items.find((a) => a.meetingId === props.id) || null;
    }
  } catch (err) {
    error.value = err.message;
  }
}

/** 어떤 동작이든 끝나면 서버에서 현재 상태를 다시 읽습니다.
 *  화면에 보이던 값이 지금도 같다고 가정하지 않기 위해서입니다. */
async function run(fn, successText) {
  error.value = "";
  notice.value = "";
  busy.value = true;
  try {
    await fn();
    notice.value = successText;
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
    await load();
  }
}

const apply = () =>
  run(async () => {
    myApplication.value = await api.apply(props.id, message.value || undefined);
    message.value = "";
  }, "신청을 접수했습니다. 주최자의 승인을 기다려 주세요.");

const cancelMine = () => run(() => api.cancelApplication(myApplication.value.id), "신청을 취소했습니다.");
const approve = (a) => run(() => api.approve(a.id), "참가를 승인했습니다.");
const reject = (a) => run(() => api.reject(a.id), "신청을 거절했습니다.");
const close = () => run(() => api.closeMeeting(props.id), "모집을 마감했습니다.");
const complete = () => run(() => api.completeMeeting(props.id), "모임을 완료 처리했습니다.");
const cancelMeeting = () => run(() => api.cancelMeeting(props.id, "주최자 취소"), "모임을 취소했습니다.");

onMounted(load);
</script>

<template>
  <button class="ghost small" @click="emit('back')">← 목록으로</button>

  <p v-if="error" class="alert error">{{ error }}</p>
  <p v-if="notice" class="alert success">{{ notice }}</p>

  <section v-if="meeting" class="card">
    <h2>
      {{ meeting.title }}
      <span class="badge" :class="meeting.status">{{ STATUS_LABEL[meeting.status] }}</span>
    </h2>
    <p class="meta">
      {{ meeting.place }}<span v-if="meeting.menu"> · {{ meeting.menu }}</span> · 주최 {{ meeting.ownerName }}
    </p>
    <p v-if="meeting.description">{{ meeting.description }}</p>

    <table>
      <tbody>
        <tr><th>모임 시각</th><td>{{ fmt(meeting.meetAt) }}</td></tr>
        <tr><th>신청 마감</th><td>{{ fmt(meeting.deadlineAt) }} <span class="meta">(마감 정각은 포함하지 않습니다)</span></td></tr>
        <tr><th>정원</th><td>승인 {{ meeting.approvedCount }} / {{ meeting.capacity }}명 · 남은 자리 {{ meeting.remaining }}</td></tr>
      </tbody>
    </table>
  </section>

  <!-- ------------------------------------------------ 신청자 화면 -->
  <section v-if="meeting && !isOwner" class="card">
    <h3>참가 신청</h3>

    <p v-if="!user" class="alert info">
      신청하려면 로그인이 필요합니다.
      <button class="small" @click="go('auth')">로그인</button>
    </p>

    <template v-else-if="myApplication">
      <p>
        내 신청
        <span class="badge" :class="myApplication.status">{{ APP_LABEL[myApplication.status] }}</span>
      </p>
      <p class="meta">신청 {{ fmt(myApplication.createdAt) }}</p>
      <p v-if="myApplication.status === 'PENDING'" class="meta">
        주최자 승인 후 참가가 확정됩니다. 대기 중인 신청만 취소할 수 있습니다.
      </p>
      <p v-else-if="myApplication.status === 'CANCELED'" class="meta">
        취소한 신청은 다시 승인되지 않으며, 같은 모임에 다시 신청할 수 없습니다.
      </p>
      <div class="actions">
        <button
          class="danger"
          :disabled="busy || myApplication.status !== 'PENDING'"
          @click="cancelMine"
        >
          신청 취소
        </button>
      </div>
    </template>

    <template v-else-if="canApply">
      <label for="msg">하고 싶은 말 (선택)</label>
      <input id="msg" v-model.trim="message" maxlength="300" placeholder="예: 초밥 좋아합니다!" />
      <div class="actions">
        <button class="primary" :disabled="busy" @click="apply">참가 신청</button>
      </div>
    </template>

    <p v-else class="meta">
      {{ meeting.status === "OPEN" ? "본인이 만든 모임입니다." : "모집이 끝난 모임입니다." }}
    </p>
  </section>

  <!-- ------------------------------------------------ 주최자 화면 -->
  <section v-if="meeting && isOwner" class="card">
    <h3>신청 명단 (주최자)</h3>
    <p class="meta">
      정원에 포함되는 것은 승인된 참가자뿐입니다. 정원이 차면 모집은 자동으로 마감됩니다.
    </p>

    <table>
      <thead>
        <tr><th>신청자</th><th>하고 싶은 말</th><th>상태</th><th>처리</th></tr>
      </thead>
      <tbody>
        <tr v-for="a in applications" :key="a.id">
          <td>{{ a.userName }}<br /><span class="meta">{{ fmt(a.createdAt) }}</span></td>
          <td>{{ a.message || "-" }}</td>
          <td><span class="badge" :class="a.status">{{ APP_LABEL[a.status] }}</span></td>
          <td>
            <div class="actions" style="margin: 0">
              <button class="small primary" :disabled="busy || a.status !== 'PENDING'" @click="approve(a)">승인</button>
              <button class="small" :disabled="busy || a.status !== 'PENDING'" @click="reject(a)">거절</button>
            </div>
          </td>
        </tr>
        <tr v-if="!applications.length">
          <td colspan="4" class="empty">아직 신청이 없습니다.</td>
        </tr>
      </tbody>
    </table>

    <h3>모임 관리</h3>
    <div class="actions">
      <button :disabled="busy || meeting.status !== 'OPEN'" @click="close">조기 마감</button>
      <button :disabled="busy || meeting.status !== 'CLOSED'" @click="complete">완료 처리</button>
      <button
        class="danger"
        :disabled="busy || !['OPEN', 'CLOSED'].includes(meeting.status)"
        @click="cancelMeeting"
      >
        모임 취소
      </button>
    </div>
    <p class="meta">취소하면 대기 중인 신청도 함께 거절 처리됩니다.</p>
  </section>
</template>
