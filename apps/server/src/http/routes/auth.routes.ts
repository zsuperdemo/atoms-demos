import { Hono } from "hono";
import type { AppContext, AppDeps, AppEnv } from "../app.js";
import { clearSessionCookie, requireSession, setSessionCookie } from "../app.js";

function meta(c: AppContext) {
  return {
    ip: c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: c.req.header("user-agent") ?? null,
  };
}

export function authRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { auth, settings } = deps;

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
