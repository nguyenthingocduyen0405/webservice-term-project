import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// 개발 중에는 /api 요청을 백엔드로 넘깁니다.
// 배포본은 VITE_API_BASE 로 배포된 API 주소를 받습니다(localhost 를 호출하지 않도록).
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8000", changeOrigin: true } },
  },
});
