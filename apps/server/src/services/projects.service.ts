import { AppError, type CreateProjectInput, type ProjectSummaryDTO } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { ProjectsRepo } from "../db/repositories/projects.repo.js";
import { encryptSecret, randomHex } from "../lib/crypto.js";

/** P0 只建项目空壳: 行落库 + 项目库凭据生成加密; 沙箱与生成管线在 P1。 */
export class ProjectsService {
  constructor(
    private readonly projects: ProjectsRepo,
    private readonly settings: Settings,
  ) {}

  async create(ownerId: string, input: CreateProjectInput): Promise<ProjectSummaryDTO> {
    const existing = await this.projects.findByClientId(ownerId, input.clientId);
    if (existing) return existing; // clientId 幂等: 重复提交返回同一项目
    const id = randomHex(4); // 8 位 hex
    const dbPassword = randomHex(32);
    return this.projects.create({
      id,
      ownerId,
      name: input.name ?? "未命名项目",
      templateId: input.templateId ?? null,
      clientId: input.clientId,
      dbRole: `p_${id}`,
      dbPasswordEnc: encryptSecret(this.settings.storage.masterKey, dbPassword),
    });
  }

  /** 归属校验单点: 不存在与非本人项目统一 404, 不泄露存在性。 */
  async getOwned(ownerId: string, id: string): Promise<ProjectSummaryDTO> {
    const project = await this.projects.findOwned(ownerId, id);
    if (!project) throw new AppError("NOT_FOUND", "项目不存在");
    return project;
  }

  async list(ownerId: string): Promise<ProjectSummaryDTO[]> {
    return this.projects.listByOwner(ownerId);
  }
}
