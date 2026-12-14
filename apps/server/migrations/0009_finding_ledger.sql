-- 发布门增强包 E-08 放行治理:
-- 1) security_scans 增放行理由留痕列 (publish_anyway 时必填枚举, 路由与
--    服务双层校验; 其余 decision 为空)。
-- 2) scan_finding_ledger: 项目级发现账本 — fix-later/urgent 放行的发现
--    以 open 状态登记形成待复扫清单, 复扫不再出现即销账 (行删除);
--    false-positive 放行的发现以 baselined 状态登记, 后续扫描按指纹
--    过滤不再报。指纹 = sha256(rule|file|sha256(命中值)), 不含凭据明文。
alter table security_scans add column if not exists anyway_reason text;
alter table security_scans add column if not exists anyway_note text;
alter table security_scans drop constraint if exists security_scans_anyway_reason_check;
alter table security_scans add constraint security_scans_anyway_reason_check
  check (anyway_reason is null or anyway_reason in ('fix-later','false-positive','urgent'));

create table if not exists scan_finding_ledger (
  project_id text not null references projects(id) on delete cascade,
  finding_hash text not null,
  rule text not null,
  file text not null,
  snippet text not null,
  severity text not null,
  category text not null,
  state text not null check (state in ('open','baselined')),
  reason text not null check (reason in ('fix-later','false-positive','urgent')),
  note text,
  version_no integer not null,
  scan_id uuid references security_scans(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (project_id, finding_hash)
);
create index if not exists scan_finding_ledger_project_idx
  on scan_finding_ledger (project_id, state);
