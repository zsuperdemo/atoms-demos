-- 上传白名单三面同集 (全链路梳理 F-UI-09): 服务端 ALLOWED_EXTS 与前端
-- accept 已补 jpeg, 本迁移同步 files.ext 的 CHECK 约束 — 白名单在路由、
-- 前端、DB 约束三处落点必须同集, 缺一面即在落库面以 500 形态失败。
alter table files drop constraint files_ext_check;
alter table files add constraint files_ext_check
  check (ext in ('png','jpg','jpeg','md','txt','csv'));
