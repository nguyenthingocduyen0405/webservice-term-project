/**
 * API 호출 래퍼.
 *
 * 배포본은 VITE_API_BASE(배포된 API 주소)를 쓰고, 개발 중에는 Vite 프록시를 탑니다.
 * 서버가 돌려준 { code, message } 를 그대로 화면에 전달해, 실패 이유를 안내할 수 있게 합니다.
 */
const BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "") + "/api";

const TOKEN_KEY = "meetup.token";
const USER_KEY = "meetup.user";

export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  get user() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  },
  save(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

/** 서버가 보낸 실패 사유를 담는 오류. code 로 분기할 수 있습니다. */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(method, path, { body, signal } = {}) {
  const headers = {};
  const token = session.token;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";

  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK", "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const code = data?.code || "UNKNOWN";
    const message = data?.message || `요청이 실패했습니다. (${res.status})`;
    // 토큰이 만료되면 로그인 상태를 정리합니다.
    if (code === "TOKEN_EXPIRED" || (res.status === 401 && token)) session.clear();
    throw new ApiError(res.status, code, message, data?.details);
  }
  return data;
}

export const api = {
  signup: (body) => request("POST", "/auth/signup", { body }),
  login: (body) => request("POST", "/auth/login", { body }),
  me: () => request("GET", "/auth/me"),

  listMeetings: (params, signal) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== "" && v !== null && v !== undefined) qs.set(k, v);
    }
    return request("GET", `/meetings?${qs.toString()}`, { signal });
  },
  getMeeting: (id) => request("GET", `/meetings/${id}`),
  createMeeting: (body) => request("POST", "/meetings", { body }),
  closeMeeting: (id) => request("POST", `/meetings/${id}/close`),
  completeMeeting: (id) => request("POST", `/meetings/${id}/complete`),
  cancelMeeting: (id, reason) => request("POST", `/meetings/${id}/cancel`, { body: { reason } }),

  apply: (meetingId, message) =>
    request("POST", `/meetings/${meetingId}/applications`, { body: { message } }),
  listApplications: (meetingId) => request("GET", `/meetings/${meetingId}/applications`),
  myApplications: () => request("GET", "/me/applications"),
  approve: (id) => request("POST", `/applications/${id}/approve`),
  reject: (id, reason) => request("POST", `/applications/${id}/reject`, { body: { reason } }),
  cancelApplication: (id) => request("DELETE", `/applications/${id}`),
};
