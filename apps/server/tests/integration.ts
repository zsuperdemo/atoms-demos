// P0 集成测试: 真实 PG + 真实 HTTP 打本地 server, 不 mock 自有代码。
// 覆盖: 迁移实跑 / 游客会话 / CSRF / 项目空壳幂等 / SSE 长补发 / 登出。
// PG 供给 (LESSONS-GUARD D4): 本机以 root 运行, embedded-postgres 的 initdb 提权
// 交接会秒退; 改手工建集群 —— 用 embedded-postgres 包自带的 PG 二进制, 以非 root
// 系统用户 atomspg 跑 initdb/pg_ctl, server 与测试只经 DATABASE_URL 注入连接。
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readdirSync } from "node:fs";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_PORT = 55433;
const HTTP_PORT = 18081;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_platform`;
const execFileP = promisify(execFile);

function pgBinDir(): string {
  // 首选 /opt/atoms-pg: /home/hatch 对非 root 用户不可穿越, 二进制须落在公共路径。
  const optBin = "/opt/atoms-pg/native/bin";
  if (existsSync(path.join(optBin, "initdb"))) return optBin;
  const pnpmDir = path.resolve(serverDir, "../../node_modules/.pnpm");
  for (const entry of readdirSync(pnpmDir)) {
    if (entry.startsWith("@embedded-postgres+linux-x64@")) {
      const bin = path.join(pnpmDir, entry, "node_modules/@embedded-postgres/linux-x64/native/bin");
      if (existsSync(path.join(bin, "initdb"))) return bin;
    }
  }
  throw new Error("embedded-postgres PG binaries not found under node_modules/.pnpm");
}

async function asPgUser(bin: string, args: string[]): Promise<void> {
  await execFileP("runuser", ["-u", "atomspg", "--", bin, ...args], {
    env: { ...process.env, LC_ALL: "C" },
  });
}

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name} ${extra}`);
  }
}

async function waitHealthz(proc: ChildProcess): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error(`server exited early: ${proc.exitCode}`);
    try {
      const r = await fetch(`${BASE}/healthz`);
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not become healthy in 30s");
}

function cookieOf(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  const first = raw[0];
  if (!first) throw new Error("no set-cookie header");
  return first.split(";")[0]!;
}

async function main() {
  const bin = pgBinDir();
  const dataDir = "/opt/atoms-test-scratch/atoms-pgdata-test"; // 同理: 数据目录须在 atomspg 可达路径; 迁盘面避 512MB tmpfs 写满 (ui-fullchain 先例)
  await execFileP("rm", ["-rf", dataDir]);
  await execFileP("mkdir", ["-p", dataDir]);
  await execFileP("chown", ["-R", "atomspg:atomspg", dataDir]);
  await asPgUser(path.join(bin, "initdb"), ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPgUser(path.join(bin, "pg_ctl"), [
    "-D", dataDir,
    "-o", `-p ${PG_PORT} -k /tmp -h 127.0.0.1`,
    "-l", path.join(dataDir, "pg.log"),
    "start",
  ]);
  // 二进制集不含 createdb/psql, 建库走 pg 客户端连维护库执行
  const admin = new pg.Pool({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.query("create database atoms_platform");
  await admin.end();
  console.log("postgres cluster started (manual, D4 route)");

  // 迁移实跑 (用 server 自己的 migrate 模块)
  process.env["DATABASE_URL"] = DB_URL;
  const { createPool } = await import("../src/db/pool.js");
  const { runMigrations } = await import("../src/db/migrate.js");
  const pool = createPool(DB_URL);
  const applied = await runMigrations(pool);
  check("migration applied 0001_init.sql", applied.includes("0001_init.sql"), JSON.stringify(applied));
  const again = await runMigrations(pool);
  check("migration idempotent (second run applies nothing)", again.length === 0);
  const { rows } = await pool.query(
    "select count(*)::int as n from information_schema.tables where table_schema='public'",
  );
  check("platform tables created (>=17)", (rows[0]?.n ?? 0) >= 17, `n=${rows[0]?.n}`);
  await pool.end();

  // 拉起 server
  const masterKey = Buffer.alloc(32, 7).toString("base64");
  const proc = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: serverDir,
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      MASTER_KEY: masterKey,
      PORT: String(HTTP_PORT),
      HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));

  try {
    await waitHealthz(proc);

    const ready = await fetch(`${BASE}/readyz`);
    check("GET /readyz 200", ready.status === 200);

    // 游客会话
    const guest = await fetch(`${BASE}/api/auth/guest`, { method: "POST" });
    check("POST /api/auth/guest 201", guest.status === 201, `got ${guest.status}`);
    const guestCookie = cookieOf(guest);
    const guestBody = (await guest.json()) as { data: { user: { role: string }; csrfToken: string } };
    check("guest role=guest", guestBody.data.user.role === "guest");
    const anonCookie = guestCookie;
    const csrf = guestBody.data.csrfToken;
    const meGuest = await fetch(`${BASE}/api/me`, { headers: { cookie: guestCookie } });
    check("GET /api/me (guest) 200", meGuest.status === 200);

    // CSRF: 无令牌写项目 -> 403; 带令牌 -> 201; 同 clientId 重复 -> 同一项目
    const clientId = randomUUID();
    const noCsrf = await fetch(`${BASE}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: anonCookie },
      body: JSON.stringify({ clientId, name: "待办应用" }),
    });
    check("POST /api/projects without CSRF 403", noCsrf.status === 403, `got ${noCsrf.status}`);

    const create1 = await fetch(`${BASE}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: anonCookie, "x-atoms-csrf": csrf },
      body: JSON.stringify({ clientId, name: "待办应用" }),
    });
    check("POST /api/projects with CSRF 201", create1.status === 201, `got ${create1.status}`);
    const p1 = (await create1.json()) as { data: { project: { id: string } } };

    const create2 = await fetch(`${BASE}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: anonCookie, "x-atoms-csrf": csrf },
      body: JSON.stringify({ clientId, name: "待办应用" }),
    });
    const p2 = (await create2.json()) as { data: { project: { id: string } } };
    check("clientId idempotent (same project id)", p1.data.project.id === p2.data.project.id);

    const list = await fetch(`${BASE}/api/projects`, { headers: { cookie: anonCookie } });
    const listBody = (await list.json()) as { data: { items: unknown[] } };
    check("GET /api/projects lists 1 project", listBody.data.items.length === 1);

    // SSE 长补发契约 (全链路梳理 A-01): 项目累计事件 >500 条时, 以
    // after=0 重连须补发全部存量事件 — 旧实现单页 500 上限使第 501 条
    // 起静默丢失。直插 620 条事件后读流计数, 须全量、无重复、达尾 seq。
    {
      const db = new pg.Pool({ connectionString: DB_URL });
      const pid = p1.data.project.id;
      await db.query(
        `with upd as (update projects set event_seq = event_seq + 620 where id = $1 returning event_seq)
         insert into events (project_id, seq, run_id, type, agent, data)
         select $1, upd.event_seq - 620 + g, null, 'run.status', null, '{}'::jsonb
           from upd, generate_series(1, 620) as g`,
        [pid],
      );
      const seqRow = await db.query<{ event_seq: string }>(
        "select event_seq from projects where id = $1", [pid]);
      const lastSeq = Number(seqRow.rows[0]!.event_seq);
      await db.end();
      check("A-01 夹具事件已落库 (event_seq=620)", lastSeq === 620, `seq=${lastSeq}`);

      const ctrl = new AbortController();
      const resp = await fetch(`${BASE}/api/projects/${pid}/events?after=0`, {
        headers: { cookie: anonCookie }, signal: ctrl.signal,
      });
      check("A-01 SSE 连接 200", resp.status === 200, `got ${resp.status}`);
      const ids: number[] = [];
      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      const deadline = Date.now() + 15_000;
      try {
        while (ids.length < 620 && Date.now() < deadline) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let at: number;
          while ((at = buf.indexOf("\n\n")) >= 0) {
            const frame = buf.slice(0, at);
            buf = buf.slice(at + 2);
            const m = frame.match(/^id: (\d+)$/m);
            if (m) ids.push(Number(m[1]));
          }
        }
      } finally {
        ctrl.abort();
        await reader.cancel().catch(() => undefined);
      }
      check("A-01 >500 事件重连补发全量 (620 条)", ids.length === 620, `got ${ids.length}`);
      check("A-01 补发无重复且达尾 seq",
        new Set(ids).size === ids.length && Math.max(...ids) === 620,
        `unique=${new Set(ids).size} max=${ids.length ? Math.max(...ids) : 0}`);
    }

    // 上传白名单两面 (全链路梳理 F-UI-09): .jpeg 与 .jpg 同族须放行,
    // 名单外仍拒 (服务端 ALLOWED_EXTS 与前端 accept 逐项同集)。
    {
      const up = async (name: string) => {
        const fd = new FormData();
        fd.append("file", new File([new Uint8Array([1, 2, 3])], name));
        return fetch(`${BASE}/api/projects/${p1.data.project.id}/files`, {
          method: "POST", headers: { cookie: anonCookie, "x-atoms-csrf": csrf }, body: fd,
        });
      };
      const jpeg = await up("ref.jpeg");
      check("F-UI-09 .jpeg 上传放行 201", jpeg.status === 201, `got ${jpeg.status}`);
      const exe = await up("evil.exe");
      check("F-UI-09 名单外 .exe 仍拒 422", exe.status === 422, `got ${exe.status}`);
    }

    // 登出后 /api/me -> 401 (登出本身是写操作, 需 csrf)
    const logout = await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: anonCookie, "x-atoms-csrf": csrf },
    });
    check("POST /api/auth/logout 204", logout.status === 204, `got ${logout.status}`);
    const meAfter = await fetch(`${BASE}/api/me`, { headers: { cookie: anonCookie } });
    check("GET /api/me after logout 401", meAfter.status === 401, `got ${meAfter.status}`);
  } finally {
    proc.kill("SIGTERM");
    await asPgUser(path.join(bin, "pg_ctl"), ["-D", dataDir, "-m", "fast", "stop"]).catch(() => undefined);
  }

  console.log(failures === 0 ? "ALL INTEGRATION CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
