import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { loginInput, registerInput, AppError } from "@atoms/shared";
import type { AppContext, AppDeps, AppEnv } from "../app.js";
import { clearSessionCookie, requireSession, setSessionCookie } from "../app.js";

function meta(c: AppContext) {
  return {
    ip: c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: c.req.header("user-agent") ?? null,
  };
}

const validationHook = (result: { success: boolean; error?: { issues: unknown } }) => {
  if (!result.success) {
    throw new AppError("VALIDATION_FAILED", "请求体不符合 schema", result.error?.issues);
  }
};

export function authRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { auth, settings } = deps;

  r.post("/register", zValidator("json", registerInput, validationHook), async (c) => {
    const issued = await auth.register(c.req.valid("json"), meta(c));
    setSessionCookie(c, settings, issued.cookieToken);
    return c.json({ data: { user: issued.user, csrfToken: issued.csrfToken } }, 201);
  });

  r.post("/login", zValidator("json", loginInput, validationHook), async (c) => {
    const issued = await auth.login(c.req.valid("json"), meta(c));
    setSessionCookie(c, settings, issued.cookieToken);
    return c.json({ data: { user: issued.user, csrfToken: issued.csrfToken } });
  });

  r.post("/guest", async (c) => {
    const existing = c.get("session");
    if (existing) {
      return c.json({
        data: {
          user: (await auth.me(existing)).user,
          csrfToken: auth.csrfTokenFor(existing.sessionIdHash),
        },
      });
    }
    const issued = await auth.guest(meta(c));
    setSessionCookie(c, settings, issued.cookieToken);
    return c.json({ data: { user: issued.user, csrfToken: issued.csrfToken } }, 201);
  });

  r.post("/logout", async (c) => {
    const session = requireSession(c);
    await auth.logout(session);
    clearSessionCookie(c, settings);
    return c.body(null, 204);
  });

  return r;
}
