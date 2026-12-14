-- 无登录注册口径终局 (用户 2026-12-15 令, ADR-EG-3): 飞书需求从未要求
-- 账号体系, register/login 接口已删除, users.password_hash 自此无任何
-- 写入与读取路径, 删列收尾。users 表与 email 列保留: users 是项目与
-- 会话的所有者锚点 (owner_id/user_id 外键), email 在匿名口径下恒 NULL,
-- UserDTO.email 契约保持 nullable 不动。
alter table users drop column if exists password_hash;
