/**
 * 라우터 — HTTP 입출력만 담당합니다.
 * 허용·거부 판단은 모두 services/ 안에 있으므로, 여기서는 규칙을 중복해서 쓰지 않습니다.
 */
const express = require("express");
const { asyncHandler, ERRORS } = require("../errors");
const { requireAuth, optionalAuth } = require("../auth");
const v = require("../validate");

const userService = require("../services/userService");
const meetingService = require("../services/meetingService");
const applicationService = require("../services/applicationService");

const router = express.Router();

/** 경로 파라미터의 id 를 정수로 검사합니다. */
const id = (req, name = "id") => v.requireInt(req.params[name], "id", { min: 1 });

// ---------------------------------------------------------------- health
router.get("/health", (_req, res) => res.json({ status: "ok", service: "meetup-api" }));

// ------------------------------------------------------------------ auth
router.post(
  "/auth/signup",
  asyncHandler(async (req, res) => {
    const result = await userService.signup(req.body ?? {});
    res.status(201).json(result);
  })
);

router.post(
  "/auth/login",
  asyncHandler(async (req, res) => {
    const result = await userService.login(req.body ?? {});
    res.json(result);
  })
);

router.get(
  "/auth/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await userService.getMe(req.user));
  })
);

// -------------------------------------------------------------- meetings
router.get(
  "/meetings",
  asyncHandler(async (req, res) => {
    res.json(await meetingService.list(req.query));
  })
);

router.post(
  "/meetings",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json(await meetingService.create(req.user, req.body ?? {}));
  })
);

router.get(
  "/meetings/:id",
  optionalAuth,
  asyncHandler(async (req, res) => {
    res.json(await meetingService.getById(id(req), { countView: true }));
  })
);

router.patch(
  "/meetings/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await meetingService.update(req.user, id(req), req.body ?? {}));
  })
);

router.post(
  "/meetings/:id/close",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await meetingService.changeStatus(req.user, id(req), "close"));
  })
);

router.post(
  "/meetings/:id/complete",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await meetingService.changeStatus(req.user, id(req), "complete"));
  })
);

router.post(
  "/meetings/:id/cancel",
  requireAuth,
  asyncHandler(async (req, res) => {
    const reason = v.optionalString(req.body?.reason, "사유", { max: 300 });
    res.json(await meetingService.changeStatus(req.user, id(req), "cancel", reason));
  })
);

// ---------------------------------------------------- meeting <-> 신청
router.post(
  "/meetings/:id/applications",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json(await applicationService.apply(req.user, id(req), req.body ?? {}));
  })
);

router.get(
  "/meetings/:id/applications",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ items: await applicationService.listByMeeting(req.user, id(req)) });
  })
);

// ---------------------------------------------------------- applications
router.get(
  "/me/applications",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ items: await applicationService.listMine(req.user) });
  })
);

router.get(
  "/applications/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await applicationService.getOne(req.user, id(req)));
  })
);

router.post(
  "/applications/:id/approve",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await applicationService.approve(req.user, id(req)));
  })
);

router.post(
  "/applications/:id/reject",
  requireAuth,
  asyncHandler(async (req, res) => {
    const reason = v.optionalString(req.body?.reason, "사유", { max: 300 });
    res.json(await applicationService.reject(req.user, id(req), reason));
  })
);

router.delete(
  "/applications/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await applicationService.cancel(req.user, id(req)));
  })
);

// ------------------------------------------------------------- 404 처리
router.use((_req, _res, next) => next(ERRORS.NOT_FOUND("요청한 API 경로가 없습니다.")));

module.exports = router;
