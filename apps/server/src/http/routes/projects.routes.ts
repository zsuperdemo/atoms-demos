import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { createProjectInput, AppError } from "@atoms/shared";
import type { AppDeps, AppEnv } from "../app.js";
import { requireSession } from "../app.js";

export function projectRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { auth, projects } = deps;

  r.get("/me", async (c) => {
    const session = requireSession(c);
    return c.json({ data: await auth.me(session) });
  });

  r.get("/projects", async (c) => {
    const session = requireSession(c);
    const items = await projects.list(session.user.id);
    return c.json({ data: { items, nextCursor: null } });
  });

  r.post(
    "/projects",
    zValidator("json", createProjectInput, (result) => {
      if (!result.success) {
        throw new AppError("VALIDATION_FAILED", "请求体不符合 schema", result.error?.issues);
      }
    }),
    async (c) => {
      const session = requireSession(c);
      const project = await projects.create(session.user.id, c.req.valid("json"));
      return c.json({ data: { project } }, 201);
    },
  );

  return r;
}
