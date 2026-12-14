-- Atoms-Demo 平台库 atoms_platform 初始迁移 (P0)
-- 基线: v3 第十一章 DDL; v4 定案修正:
--   - 删除 users.github_id (GitHub OAuth 移出本次范围, 定案 3.2)
--   - runs.status 加 CHECK 约束 (定案 4.3 状态命名对齐)
--   - sessions 增 csrf_hash (同步令牌只存哈希)

create extension if not exists citext;
create extension if not exists pgcrypto;

create table users (
  id               uuid primary key default gen_random_uuid(),
  email            citext unique,
  password_hash    text,
  name             text not null,
  role             text not null default 'user' check (role in ('user','guest','admin')),
  daily_budget_cny numeric(8,2) not null default 10,
  guest_expires_at timestamptz,
  created_at       timestamptz not null default now()
);

create table sessions (
  id_hash    bytea primary key,
  csrf_hash  bytea not null,
  user_id    uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  ip         inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index on sessions (user_id);
create index on sessions (expires_at);

create table projects (
  id                 char(8) primary key,
  owner_id           uuid not null references users(id) on delete cascade,
  name               text not null,
  slug               text unique,
  template_id        text,
  client_id          uuid not null,
  status             text not null default 'draft' check (status in ('draft','building','ready','error')),
  db_role            text not null unique,
  db_password_enc    bytea not null,
  settings           jsonb not null default '{}',
  current_version_no int,
  event_seq          bigint not null default 0,
  thumbnail_path     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
create index on projects (owner_id, updated_at desc) where deleted_at is null;
create unique index on projects (owner_id, client_id);

create table runs (
  id         uuid primary key default gen_random_uuid(),
  project_id char(8) not null references projects(id) on delete cascade,
  kind       text not null check (kind in ('create','iterate','fix','question')),
  status     text not null check (status in (
               'queued','routing','planning_prd','awaiting_prd','planning_spec',
               'awaiting_spec','building','awaiting_destructive','verifying',
               'repairing','delivering','answering',
               'succeeded','succeeded_with_issues','failed','cancelled')),
  state      jsonb not null default '{}',
  budget_cny numeric(8,2) not null,
  cost_cny   numeric(10,4) not null default 0,
  trace_id   text,
  error      jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at   timestamptz
);
-- 项目级单活跃 run 约束: 终态之外至多一行 (v4 定案 4.3; 审批等待不锁项目的解耦在 P1 落地)
create unique index runs_one_active_per_project on runs (project_id)
  where status not in ('succeeded','succeeded_with_issues','failed','cancelled');
create index on runs (project_id, created_at desc);
create index on runs (created_at);

create table messages (
  id          uuid primary key,
  project_id  char(8) not null references projects(id) on delete cascade,
  run_id      uuid references runs(id) on delete set null,
  role        text not null check (role in ('user','agent','system')),
  agent       text check (agent in ('mike','emma','bob','alex','qa')),
  content     text not null,
  attachments jsonb not null default '[]',
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index on messages (project_id, created_at);
create index on messages (project_id) where role = 'user' and consumed_at is null;

create table run_steps (
  run_id        uuid not null references runs(id) on delete cascade,
  step_key      text not null,
  agent         text not null,
  kind          text not null check (kind in ('llm','tool','gate')),
  status        text not null check (status in ('started','completed','failed')),
  input         jsonb,
  output        jsonb,
  error_class   text,
  model         text,
  ttft_ms       int,
  tokens_in     int,
  tokens_out    int,
  tokens_cached int,
  cost_cny      numeric(10,4),
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  primary key (run_id, step_key)
);

create table events (
  project_id char(8) not null references projects(id) on delete cascade,
  seq        bigint not null,
  run_id     uuid,
  type       text not null,
  agent      text,
  data       jsonb not null,
  ts         timestamptz not null default now(),
  primary key (project_id, seq)
);
create index on events (ts);

create table artifacts (
  id          uuid primary key default gen_random_uuid(),
  project_id  char(8) not null references projects(id) on delete cascade,
  run_id      uuid not null references runs(id) on delete cascade,
  kind        text not null check (kind in ('prd','spec','qa_report')),
  version     int not null,
  content     jsonb not null,
  speculative boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (project_id, kind, version)
);

create table approvals (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references runs(id) on delete cascade,
  kind        text not null check (kind in ('prd','spec','destructive_migration')),
  artifact_id uuid references artifacts(id),
  payload     jsonb not null default '{}',
  decision    text check (decision in ('approve','revise','reject')),
  feedback    text,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index approvals_one_open_per_run on approvals (run_id) where decision is null;

create table db_snapshots (
  id           uuid primary key default gen_random_uuid(),
  project_id   char(8) not null references projects(id) on delete cascade,
  migration_no int not null,
  path         text not null,
  bytes        bigint not null,
  created_at   timestamptz not null default now()
);
create index on db_snapshots (project_id, migration_no, created_at desc);

create table versions (
  project_id     char(8) not null references projects(id) on delete cascade,
  no             int not null,
  commit_sha     char(40) not null,
  migration_no   int not null default 0,
  run_id         uuid references runs(id) on delete set null,
  source         text not null check (source in ('agent','manual','restore')),
  summary        text not null,
  thumbnail_path text,
  created_at     timestamptz not null default now(),
  primary key (project_id, no)
);

create table sandboxes (
  project_id     char(8) primary key references projects(id) on delete cascade,
  container_id   text,
  ip             inet unique,
  status         text not null check (status in ('creating','starting','ready','sleeping','stopped','error')),
  crash_count    int not null default 0,
  last_active_at timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on sandboxes (status, last_active_at);

create table deployments (
  id           uuid primary key default gen_random_uuid(),
  project_id   char(8) not null references projects(id) on delete cascade,
  version_no   int not null,
  release_path text,
  container_id text,
  ip           inet,
  status       text not null check (status in ('queued','building','starting','live','failed','superseded','offline')),
  error        jsonb,
  created_at   timestamptz not null default now(),
  live_at      timestamptz
);
create unique index deployments_one_live on deployments (project_id) where status = 'live';

create table jobs (
  id           bigserial primary key,
  kind         text not null check (kind in ('run','publish','restore','purge')),
  ref_id       text not null,
  status       text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts     int not null default 0,
  max_attempts int not null default 5,
  run_after    timestamptz not null default now(),
  locked_by    text,
  lease_until  timestamptz,
  last_error   text,
  created_at   timestamptz not null default now()
);
create index jobs_ready on jobs (run_after, id) where status = 'queued';
create index jobs_lease on jobs (lease_until) where status = 'running';
create unique index jobs_one_open_per_ref on jobs (kind, ref_id) where status in ('queued','running');

create table share_links (
  id         uuid primary key default gen_random_uuid(),
  project_id char(8) not null references projects(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table templates (
  id          text primary key,
  name        text not null,
  description text not null,
  prompt      text not null,
  cover_path  text,
  sort        int not null default 0
);

create table audit_log (
  id         bigserial primary key,
  user_id    uuid,
  project_id char(8),
  action     text not null,
  detail     jsonb not null default '{}',
  ip         inet,
  created_at timestamptz not null default now()
);
create index on audit_log (project_id, created_at desc);
