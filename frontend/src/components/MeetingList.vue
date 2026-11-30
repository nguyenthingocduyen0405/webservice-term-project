<script setup>
import { ref, watch, onMounted } from "vue";
import { api } from "../api";

const emit = defineEmits(["open"]);

const items = ref([]);
const meta = ref({ page: 1, totalPages: 1, total: 0 });
const search = ref("");
const sort = ref("latest");
const status = ref("OPEN");
const page = ref(1);
const loading = ref(false);
const error = ref("");

let debounceTimer;
let inflight;

async function load() {
  // 이전 요청이 남아 있으면 취소해, 늦게 도착한 응답이 화면을 덮어쓰지 않게 합니다.
  if (inflight) inflight.abort();
  inflight = new AbortController();

  loading.value = true;
  error.value = "";
  try {
    const data = await api.listMeetings(
      { search: search.value, sort: sort.value, status: status.value, page: page.value, limit: 10 },
      inflight.signal
    );
    items.value = data.items;
    meta.value = data.meta;
  } catch (err) {
    if (err.name === "AbortError") return;
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

/** 검색어는 300ms 디바운스 후에 보냅니다. */
watch(search, () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    page.value = 1;
    load();
  }, 300);
});

watch([sort, status], () => {
  page.value = 1;
  load();
});
watch(page, load);

onMounted(load);

const fmt = (iso) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const STATUS_LABEL = { OPEN: "모집중", CLOSED: "마감", COMPLETED: "완료", CANCELED: "취소" };
</script>

<template>
  <section class="card">
    <div class="toolbar">
      <input v-model.trim="search" type="search" placeholder="제목 · 장소 · 메뉴로 검색" />
      <select v-model="sort" aria-label="정렬">
        <option value="latest">최신순</option>
        <option value="deadline">마감 임박순</option>
        <option value="popular">참가 많은 순</option>
      </select>
      <select v-model="status" aria-label="상태">
        <option value="OPEN">모집중</option>
        <option value="CLOSED">마감</option>
        <option value="COMPLETED">완료</option>
        <option value="">전체</option>
      </select>
    </div>
    <p class="meta">
      전체 {{ meta.total }}건 · {{ meta.page }}/{{ meta.totalPages }} 페이지
      <span v-if="loading"> · 불러오는 중…</span>
    </p>
  </section>

  <p v-if="error" class="alert error">{{ error }}</p>

  <section class="card">
    <p v-if="!items.length && !loading" class="empty">조건에 맞는 모임이 없습니다.</p>

    <div v-for="m in items" :key="m.id" class="list-item" @click="emit('open', m.id)">
      <div>
        <div class="title">
          {{ m.title }}
          <span class="badge" :class="m.status">{{ STATUS_LABEL[m.status] }}</span>
        </div>
        <div class="meta">
          {{ m.place }} <span v-if="m.menu">· {{ m.menu }}</span><br />
          모임 {{ fmt(m.meetAt) }} · 신청 마감 {{ fmt(m.deadlineAt) }} · 주최 {{ m.ownerName }}
        </div>
      </div>
      <div class="seats">
        남은 자리
        <strong>{{ m.remaining }}</strong>
        / 정원 {{ m.capacity }}
      </div>
    </div>

    <div v-if="meta.totalPages > 1" class="pager">
      <button class="small" :disabled="meta.page <= 1" @click="page = meta.page - 1">이전</button>
      <span class="meta">{{ meta.page }} / {{ meta.totalPages }}</span>
      <button class="small" :disabled="meta.page >= meta.totalPages" @click="page = meta.page + 1">
        다음
      </button>
    </div>
  </section>
</template>
