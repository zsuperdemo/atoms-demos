import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 平台自有路径统一代理到 server: /api/ (接口)、/p/ (生成应用的预览与发布
// 地址, 由平台反代到沙箱)、/readyz (就绪探针)。开发与本地预览同一张表,
// 浏览器始终只面对一个源; 部署形态不经 vite, 由 server 单端口托管界面。
//
// 键写成带 ^ 的正则并以斜杠收尾: vite 对普通字符串键做前缀匹配, "/p" 会把
// 界面自己的地址 /projects/<id> 一并吞给 server — 在工作区刷新或直接打开
// 该地址就是 404。
const target = "http://127.0.0.1:8080";
const proxy = { "^/api/": target, "^/p/": target, "^/readyz$": target };

// cors: false — 跨源策略只由 server 决定, vite 不代答。生成应用跑在不透明源
// (CSP sandbox), 它调自己的接口是 Origin: null 的跨源请求; vite 默认的 CORS
// 中间件会抢先应答预检且不认这个源, 预览里的新增/编辑/删除就全被浏览器拦下
// (读请求不走预检, 所以页面能显示却写不进去)。
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy, cors: false },
  preview: { port: 4173, proxy, cors: false },
});
