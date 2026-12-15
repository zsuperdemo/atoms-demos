// 构建期媒体同步: 从 docs/submission-video/ 复制演示视频与封面到 dist/media/,
// 让 8.7 MiB 原片在 Git 仓库中只存一份, 运行时由单端口静态中间件以 HTTP 206 流式提供。
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.resolve(webDir, "../../docs/submission-video");
const targetDir = path.join(webDir, "dist/media");
const FILES = ["atoms-demo-intro.mp4", "atoms-demo-poster.png", "atoms-demo-intro.vtt"];

const available = FILES.filter((name) => existsSync(path.join(sourceDir, name)));
if (available.length > 0) {
  mkdirSync(targetDir, { recursive: true });
  for (const name of available) {
    copyFileSync(path.join(sourceDir, name), path.join(targetDir, name));
  }
}
