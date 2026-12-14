// Settings 校验单元 (CS-S2): 纯函数面, 不连 DB 不起服务。
// 覆盖: 必填/格式/值域的点名报错, 以及本轮补齐的两处交叉校验 —
// 沙箱端口段起止倒置、角色模型超长值 (此前分别为运行时误报与静默丢弃)。
import { costCnyFor, loadSettings, modelForRole } from "../src/config/settings.js";

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name} ${extra}`);
  }
}

const KEY32 = Buffer.alloc(32, 7).toString("base64");
function baseEnv(): NodeJS.ProcessEnv {
  return { DATABASE_URL: "postgres://u:p@127.0.0.1:1/db", MASTER_KEY: KEY32 };
}
function thrown(env: NodeJS.ProcessEnv): string {
  try {
    loadSettings(env);
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// 1. 最小合法 env: 默认值成形
{
  const s = loadSettings(baseEnv());
  check("最小 env 加载成功且端口段默认有序", s.sandbox.portStart <= s.sandbox.portEnd);
  check("pathEnv 捕获为字符串 (CS-S6)", typeof s.sandbox.pathEnv === "string");
}

// 2. 必填与格式: 点名报错
check("缺 DATABASE_URL 点名", thrown({ MASTER_KEY: KEY32 }).includes("DATABASE_URL"));
check("MASTER_KEY 长度错点名", thrown({ DATABASE_URL: "postgres://u:p@h/db", MASTER_KEY: Buffer.alloc(8).toString("base64") }).includes("MASTER_KEY"));
check("PORT 越界点名", thrown({ ...baseEnv(), PORT: "70000" }).includes("PORT"));

// 3. CS-S2(a): 端口段倒置在加载期点名, 不留到运行时误报账本已满
check(
  "端口段倒置点名双键",
  thrown({ ...baseEnv(), SANDBOX_PORT_START: "19500", SANDBOX_PORT_END: "19100" })
    .includes("SANDBOX_PORT_START") && thrown({ ...baseEnv(), SANDBOX_PORT_START: "19500", SANDBOX_PORT_END: "19100" }).includes("SANDBOX_PORT_END"),
);

// 4. CS-S2(b): 角色模型超长值点名, 不静默丢弃
check(
  "角色模型超长点名",
  thrown({ ...baseEnv(), LLM_MODEL_EMMA: "m".repeat(121) }).includes("LLM_MODEL_EMMA"),
);
{
  const s = loadSettings({ ...baseEnv(), LLM_MODEL_EMMA: "model-emma-x" });
  check("角色模型合法值落表且解析优先", modelForRole(s, "emma") === "model-emma-x");
  check("未配角色回落默认模型", modelForRole(s, "alex") === s.llm.model);
}

// 4b. B1 按段超时: 默认值按实测标定 / env 覆盖 / 越界点名
{
  const s = loadSettings(baseEnv());
  check("按段超时默认值 (prd 120s / spec 180s / build 300s / iteration 120s)",
    s.llm.timeouts.prd === 120_000 && s.llm.timeouts.spec === 180_000
    && s.llm.timeouts.build === 300_000 && s.llm.timeouts.iteration === 120_000,
    JSON.stringify(s.llm.timeouts));
  const s2 = loadSettings({ ...baseEnv(), LLM_TIMEOUT_BUILD_MS: "45000" });
  check("LLM_TIMEOUT_BUILD_MS 覆盖落值且他段不受影响",
    s2.llm.timeouts.build === 45_000 && s2.llm.timeouts.prd === 120_000);
  check("按段超时越界点名",
    thrown({ ...baseEnv(), LLM_TIMEOUT_SPEC_MS: "10" }).includes("LLM_TIMEOUT_SPEC_MS"));
}

// 4c. B3 沙箱池大小: 默认 2 / 覆盖 / 越界点名
{
  const s = loadSettings(baseEnv());
  check("沙箱池默认大小 2", s.sandbox.poolSize === 2, String(s.sandbox.poolSize));
  check("SANDBOX_POOL_SIZE=0 关闭池落值",
    loadSettings({ ...baseEnv(), SANDBOX_POOL_SIZE: "0" }).sandbox.poolSize === 0);
  check("沙箱池越界点名",
    thrown({ ...baseEnv(), SANDBOX_POOL_SIZE: "99" }).includes("SANDBOX_POOL_SIZE"));
}

// 5. 单价表: 坏条目点名; 默认表折算可用
check(
  "单价表坏条目点名",
  thrown({ ...baseEnv(), LLM_MODEL_PRICES: JSON.stringify({ m: { promptPerMillion: -1, completionPerMillion: 1 } }) })
    .includes("LLM_MODEL_PRICES"),
);
{
  const s = loadSettings(baseEnv());
  const c = costCnyFor(s, "claude-haiku-4-5", 1_000_000, 1_000_000);
  check("默认单价表折算 (7 + 35 = 42)", Math.abs(c - 42) < 1e-9, `got ${c}`);
  check("表外模型记账为 0", costCnyFor(s, "no-such-model", 100, 100) === 0);
}

// 9. E-06 熵阈值: 默认 4.5 / env 覆盖 / 非数与越界点名 (floatIn 口径)
{
  const s = loadSettings(baseEnv());
  check("熵阈值默认 4.5", s.scan.entropyThreshold === 4.5, String(s.scan.entropyThreshold));
}
{
  const s = loadSettings({ ...baseEnv(), SCAN_ENTROPY_THRESHOLD: "5.1" });
  check("熵阈值 env 覆盖生效", s.scan.entropyThreshold === 5.1, String(s.scan.entropyThreshold));
}
check("熵阈值非数点名", thrown({ ...baseEnv(), SCAN_ENTROPY_THRESHOLD: "abc" }).includes("SCAN_ENTROPY_THRESHOLD"));
check("熵阈值越界点名", thrown({ ...baseEnv(), SCAN_ENTROPY_THRESHOLD: "9" }).includes("SCAN_ENTROPY_THRESHOLD"));

console.log(failures === 0 ? "\nSETTINGS UNIT ALL GREEN" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
