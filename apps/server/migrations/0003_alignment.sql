-- P1 对齐附录净调整: files 表 (N07) + versions 版本卡四要素数据面 (N03)。
-- 增量迁移, 不回改 0001/0002 (附录 3.4)。

create table files (
  id           uuid primary key default gen_random_uuid(),
  project_id   char(8) not null references projects(id) on delete cascade,
  run_id       uuid references runs(id) on delete set null,
  name         text not null,
  ext          text not null check (ext in ('png','jpg','md','txt','csv')),
  size_bytes   bigint not null,
  sha256       char(64) not null,
  storage_path text not null,
  created_at   timestamptz not null default now()
);
create index on files (project_id, created_at desc);

-- 版本卡四要素 (N03): 描述复用 summary; 补 Git 分支 / 测试结果 / 预览链接
alter table versions add column branch text;
alter table versions add column test_result jsonb;
alter table versions add column preview_url text;
