import type {
  ApprovalDTO, ArtifactDTO, FileDTO, MeDTO, MessageDTO, ProjectDetailDTO,
  ProjectSummaryDTO, RunDTO, UserDTO, VersionDTO,
} from "@atoms/shared";

export interface PublishResultDTO {
  status: "live" | "blocked";
  versionNo: number;
  url: string | null;
  findings: { file: string; rule: string; snippet: string }[];
  decision: string;
}

// 平台 API 客户端: 会话靠 Cookie (credentials: include), 写操作带 X-Atoms-CSRF。
let csrfToken: string | null = null;

export function setCsrf(token: string | null) {
  csrfToken = token;
}

interface ApiErrorBody {
  error?: { code: string; message: string };
}

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly http: number,
  ) {
    super(message);
  }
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
  const json = (await res.json()) as { data?: T } & ApiErrorBody;
  if (!res.ok) {
    throw new ApiClientError(json.error?.code ?? "INTERNAL", json.error?.message ?? res.statusText, res.status);
  }
  return json.data as T;
}

export const api = {
  me: () => call<MeDTO>("GET", "/api/me"),
  guest: () => call<{ user: UserDTO; csrfToken: string }>("POST", "/api/auth/guest"),
  login: (email: string, password: string) =>
    call<{ user: UserDTO; csrfToken: string }>("POST", "/api/auth/login", { email, password }),
  register: (email: string, password: string, name: string) =>
    call<{ user: UserDTO; csrfToken: string }>("POST", "/api/auth/register", { email, password, name }),
  logout: () => call<void>("POST", "/api/auth/logout"),
  listProjects: () => call<{ items: ProjectSummaryDTO[]; nextCursor: string | null }>("GET", "/api/projects"),
  createProject: (name: string) =>
    call<{ project: ProjectSummaryDTO }>("POST", "/api/projects", {
      clientId: crypto.randomUUID(),
      name,
    }),
  projectDetail: (id: string) => call<ProjectDetailDTO>("GET", `/api/projects/${id}/detail`),
  projectMessages: (id: string) => call<{ items: MessageDTO[] }>("GET", `/api/projects/${id}/messages`),
  createRun: (id: string, requirement: string, autoApprove: boolean, leadAgent?: string) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs`, {
      clientId: crypto.randomUUID(),
      requirement,
      autoApprove,
      ...(leadAgent ? { leadAgent } : {}),
    }),
  getRun: (id: string, runId: string) =>
    call<{ run: RunDTO; artifacts: ArtifactDTO[]; approvals: ApprovalDTO[] }>(
      "GET", `/api/projects/${id}/runs/${runId}`,
    ),
  decide: (id: string, runId: string, approvalId: string, decision: "approve" | "reject", target?: "prd" | "spec") =>
    call<{ approval: ApprovalDTO }>("POST", `/api/projects/${id}/runs/${runId}/approvals/${approvalId}`, {
      decision,
      target,
    }),
  answer: (id: string, runId: string, text: string | null) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs/${runId}/answer`, {
      text: text ?? undefined,
      skip: text === null,
    }),
  stopRun: (id: string, runId: string) =>
    call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs/${runId}/stop`),
  restartSandbox: (id: string) =>
    call<{ preview: { status: string; url: string; port: number } }>("POST", `/api/projects/${id}/sandbox/restart`),
  rollbackVersion: (id: string, no: number) =>
    call<{ version: VersionDTO }>("POST", `/api/projects/${id}/versions/${no}/rollback`),
  // 发布门: blocked 以 409 + data 返回 (业务结果非异常), 故单独解析不走 call 的抛错路径
  publish: async (id: string, opts: { versionNo?: number; confirmAnyway?: boolean }): Promise<PublishResultDTO> => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (csrfToken) headers["x-atoms-csrf"] = csrfToken;
    const res = await fetch(`/api/projects/${id}/publish`, {
      method: "POST", headers, credentials: "include", body: JSON.stringify(opts),
    });
    const json = (await res.json()) as { data?: { publish: PublishResultDTO } } & ApiErrorBody;
    if (json.data?.publish) return json.data.publish;
    throw new ApiClientError(json.error?.code ?? "INTERNAL", json.error?.message ?? res.statusText, res.status);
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
    const json = (await res.json()) as { data?: { file: FileDTO } } & ApiErrorBody;
    if (!res.ok) {
      throw new ApiClientError(json.error?.code ?? "INTERNAL", json.error?.message ?? res.statusText, res.status);
    }
    return json.data as { file: FileDTO };
  },
};
