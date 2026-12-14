import type { MeDTO, ProjectSummaryDTO, UserDTO } from "@atoms/shared";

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
};
