-- P1 简单核: runs 幂等键与需求原文、审批超时解耦、沙箱子进程形态字段。
-- v4 定案: 4.3 (审批超时释放项目活跃名额, G1)、E3 (幂等键)、第八章沙箱形态本批为子进程。

-- runs: 需求原文 + 提交幂等键 (项目+clientId, E3)
alter table runs add column requirement text;
alter table runs add column client_id uuid;
create unique index runs_client_id_per_project on runs (project_id, client_id)
  where client_id is not null;

-- runs: 审批超时后释放项目单活跃名额 (slot_released=true 的行不再占名额,
-- run 本身保持 awaiting_* 等待迟到审批; 迟到批准时由应用层复查名额)
alter table runs add column slot_released boolean not null default false;
drop index runs_one_active_per_project;
create unique index runs_one_active_per_project on runs (project_id)
  where status not in ('succeeded','succeeded_with_issues','failed','cancelled')
    and not slot_released;

-- approvals: 审批截止与自动批准标记
alter table approvals add column deadline_at timestamptz;
alter table approvals add column auto boolean not null default false;

-- sandboxes: 本批子进程形态 (Docker 形态 P2, 字段并存): 进程/端口/工作目录/预览地址账本 (D3)
alter table sandboxes add column pid int;
alter table sandboxes add column port int;
alter table sandboxes add column workdir text;
alter table sandboxes add column preview_url text;
create unique index sandboxes_port_unique on sandboxes (port) where port is not null;
