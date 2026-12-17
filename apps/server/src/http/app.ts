import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { randomUUID } from "node:crypto";
import { AppError, type ErrorBody } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { AuthService, SessionContext } from "../services/auth.service.js";
import type { ProjectsService } from "../services/projects.service.js";
import { checkDb, type Db } from "../db/pool.js";
import { authRoutes } from "./routes/auth.routes.js";
import { projectRoutes } from "./routes/projects.routes.js";
import { runRoutes, internalRoutes } from "./routes/runs.routes.js";
import type { RunsRepo } from "../db/repositories/runs.repo.js";
import type { EventsRepo } from "../db/repositories/events.repo.js";
import type { SandboxesRepo } from "../db/repositories/sandboxes.repo.js";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { FilesRepo } from "../db/repositories/files.repo.js";
import type { EventBusPort } from "../events/bus.js";
import type { RunnerService } from "../services/runner.service.js";
import type { PublishService } from "../services/publish.service.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";
import type { PreviewService } from "../services/preview.service.js";
import { PREVIEW_PREFIX } from "../lib/preview-url.js";
import { previewRoutes } from "./preview.js";
import { staticWeb } from "./static.js";
import { logError } from "../lib/log.js";

export interface AppDeps {
  settings: Settings;
  db: Db;
  auth: AuthService;
  projects: ProjectsService;
  runs: RunsRepo;
  events: EventsRepo;
  bus: EventBusPort;
  appData: AppDataRepo;
  files: FilesRepo;
  sandboxesRepo: SandboxesRepo;
  sandboxes: SandboxDriverPort;
  runner: RunnerService;
  publish: PublishService;
  preview: PreviewService;
}

export interface AppEnv {
  Variables: {
    requestId: string;
    session: SessionContext | null;
  };
}

export type AppContext = Context<AppEnv>;

/** PG 连接类错误识别 (A-03): SQLSTATE 08xxx (连接异常) / 53300 (连接
 * 数超限) / 57P01 (管理员关停), Node 连接 errno, pg 连接终止文案。 */
export function isDbUnavailableError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string") {
    if (code.startsWith("08") || code === "53300" || code === "57P01") return true;
    if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND"].includes(code)) return true;
  }
  return /Connection terminated|connection timeout|ECONNREFUSED/i.test(e.message);
}

function handleAppError(e: unknown, c: AppContext) {
  const requestId = c.get("requestId") ?? "unknown";
  if (e instanceof AppError) {
    const body: ErrorBody = {
      error: { code: e.code, message: e.message, details: e.details, requestId },
    };
    return c.json(body, e.http as never);
  }
  if (e instanceof HTTPException) {
    const body: ErrorBody = {
      error: {
        code: e.status === 400 ? "VALIDATION_FAILED" : "INTERNAL",
        message: e.status === 400 ? "请求格式不合法" : "内部错误",
        requestId,
      },
    };
    return c.json(body, e.status as never);
  }
  if (isDbUnavailableError(e)) {
    logError(requestId, "db-unavailable", e);
    const body: ErrorBody = { error: { code: "DB_UNAVAILABLE", message: "数据库暂时不可用, 请稍后重试", requestId } };
    return c.json(body, 503);
  }
  logError(requestId, "unhandled", e);
  const body: ErrorBody = { error: { code: "INTERNAL", message: "内部错误", requestId } };
  return c.json(body, 500);
}

function allowedOrigins(c: AppContext, deps: AppDeps): string[] {
  const raw = deps.settings.server.publicOrigin;
  if (raw) return raw.split(",").map((s) => s.trim()).filter(Boolean);
  const u = new URL(c.req.url);
  const origins = [`${u.protocol}//${u.host}`];
  const fwdProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  if (fwdProto === "https" || fwdProto === "http") origins.push(`${fwdProto}://${u.host}`);
  return origins;
}

function checkApiOriginAndCsrf(c: AppContext, deps: AppDeps): void {
  if (c.req.method === "GET" || c.req.method === "HEAD") return;
  const origin = c.req.header("origin");
  if (origin && !allowedOrigins(c, deps).includes(origin)) {
    throw new AppError("FORBIDDEN", "Origin 校验失败");
  }
  const session = c.get("session");
  if (!session) return;
  const isAuthEntry = c.req.path.startsWith("/api/auth/");
  if (!isAuthEntry && !deps.auth.verifyCsrf(session, c.req.header("x-atoms-csrf") ?? null)) {
    throw new AppError("FORBIDDEN", "CSRF 令牌校验失败");
  }
}

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const { settings } = deps;

  // BE-P2-03: 轻量 requestId 先于反代与静态资源挂载, 保证任意路由未捕获异常都有可追踪 ID;
  // 会话查询仍严格收窄在 /api/* 下, 反代面与静态面绝不读 cookie、不查会话表。
  app.use("*", async (c, next) => {
    c.set("requestId", randomUUID());
    c.set("session", null);
    await next();
  });

  app.route(PREVIEW_PREFIX, previewRoutes(deps.preview, settings.storage.masterKey));
  if (settings.server.webDistDir) app.use("*", staticWeb(settings.server.webDistDir));
  app.get("/favicon.ico", (c) => c.body(null, 204));

  app.use("/api/*", async (c, next) => {
    const token = getCookie(c, settings.server.cookieName);
    if (token) {
      const session = await deps.auth.resolveSession(token);
      if (session) c.set("session", session);
    }
    checkApiOriginAndCsrf(c, deps);
    return next();
  });

  app.get("/healthz", (c) => c.json({ status: "ok" }));
  app.get("/readyz", async (c) => {
    const dbOk = await checkDb(deps.db);
    if (!dbOk) return c.json({ status: "not_ready", db: false }, 503);
    return c.json({ status: "ready", db: true });
  });

  app.route("/api/auth", authRoutes(deps));
  app.route("/api", projectRoutes(deps));
  app.route("/api", runRoutes(deps));
  app.route("/internal", internalRoutes(deps));

  app.onError((e, c) => handleAppError(e, c));

  return app;
}

export function setSessionCookie(c: AppContext, settings: Settings, token: string) {
  setCookie(c, settings.server.cookieName, token, {
    httpOnly: true,
    secure: settings.server.cookieSecure,
    sameSite: "Lax",
    path: "/",
    maxAge: settings.server.sessionTtlDays * 86400,
  });
}

export function clearSessionCookie(c: AppContext, settings: Settings) {
  deleteCookie(c, settings.server.cookieName, { path: "/" });
}

export function requireSession(c: AppContext): SessionContext {
  const session = c.get("session");
  if (!session) throw new AppError("UNAUTHENTICATED", "未登录或会话已过期");
  return session;
}
