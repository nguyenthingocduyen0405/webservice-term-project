<script setup>
import { ref, provide } from "vue";
import { session } from "./api";
import AuthView from "./components/AuthView.vue";
import MeetingList from "./components/MeetingList.vue";
import MeetingDetail from "./components/MeetingDetail.vue";
import MeetingForm from "./components/MeetingForm.vue";
import MyApplications from "./components/MyApplications.vue";

const view = ref("list");
const selectedId = ref(null);
const user = ref(session.user);

function go(next, id = null) {
  view.value = next;
  selectedId.value = id;
  window.scrollTo({ top: 0 });
}

function onLoggedIn(nextUser) {
  user.value = nextUser;
  go("list");
}

function logout() {
  session.clear();
  user.value = null;
  go("list");
}

/** 토큰이 만료되면 api.js 가 세션을 지웁니다. 화면 상태도 맞춰 줍니다. */
function syncSession() {
  if (!session.token && user.value) {
    user.value = null;
    return true;
  }
  return false;
}

provide("session", { user, go, syncSession });
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand" @click="go('list')">
        같이 먹을래?
        <small>캠퍼스 맛집 모임 모집·참가</small>
      </div>
      <nav class="nav">
        <button class="ghost" @click="go('list')">모임 목록</button>
        <template v-if="user">
          <button class="ghost" @click="go('mine')">내 신청</button>
          <button class="primary" @click="go('new')">모임 열기</button>
          <span class="meta">{{ user.name }} 님</span>
          <button class="ghost small" @click="logout">로그아웃</button>
        </template>
        <button v-else class="primary" @click="go('auth')">로그인</button>
      </nav>
    </header>

    <MeetingList v-if="view === 'list'" @open="(id) => go('detail', id)" />
    <MeetingDetail v-else-if="view === 'detail'" :id="selectedId" @back="go('list')" />
    <MeetingForm v-else-if="view === 'new'" @created="(id) => go('detail', id)" @cancel="go('list')" />
    <MyApplications v-else-if="view === 'mine'" @open="(id) => go('detail', id)" />
    <AuthView v-else-if="view === 'auth'" @logged-in="onLoggedIn" />
  </div>
</template>
