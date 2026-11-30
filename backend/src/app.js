/**
 * Express 앱 조립.
 * server.js 와 분리해 두어, 테스트에서 포트 0으로 띄워 쓸 수 있습니다.
 */
const express = require("express");
const swaggerUi = require("swagger-ui-express");

const routes = require("./routes");
const { errorHandler } = require("./errors");
const openapi = require("./openapi");

function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  // --- CORS: 허용 출처를 환경변수로 받습니다(기본 개발 서버 주소).
  const allowed = (process.env.CORS_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && (allowed.includes(origin) || allowed.includes("*"))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Max-Age", "600");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // --- 요청 로그 (처리 시간 포함)
  app.use((req, res, next) => {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms.toFixed(1)}ms)`);
    });
    next();
  });

  // --- API 문서 (7주차 Swagger)
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openapi));
  app.get("/openapi.json", (_req, res) => res.json(openapi));

  app.use("/api", routes);

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
