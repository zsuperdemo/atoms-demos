import type { Settings } from "../config/settings.js";
import { appTokenFor } from "../lib/app-token.js";

/**
 * 沙箱启动参数单点: 应用令牌 (项目级 HMAC 派生) 与平台内部数据 API 地址。
 * 沙箱与平台同机, 内部面恒走本机回环 + 平台监听端口 (HOST 为 0.0.0.0 的
 * 容器形态同样成立)。构建 / 修复 / 回滚 / 手动重启 / 反代唤醒五处启动
 * 一律取本函数, 不各自拼一份。
 */
export function sandboxStartOpts(
  settings: Settings, projectId: string,
): { appToken: string; platformInternalUrl: string } {
  return {
    appToken: appTokenFor(settings.storage.masterKey, projectId),
    platformInternalUrl: `http://127.0.0.1:${settings.server.port}`,
  };
}
