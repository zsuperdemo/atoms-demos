import type {
  ApprovalDTO, ArtifactDTO, FileDTO, MeDTO, MessageDTO, ProjectDetailDTO,
  ProjectSummaryDTO, PublishAnywayReason, PublishResultDTO, RunDTO, UserDTO, VersionDTO,
  VersionFilesResponseDTO,
} from "@atoms/shared";

// 平台 API 客户端: 会话靠 Cookie (credentials: include), 写操作带 X-Atoms-CSRF。
let csrfToken: string | null = null;

export function setCsrf(token: string | null) {
  csrfToken = token;
}

interface ApiErrorBody {
  error?: { code: string; message: string; details?: unknown; requestId?: string };
}

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly http: number,
    /** 服务端请求号与结构化细节 (审查 F4-11): 旧实现本地类型把这两个
     * 字段丢弃, 报错时无从按 requestId 对服务端日志。 */
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function toClientError(json: ApiErrorBody, res: Response): ApiClientError {
  return new ApiClientError(
    json.error?.code ?? "INTERNAL",
    json.error?.message ?? res.statusText,
    res.status,
    json.error?.requestId,
    json.error?.details,
  );
}

/** 响应体解析带保护 (审查 F4-11): 非 JSON 响应 (如网关 HTML 错误页)
 * 旧实现让 res.json() 的 SyntaxError 冒充业务错误; 解析失败按空体处理,
 * 由状态码与 statusText 构造错误。 */
async function jsonOf<T>(res: Response): Promise<T> {
  return (await res.json().catch(() => ({}))) as T;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["x-atoms-csrf"] = csrfToken;
  const res = await fetch(path, {
    method,
    headers,
    credentials: "include",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = await jsonOf<{ data?: T } & ApiErrorBody>(res);
  if (!res.ok) {
    throw toClientError(json, res);
  }
  return json.data as T;
}

export const api = {
  me: () => call<MeDTO>("GET", "/api/me"),
  guest: () => call<{ user: UserDTO; csrfToken: string }>("POST", "/api/auth/guest"),
  logout: () => call<void>("POST", "/api/auth/logout"),
  listProjects: () => call<{ items: ProjectSummaryDTO[]; nextCursor: string | null }>("GET", "/api/projects"),
  // clientId 由调用方按「意图」持有并在重试时复用 (审查 F4-5/F5-10):
  // 旧实现每次调用现生成, 服务端幂等键形同虚设 — 网络重试会重复建
  // 项目/重复起 run。未传时才现生成 (单次意图)。
  createProject: (name: string, clientId?: string) =>
    call<{ project: ProjectSummaryDTO }>("POST", "/api/projects", {
      clientId: clientId ?? crypto.randomUUID(),
      name,
    }),
  projectDetail: (id: string) => call<ProjectDetailDTO>("GET", `/api/projects/${id}/detail`),
  projectMessages: (id: string) => call<{ items: MessageDTO[] }>("GET", `/api/projects/${id}/messages`),
  createRun: (id: string, requirement: string, autoApprove: boolean, leadAgent?: string, clientId?: string) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs`, {
      clientId: clientId ?? crypto.randomUUID(),
      requirement,
      autoApprove,
      ...(leadAgent ? { leadAgent } : {}),
    }),
  getRun: (id: string, runId: string) =>
    call<{ run: RunDTO; artifacts: ArtifactDTO[]; approvals: ApprovalDTO[] }>(
      "GET", `/api/projects/${id}/runs/${runId}`,
    ),
  decide: (id: string, runId: string, approvalId: string, decision: "approve" | "reject", target?: "prd" | "spec", feedback?: string) =>
    call<{ approval: ApprovalDTO }>("POST", `/api/projects/${id}/runs/${runId}/approvals/${approvalId}`, {
      decision,
      target,
      // 审查 F4-11: 服务端 schema 有 feedback 而客户端签名缺失, 驳回
      // 理由永远传不过去; 补齐参数, 空时不带字段。
      ...(feedback ? { feedback } : {}),
    }),
  answer: (id: string, runId: string, text: string | null) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs/${runId}/answer`, {
      text: text ?? undefined,
      skip: text === null,
    }),
  stopRun: (id: string, runId: string) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs/${runId}/stop`),
  restartSandbox: (id: string) =>
    call<{ preview: { status: string; url: string } }>("POST", `/api/projects/${id}/sandbox/restart`),
  /** 某一版代码的下载地址 (zip; 浏览器直接当链接用, 会话 cookie 随同源请求带上)。 */
  versionExportUrl: (id: string, no: number) => `/api/projects/${id}/versions/${no}/export`,
  /** 某一版生成代码的只读文件列表。 */
  versionFiles: (id: string, no: number) =>
    call<VersionFilesResponseDTO>("GET", `/api/projects/${id}/versions/${no}/files`),
  rollbackVersion: (id: string, no: number) =>
    call<{ version: VersionDTO }>("POST", `/api/projects/${id}/versions/${no}/rollback`),
  // 发布门: blocked 以 409 + data 返回 (业务结果非异常), 故单独解析不走 call 的抛错路径
  publish: async (id: string, opts: { versionNo?: number; confirmAnyway?: boolean; anywayReason?: PublishAnywayReason; anywayNote?: string }): Promise<PublishResultDTO> => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (csrfToken) headers["x-atoms-csrf"] = csrfToken;
    const res = await fetch(`/api/projects/${id}/publish`, {
      method: "POST", headers, credentials: "include", body: JSON.stringify(opts),
    });
    const json = await jsonOf<{ data?: { publish: PublishResultDTO } } & ApiErrorBody>(res);
    if (json.data?.publish) return json.data.publish;
    throw toClientError(json, res);
  },
  sandboxLogs: (id: string) => call<{ lines: string[] }>("GET", `/api/projects/${id}/sandbox/logs`),
  listFiles: (id: string) => call<{ items: FileDTO[] }>("GET", `/api/projects/${id}/files`),
  uploadFile: async (id: string, file: File): Promise<{ file: FileDTO }> => {
    const form = new FormData();
    form.append("file", file);
    const headers: Record<string, string> = {};
    if (csrfToken) headers["x-atoms-csrf"] = csrfToken;
    const res = await fetch(`/api/projects/${id}/files`, {
      method: "POST", headers, credentials: "include", body: form,
    });
    const json = await jsonOf<{ data?: { file: FileDTO } } & ApiErrorBody>(res);
    if (!res.ok) {
      throw toClientError(json, res);
    }
    return json.data as { file: FileDTO };
  },
};
