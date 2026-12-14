-- 发布门增强包 E-07: security_scans.decision 增 warnings 一值 —
-- 无 critical 但有 high 及以下发现时直接发布, 发现留痕不阻断。
alter table security_scans drop constraint if exists security_scans_decision_check;
alter table security_scans add constraint security_scans_decision_check
  check (decision in ('clean','blocked','publish_anyway','resolved','warnings'));
