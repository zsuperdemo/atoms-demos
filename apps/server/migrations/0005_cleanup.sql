-- 半成品统一收尾 (G-07/G-10/G-18, 2026-12-15): 删除从未被代码读写的
-- jobs 表与 runs.trace_id 死列; runs.kind CHECK 收窄为代码真实写入的
-- 两值 (create/iterate — repairing 是 run 内状态而非独立 kind,
-- 澄清回合复用普通 run, 见 GAP-INVENTORY G-10 处置)。
drop table if exists jobs;
alter table runs drop column if exists trace_id;
alter table runs drop constraint if exists runs_kind_check;
alter table runs add constraint runs_kind_check check (kind in ('create', 'iterate'));
