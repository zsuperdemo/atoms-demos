-- P2: 版本对话锚点 (N12) + 发布面 (deployments.url) + 安全扫描留痕账。
alter table versions add column anchor_message_id uuid;
alter table deployments add column url text;

create table security_scans (
  id           uuid primary key default gen_random_uuid(),
  project_id   char(8) not null references projects(id) on delete cascade,
  version_no   int not null,
  findings     jsonb not null default '[]'::jsonb,
  -- clean = 无发现已发布; blocked = 有发现被门拦下; publish_anyway = 显式确认放行 (留痕);
  -- resolved = 发现清除后复扫通过发布
  decision     text not null check (decision in ('clean','blocked','publish_anyway','resolved')),
  created_at   timestamptz not null default now()
);
create index on security_scans (project_id, created_at desc);
