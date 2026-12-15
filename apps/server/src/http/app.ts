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

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const { settings } = deps;

  // 生成应用的反代面先于会话中间件挂载: 它是给第三方访问的不可信内容面,
  // 凭地址里的访问键放行, 与平台会话无关 — 不读 cookie、不查会话表。
  app.route(PREVIEW_PREFIX, previewRoutes(deps.preview, settings.storage.masterKey));
  // 界面静态资源同理不需要会话 (会话只在 /api 上有意义)。
  if (settings.server.webDistDir) app.use("*", staticWeb(settings.server.webDistDir));
  // 浏览器对没有声明图标的页面 (生成应用被单独打开时) 会自动取站点根的
  // /favicon.ico; 界面自己的图标是 favicon.svg。明确回「没有」, 不留 404。
  app.get("/favicon.ico", (c) => c.body(null, 204));

  app.use("*", async (c, next) => {
    c.set("requestId", randomUUID());
    c.set("session", null);
    const token = getCookie(c, settings.server.cookieName);
    if (token) {
      const session = await deps.auth.resolveSession(token);
      if (session) c.set("session", session);
    }
    await next();
  });

  // CSRF (选型: 同步令牌 + Origin 同源校验双检, v3 第十二章口径)。
  // 写操作 (非 GET) 且已有会话时: Origin 存在必须同源; 非认证入口必须带
  // X-Atoms-CSRF 且与会话派生令牌匹配。会话入口 (guest)
  // 在发会话前没有令牌, 只走同源校验。
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD") return next();
    // Origin 同源校验对全部写请求生效 (审查 F4-10a): 旧实现先按会话
    // 短路, 无会话的写请求 (含签发会话的 guest 入口本身) 完全跳过
    // Origin 校验 — 跨站表单可借此触发会话签发。令牌校验仍只对已有
    // 会话的非认证入口执行 (签发前无令牌可验)。
    const origin = c.req.header("origin");
    if (origin) {
      const u = new URL(c.req.url);
      const expected = settings.server.publicOrigin ?? `${u.protocol}//${u.host}`;
      if (origin !== expected) throw new AppError("FORBIDDEN", "Origin 校验失败");
    }
    const session = c.get("session");
    if (!session) return next(); // 未登录写请求由路由 requireSession 统一 401
    const isAuthEntry = c.req.path.startsWith("/api/auth/");
    if (!isAuthEntry && !deps.auth.verifyCsrf(session, c.req.header("x-atoms-csrf") ?? null)) {
      throw new AppError("FORBIDDEN", "CSRF 令牌校验失败");
    }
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

  app.onError((e, c) => {
    const requestId = c.get("requestId") ?? "unknown";
    if (e instanceof AppError) {
      const body: ErrorBody = {
        error: { code: e.code, message: e.message, details: e.details, requestId },
      };
      return c.json(body, e.http as never);
    }
    // 框架异常保留其状态码 (审查 F4-7): zValidator 对非法 JSON 抛的
    // HTTPException(400) 旧实现被统一译为 500 INTERNAL, 客户端无法
    // 区分请求错误与服务端故障。4xx 按框架状态码回统一错误体。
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
    // DB 不可用翻译 (全链路梳理 A-03): PG 连接类错误 (SQLSTATE 08 连接
    // 异常 / 53300 连接数 / 57P01 关停, 及 Node 连接 errno 与 pg 的连接
    // 终止文案) 统一落 DB_UNAVAILABLE 503, 不与一般 500 混同, 监控可
    // 按码识别 DB 面故障。其余未知错误仍落 INTERNAL。
    if (isDbUnavailableError(e)) {
      logError(requestId, "db-unavailable", e);
      const body: ErrorBody = { error: { code: "DB_UNAVAILABLE", message: "数据库暂时不可用, 请稍后重试", requestId } };
      return c.json(body, 503);
    }
    logError(requestId, "unhandled", e);
    const body: ErrorBody = { error: { code: "INTERNAL", message: "内部错误", requestId } };
    return c.json(body, 500);
  });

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
