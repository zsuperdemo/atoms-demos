// 错误代数 (v4 定案 4.3, G-08 处置后口径): 全系统唯一错误表达。
// 错误以 throw AppError 贯穿服务层, HTTP 层统一翻译为 ErrorBody;
// 定案原设的 Result 返回值形态从未接线, 已摘除 (见 GAP-INVENTORY G-08)。

export const ERROR_CODES = {
  UNAUTHENTICATED: { http: 401, retryable: false },
  FORBIDDEN: { http: 403, retryable: false },
  NOT_FOUND: { http: 404, retryable: false },
  VALIDATION_FAILED: { http: 422, retryable: false },
  EMAIL_TAKEN: { http: 409, retryable: false },
  INVALID_CREDENTIALS: { http: 401, retryable: false },
  CONFLICT_VERSION: { http: 409, retryable: false },
  RUN_ACTIVE: { http: 409, retryable: false },
  RATE_LIMITED: { http: 429, retryable: true },
  QUOTA_EXCEEDED: { http: 429, retryable: false },
  INTERNAL: { http: 500, retryable: true },
  LLM_UPSTREAM: { http: 502, retryable: true },
  STEP_LIMIT_EXCEEDED: { http: 500, retryable: false },
  QA_FAILED: { http: 500, retryable: false },
  DB_UNAVAILABLE: { http: 503, retryable: true },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly http: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    const meta = ERROR_CODES[code];
    this.http = meta.http;
    this.retryable = meta.retryable;
    this.details = details;
  }
}

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown; requestId: string };
}
