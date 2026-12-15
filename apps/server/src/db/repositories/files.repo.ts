import type { Db } from "../pool.js";
import type { FileDTO } from "@atoms/shared";

interface FileRow {
  id: string;
  project_id: string;
  name: string;
  ext: string;
  size_bytes: string;
  sha256: string;
  storage_path: string;
  created_at: Date;
}

const toDTO = (r: FileRow): FileDTO => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  ext: r.ext,
  sizeBytes: Number(r.size_bytes),
  sha256: r.sha256,
  createdAt: r.created_at.toISOString(),
});

/** 参考文件账 (N07): 元数据入平台库, 内容存项目文件区 (storage_path)。 */
export class FilesRepo {
  constructor(private readonly db: Db) {}

  async create(input: {
    projectId: string;
    name: string;
    ext: string;
    sizeBytes: number;
    sha256: string;
    storagePath: string;
  }): Promise<FileDTO> {
    const { rows } = await this.db.query<FileRow>(
      `insert into files (project_id, name, ext, size_bytes, sha256, storage_path)
       values ($1, $2, $3, $4, $5, $6) returning *`,
      [input.projectId, input.name, input.ext, input.sizeBytes, input.sha256, input.storagePath],
    );
    return toDTO(rows[0]!);
  }

  async listByProject(projectId: string, limit = 50): Promise<FileDTO[]> {
    const { rows } = await this.db.query<FileRow>(
      "select * from files where project_id = $1 order by created_at desc limit $2",
      [projectId, limit],
    );
    return rows.map(toDTO);
  }

  /** 带落盘路径的参考文件列表 (BE-P1-02): 供 createRun 读取文本类参考文件的受限预览。 */
  async listWithPathsByProject(
    projectId: string,
    limit = 10,
  ): Promise<(FileDTO & { storagePath: string })[]> {
    const { rows } = await this.db.query<FileRow>(
      "select * from files where project_id = $1 order by created_at desc limit $2",
      [projectId, limit],
    );
    return rows.map((r) => ({ ...toDTO(r), storagePath: r.storage_path }));
  }
}
