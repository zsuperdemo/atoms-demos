# template/ — 生成应用模板 (占位)

生成应用的固定全栈模板 (React + Hono + Postgres) 本体在 P1/P2 批次实现,
此处先占位以锁定仓库结构。

定案约束 (v4 定案稿 5.4):
- 模板内置 DESIGN.md 与 CSS 变量文件, 列入受保护文件清单, 生成 Agent 不可改
- 只有 api.ts 等确定性产物由 codegen 派生; pages/components 由 Alex 生成,
  样式只许引用 token 变量, 禁止新造色值/字号/圆角
