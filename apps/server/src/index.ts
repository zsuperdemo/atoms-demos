// 组合根 (v4 定案 4.2): 全进程唯一装配点。
// 模块一律构造注入接口, 禁止模块内 new 协作者、禁止业务代码直读 process.env。
import { serve } from "@hono/node-server";
import { loadSettings } from "./config/settings.js";
import { createPool } from "./db/pool.js";
import { UsersRepo } from "./db/repositories/users.repo.js";
import { SessionsRepo } from "./db/repositories/sessions.repo.js";
import { ProjectsRepo } from "./db/repositories/projects.repo.js";
import { Argon2Hasher } from "./lib/password.js";
import { AuthService } from "./services/auth.service.js";
import { ProjectsService } from "./services/projects.service.js";
import { createApp } from "./http/app.js";

const settings = loadSettings();
const db = createPool(settings.db.url);

const usersRepo = new UsersRepo(db);
const sessionsRepo = new SessionsRepo(db);
const projectsRepo = new ProjectsRepo(db);

const auth = new AuthService(usersRepo, sessionsRepo, projectsRepo, new Argon2Hasher(), settings);
const projects = new ProjectsService(projectsRepo, settings);

const app = createApp({ settings, db, auth, projects });

serve({ fetch: app.fetch, hostname: settings.server.host, port: settings.server.port }, (info) => {
  console.log(`atoms-server listening on http://${info.address}:${info.port}`);
});
