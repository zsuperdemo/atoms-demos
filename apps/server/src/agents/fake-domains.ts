import type { FieldSpec, FieldType, Prd } from "@atoms/shared";

/**
 * 确定性领域与语义合成引擎 (DeterministicFakeProvider 核心模块):
 * - 5 套基准模板 (待办/记账/图书/留言/库存) 保持字段名/类型/实体名 100% 兼容;
 * - 16 套常见业务领域模板 (CRM/预约/课程/设备工单/习惯打卡/订单电商/招聘/项目里程碑/菜谱/报销/房源/活动/会议/宠物/旅行/学习笔记);
 * - 上传 CSV 表头解析与样本行类型推断;
 * - 中英文自由描述子句解析与增删改型修订子句解析 (初稿与迭代共用)。
 * 全模块纯函数、零随机、零时钟, 同一需求字节级稳定。
 */
export interface EntityTemplate {
  appTitle: string;
  entityName: string;
  entityLabel: string;
  primaryColor: string;
  fields: FieldSpec[];
}

interface TemplateEntry {
  keywords: RegExp;
  tpl: EntityTemplate;
}

const CANONICAL_TEMPLATES: TemplateEntry[] = [
  {
    keywords: /待办|任务清单|todo/i,
    tpl: {
      appTitle: "待办事项应用",
      entityName: "task",
      entityLabel: "任务",
      primaryColor: "#13524E",
      fields: [
        { name: "title", label: "标题", type: "text", required: true, placeholder: "例如：整理周报并发送给团队" },
        { name: "done", label: "已完成", type: "boolean", required: false },
        { name: "due_date", label: "截止日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /记账|账单|消费|支出|收入/,
    tpl: {
      appTitle: "记账本应用",
      entityName: "expense",
      entityLabel: "账目",
      primaryColor: "#835417",
      fields: [
        { name: "item", label: "事项", type: "text", required: true, placeholder: "例如：午餐外卖、地铁通勤" },
        { name: "amount", label: "金额", type: "decimal", required: true, placeholder: "输入金额，如 38.50" },
        {
          name: "category", label: "分类", type: "text", required: false,
          options: ["餐饮", "交通", "购物", "居家", "娱乐", "收入", "其他"], placeholder: "选择或输入分类",
        },
        { name: "spent_on", label: "日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /图书|书籍|借阅/,
    tpl: {
      appTitle: "图书管理应用",
      entityName: "book",
      entityLabel: "图书",
      primaryColor: "#1D4ED8",
      fields: [
        { name: "title", label: "书名", type: "text", required: true, placeholder: "输入书名" },
        { name: "author", label: "作者", type: "text", required: false, placeholder: "作者姓名" },
        { name: "isbn", label: "ISBN", type: "text", required: false, placeholder: "如 978-7-111-12345-6" },
        {
          name: "status", label: "状态", type: "text", required: false,
          options: ["在库", "已借出", "预约中", "已遗失"], placeholder: "选择或输入馆藏状态",
        },
      ],
    },
  },
  {
    keywords: /留言|评论|访客/,
    tpl: {
      appTitle: "留言板应用",
      entityName: "message",
      entityLabel: "留言",
      primaryColor: "#6D28D9",
      fields: [
        { name: "author", label: "留言人", type: "text", required: true, placeholder: "你的称呼" },
        { name: "content", label: "内容", type: "text", required: true, placeholder: "写下想说的话…" },
        { name: "created_on", label: "日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /库存|存货|仓库/,
    tpl: {
      appTitle: "库存管理应用",
      entityName: "inventory_item",
      entityLabel: "库存项",
      primaryColor: "#A13A2E",
      fields: [
        { name: "name", label: "名称", type: "text", required: true, placeholder: "商品或物料名称" },
        { name: "quantity", label: "数量", type: "integer", required: true, placeholder: "当前库存件数" },
        { name: "unit_price", label: "单价", type: "decimal", required: false, placeholder: "单价（元）" },
        {
          name: "location", label: "存放位置", type: "text", required: false,
          options: ["A区货架", "B区货架", "冷藏库", "备品柜"], placeholder: "选择或输入库位",
        },
      ],
    },
  },
];

const DOMAIN_TEMPLATES: TemplateEntry[] = [
  {
    keywords: /CRM|客户|线索|商机|销售漏斗/i,
    tpl: {
      appTitle: "客户线索管理",
      entityName: "lead",
      entityLabel: "客户线索",
      primaryColor: "#0F5257",
      fields: [
        { name: "company", label: "客户名称", type: "text", required: true, placeholder: "公司或客户全称" },
        { name: "contact", label: "联系人", type: "text", required: false, placeholder: "姓名 / 电话" },
        {
          name: "stage", label: "跟进阶段", type: "text", required: false,
          options: ["新线索", "需求沟通", "方案报价", "已签约", "暂缓"], placeholder: "选择跟进阶段",
        },
        { name: "deal_amount", label: "预计金额", type: "decimal", required: false, placeholder: "预计合同额" },
        { name: "followed_up", label: "已跟进", type: "boolean", required: false },
        { name: "next_date", label: "下次跟进", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /预约|订座|挂号|排号|门诊|理发/,
    tpl: {
      appTitle: "预约排班管理",
      entityName: "booking",
      entityLabel: "预约单",
      primaryColor: "#1E4E79",
      fields: [
        { name: "customer", label: "预约人", type: "text", required: true, placeholder: "姓名与联系方式" },
        {
          name: "service", label: "预约项目", type: "text", required: true,
          options: ["常规咨询", "专家门诊", "包间订座", "专项服务"], placeholder: "选择或输入项目",
        },
        { name: "party_size", label: "人数", type: "integer", required: false, placeholder: "到店人数" },
        { name: "confirmed", label: "已确认", type: "boolean", required: false },
        { name: "booking_date", label: "预约日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /课程|学员|学生|成绩|班级|教务|选课/,
    tpl: {
      appTitle: "学员课程管理",
      entityName: "enrollment",
      entityLabel: "学员记录",
      primaryColor: "#2B4C7E",
      fields: [
        { name: "student", label: "学员姓名", type: "text", required: true, placeholder: "输入学员姓名" },
        {
          name: "course", label: "课程名称", type: "text", required: true,
          options: ["基础入门", "实战进阶", "专题工作坊", "一对一辅导"], placeholder: "选择或输入课程",
        },
        { name: "score", label: "成绩", type: "decimal", required: false, placeholder: "考核分数" },
        { name: "completed", label: "已结业", type: "boolean", required: false },
        { name: "enrolled_on", label: "报名日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /设备|资产|工单|报修|运维|机房|巡检/,
    tpl: {
      appTitle: "设备资产工单",
      entityName: "ticket",
      entityLabel: "工单资产",
      primaryColor: "#374151",
      fields: [
        { name: "asset_name", label: "设备名称", type: "text", required: true, placeholder: "资产编号或设备名" },
        {
          name: "category", label: "类型", type: "text", required: false,
          options: ["办公电脑", "网络设备", "生产器械", "软件故障"], placeholder: "选择分类",
        },
        {
          name: "status", label: "工单状态", type: "text", required: false,
          options: ["待受理", "处理中", "已解决", "已关闭"], placeholder: "选择状态",
        },
        { name: "resolved", label: "已闭环", type: "boolean", required: false },
        { name: "reported_on", label: "登记日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /习惯|健身|打卡|运动|跑步|冥想|饮食/,
    tpl: {
      appTitle: "习惯健身打卡",
      entityName: "habit_log",
      entityLabel: "打卡记录",
      primaryColor: "#166534",
      fields: [
        {
          name: "habit", label: "习惯项目", type: "text", required: true,
          options: ["力量训练", "有氧跑步", "早起阅读", "控糖饮食", "冥想放松"], placeholder: "选择或输入习惯",
        },
        { name: "minutes", label: "时长(分钟)", type: "integer", required: false, placeholder: "本次投入分钟数" },
        { name: "completed", label: "今日达成", type: "boolean", required: false },
        { name: "log_date", label: "打卡日期", type: "date", required: false },
        { name: "note", label: "心得备注", type: "text", required: false, placeholder: "记录状态或感受" },
      ],
    },
  },
  {
    keywords: /订单|商品|电商|发货|退货|零售|采购/,
    tpl: {
      appTitle: "商品订单管理",
      entityName: "order_record",
      entityLabel: "订单",
      primaryColor: "#9A3412",
      fields: [
        { name: "product", label: "商品名称", type: "text", required: true, placeholder: "输入商品名称或 SKU" },
        { name: "buyer", label: "客户/收件人", type: "text", required: false, placeholder: "下单人姓名" },
        { name: "quantity", label: "数量", type: "integer", required: true, placeholder: "件数" },
        { name: "total_amount", label: "订单金额", type: "decimal", required: true, placeholder: "实付金额" },
        {
          name: "status", label: "订单状态", type: "text", required: false,
          options: ["待付款", "待发货", "运输中", "已完成", "已退款"], placeholder: "选择订单状态",
        },
        { name: "paid", label: "已支付", type: "boolean", required: false },
      ],
    },
  },
  {
    keywords: /招聘|候选人|面试|简历|内推|入职/,
    tpl: {
      appTitle: "招聘面试管理",
      entityName: "candidate",
      entityLabel: "候选人",
      primaryColor: "#4338CA",
      fields: [
        { name: "candidate_name", label: "候选人", type: "text", required: true, placeholder: "候选人姓名" },
        {
          name: "role", label: "应聘岗位", type: "text", required: true,
          options: ["后端工程师", "前端工程师", "产品经理", "UI设计师", "数据分析"], placeholder: "选择或输入岗位",
        },
        {
          name: "stage", label: "面试阶段", type: "text", required: false,
          options: ["简历初筛", "一面", "二面", "HR面", "已发Offer", "淘汰"], placeholder: "当前流程阶段",
        },
        { name: "expected_k", label: "期望月薪(K)", type: "decimal", required: false, placeholder: "如 25.0" },
        { name: "offer_sent", label: "已发Offer", type: "boolean", required: false },
        { name: "interview_date", label: "面试日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /项目进度|里程碑|OKR|研发排期|甘特|冲刺|迭代计划/i,
    tpl: {
      appTitle: "项目里程碑追踪",
      entityName: "milestone",
      entityLabel: "里程碑",
      primaryColor: "#0F4C81",
      fields: [
        { name: "title", label: "目标事项", type: "text", required: true, placeholder: "里程碑或关键结果" },
        { name: "owner", label: "负责人", type: "text", required: false, placeholder: "Owner 姓名" },
        {
          name: "status", label: "状态", type: "text", required: false,
          options: ["未开始", "进行中", "风险预警", "已完成"], placeholder: "当前状态",
        },
        { name: "progress", label: "进度(%)", type: "integer", required: false, placeholder: "0 - 100" },
        { name: "done", label: "已验收", type: "boolean", required: false },
        { name: "target_date", label: "目标日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /菜谱|点餐|菜单|食谱|做菜|餐厅|餐饮/,
    tpl: {
      appTitle: "私房菜谱点餐",
      entityName: "recipe",
      entityLabel: "菜品",
      primaryColor: "#9F2B2B",
      fields: [
        { name: "dish", label: "菜名", type: "text", required: true, placeholder: "例如：番茄牛腩、清蒸鲈鱼" },
        {
          name: "cuisine", label: "菜系分类", type: "text", required: false,
          options: ["家常菜", "川湘菜", "粤菜", "轻食沙拉", "汤羹甜品"], placeholder: "选择菜系",
        },
        { name: "prep_mins", label: "耗时(分钟)", type: "integer", required: false, placeholder: "制作分钟数" },
        { name: "price", label: "参考价", type: "decimal", required: false, placeholder: "食材成本或定价" },
        { name: "favorite", label: "常做收藏", type: "boolean", required: false },
      ],
    },
  },
  {
    keywords: /报销|预算|发票|差旅|财务审批/,
    tpl: {
      appTitle: "费用报销管理",
      entityName: "reimbursement",
      entityLabel: "报销单",
      primaryColor: "#7C4A03",
      fields: [
        { name: "subject", label: "报销事由", type: "text", required: true, placeholder: "例如：上海客户拜访高铁票" },
        {
          name: "expense_type", label: "费用类型", type: "text", required: false,
          options: ["差旅交通", "餐饮招待", "办公采购", "软件订阅", "其他"], placeholder: "选择费用类型",
        },
        { name: "amount", label: "报销金额", type: "decimal", required: true, placeholder: "发票含税金额" },
        { name: "approved", label: "已审批", type: "boolean", required: false },
        { name: "incurred_on", label: "发生日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /房源|物业|租客|出租|公寓|房屋|合租/,
    tpl: {
      appTitle: "房源租客管理",
      entityName: "property_unit",
      entityLabel: "房源",
      primaryColor: "#1F5C4D",
      fields: [
        { name: "unit_name", label: "房源地址", type: "text", required: true, placeholder: "小区名 + 门牌号" },
        { name: "tenant", label: "租客姓名", type: "text", required: false, placeholder: "当前承租人" },
        { name: "monthly_rent", label: "月租金", type: "decimal", required: false, placeholder: "元/月" },
        {
          name: "status", label: "房源状态", type: "text", required: false,
          options: ["在租", "空置", "维修中", "待退租"], placeholder: "选择状态",
        },
        { name: "rent_paid", label: "本月已缴", type: "boolean", required: false },
        { name: "lease_end", label: "租约到期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /活动|报名|签到|沙龙|峰会|聚会|团建/,
    tpl: {
      appTitle: "活动报名签到",
      entityName: "attendee",
      entityLabel: "报名记录",
      primaryColor: "#6B21A8",
      fields: [
        { name: "attendee_name", label: "参与者", type: "text", required: true, placeholder: "姓名 / 昵称" },
        {
          name: "session", label: "场次分组", type: "text", required: false,
          options: ["主会场", "技术分论坛", "设计工作坊", "晚宴交流"], placeholder: "选择场次",
        },
        { name: "ticket_fee", label: "报名费", type: "decimal", required: false, placeholder: "免费填 0" },
        { name: "checked_in", label: "已签到", type: "boolean", required: false },
        { name: "event_date", label: "活动日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /会议|纪要|议题|周会|例会|待议/,
    tpl: {
      appTitle: "会议纪要管理",
      entityName: "meeting_note",
      entityLabel: "会议纪要",
      primaryColor: "#284B63",
      fields: [
        { name: "topic", label: "会议主题", type: "text", required: true, placeholder: "例如：Q4 产品路线评审" },
        { name: "host", label: "主持人", type: "text", required: false, placeholder: "组织者姓名" },
        {
          name: "category", label: "会议类型", type: "text", required: false,
          options: ["周例会", "需求评审", "技术复盘", "客户对齐"], placeholder: "选择会议类型",
        },
        { name: "action_done", label: "决议闭环", type: "boolean", required: false },
        { name: "meeting_date", label: "会议日期", type: "date", required: false },
        { name: "summary", label: "关键结论", type: "text", required: false, placeholder: "行动项与结论摘要" },
      ],
    },
  },
  {
    keywords: /宠物|喂养|猫咪|狗狗|疫苗|驱虫|铲屎/,
    tpl: {
      appTitle: "宠物喂养记录",
      entityName: "pet_care",
      entityLabel: "喂养记录",
      primaryColor: "#8C3B2B",
      fields: [
        { name: "pet_name", label: "宠物昵称", type: "text", required: true, placeholder: "例如：布丁、可乐" },
        {
          name: "care_type", label: "事项类型", type: "text", required: true,
          options: ["主粮喂食", "内外驱虫", "疫苗接种", "洗澡美容", "健康体检"], placeholder: "选择护理类型",
        },
        { name: "cost", label: "花费", type: "decimal", required: false, placeholder: "支出金额" },
        { name: "done", label: "已完成", type: "boolean", required: false },
        { name: "care_date", label: "记录日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /旅行|行程|旅游|攻略|机票|酒店|出游/,
    tpl: {
      appTitle: "旅行行程规划",
      entityName: "trip_plan",
      entityLabel: "行程项",
      primaryColor: "#0E5A6D",
      fields: [
        { name: "place", label: "目的地/景点", type: "text", required: true, placeholder: "城市、景点或酒店名" },
        {
          name: "category", label: "行程类别", type: "text", required: false,
          options: ["交通", "住宿", "景点", "美食", "购物"], placeholder: "选择类别",
        },
        { name: "budget", label: "预算", type: "decimal", required: false, placeholder: "预计花费" },
        { name: "booked", label: "已预订", type: "boolean", required: false },
        { name: "trip_date", label: "出行日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /学习|笔记|错题|知识库|读书笔记|复习/,
    tpl: {
      appTitle: "学习笔记管理",
      entityName: "study_note",
      entityLabel: "笔记",
      primaryColor: "#334155",
      fields: [
        { name: "title", label: "主题标题", type: "text", required: true, placeholder: "知识点或章节名" },
        {
          name: "subject", label: "学科分类", type: "text", required: false,
          options: ["编程技术", "英语", "数学", "读书摘录", "产品思考"], placeholder: "选择学科",
        },
        { name: "mastered", label: "已掌握", type: "boolean", required: false },
        { name: "review_date", label: "复习日期", type: "date", required: false },
        { name: "summary", label: "要点摘录", type: "text", required: false, placeholder: "核心公式或思考总结" },
      ],
    },
  },
];

const ALL_TEMPLATES: TemplateEntry[] = [...CANONICAL_TEMPLATES, ...DOMAIN_TEMPLATES];

const FALLBACK_TEMPLATE: EntityTemplate = {
  appTitle: "数据管理应用",
  entityName: "item",
  entityLabel: "条目",
  primaryColor: "#13524E",
  fields: [
    { name: "name", label: "名称", type: "text", required: true, placeholder: "输入名称或标题" },
    {
      name: "status", label: "状态", type: "text", required: false,
      options: ["待处理", "进行中", "已完成"], placeholder: "选择或输入状态",
    },
    { name: "note", label: "备注", type: "text", required: false, placeholder: "补充说明" },
    { name: "created_on", label: "日期", type: "date", required: false },
  ],
};

const LABEL_TO_KEY: Record<string, string> = {
  标题: "title", 名称: "name", 姓名: "name", 客户: "customer", 客户名称: "customer_name",
  联系人: "contact", 电话: "phone", 手机: "phone", 邮箱: "email", 部门: "dept",
  分类: "category", 类别: "category", 类型: "kind", 状态: "status", 阶段: "stage",
  优先级: "priority", 标签: "tag", 备注: "note", 说明: "description", 内容: "content",
  摘要: "summary", 金额: "amount", 价格: "price", 单价: "unit_price", 预算: "budget",
  成本: "cost", 费用: "fee", 数量: "quantity", 人数: "people_count", 次数: "times",
  时长: "duration", 重量: "weight", 分数: "score", 成绩: "score", 评分: "rating",
  进度: "progress", 年龄: "age", 日期: "record_date", 时间: "record_date",
  截止日期: "due_date", 开始日期: "start_date", 结束日期: "end_date",
  是否完成: "done", 已完成: "done", 完成: "done", 已审批: "approved", 审批状态: "approved",
  已支付: "paid", 已签到: "checked_in", 是否达标: "qualified", 达标: "qualified",
  负责人: "owner", 地点: "location", 位置: "location", 地址: "address",
  豆种: "bean_type", 烘焙度: "roast_level", 品牌: "brand", 型号: "model_no",
};

const TYPE_KEYWORD_MAP: Record<string, FieldType> = {
  整数: "integer", 小数: "decimal", 金额: "decimal", 日期: "date",
  是否: "boolean", 布尔: "boolean", 文本: "text",
};

const RESERVED_NAMES = new Set(["id", "created_at", "updated_at", "api", "items", "http", "https", "csv", "json", "html"]);

function inferFieldTypeFromLabel(label: string, sample?: string): FieldType {
  const s = (sample ?? "").trim();
  if (/^(true|false|是|否)$/i.test(s)) return "boolean";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return "date";
  if (/^-?\d+\.\d+$/.test(s)) return "decimal";
  if (/^-?\d+$/.test(s)) return "integer";
  if (/是否|已完成|已审批|已支付|已签到|已确认|达标|开关|布尔|done|paid|active|approved|checked/i.test(label)) return "boolean";
  if (/日期|截止|生日|到期|时间|date|deadline|due|day$/i.test(label)) return "date";
  if (/金额|价格|单价|预算|费用|成本|月薪|租金|花费|评分|分数|成绩|总价|amount|price|cost|fee|budget|score|salary/i.test(label)) return "decimal";
  if (/数量|人数|次数|时长|分钟|克数|重量|进度|优先级|年龄|件数|库存|qty|count|quantity|priority|minutes|age|vintage/i.test(label)) return "integer";
  return "text";
}

function toSafeFieldName(raw: string, used: Set<string>, index: number): string {
  const trimmed = raw.trim();
  const mapped = LABEL_TO_KEY[trimmed];
  const ascii = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  let base = mapped ?? (ascii && /^[a-z]/.test(ascii) ? ascii : `field_${index + 1}`);
  if (RESERVED_NAMES.has(base)) base = `${base}_val`;
  base = base.slice(0, 42);
  let candidate = base;
  let seq = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${seq}`;
    seq += 1;
  }
  used.add(candidate);
  return candidate;
}

function parseFieldToken(rawToken: string, used: Set<string>, idx: number, sample?: string): FieldSpec | null {
  const optMatch = /^([^()（）]+?)[(（]([^()（）]+)[)）]$/.exec(rawToken.trim());
  const rawLabel = (optMatch ? optMatch[1]! : rawToken).trim().replace(/^(?:一个|一项|字段|列)/, "").trim();
  if (!rawLabel || rawLabel.length > 36) return null;
  const options = optMatch
    ? optMatch[2]!.split(/[\/、,|｜]/).map((x) => x.trim()).filter(Boolean).slice(0, 12)
    : undefined;
  const label = rawLabel.replace(/(?:字段|列)$/, "").trim() || rawLabel;
  const name = toSafeFieldName(label, used, idx);
  const type: FieldType = options && options.length >= 2 ? "text" : inferFieldTypeFromLabel(label, sample);
  const spec: FieldSpec = { name, label: label.slice(0, 40), type, required: idx === 0 && type === "text" };
  if (options && options.length >= 2) spec.options = options;
  return spec;
}

/** 从需求附带的 .csv 预览内容或表头声明中解析字段与类型。 */
export function parseCsvHeaderFields(requirement: string): FieldSpec[] {
  const block = /\.csv\b[^\n]*\n\s*内容节选:\s*([^\n\r]+)(?:\r?\n\s*([^\n\r]+))?/i.exec(requirement)
    ?? /(?:csv\s*表头|表头)\s*[:：]\s*([^\n\r]+)/i.exec(requirement);
  if (!block?.[1]) return [];
  const clean = block[1].replace(/^\ufeff/, "").trim();
  const sep = clean.includes("\t") ? "\t" : clean.includes("，") && !clean.includes(",") ? "，" : ",";
  const headers = clean.split(sep).map((h) => h.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  if (headers.length < 2 || headers.length > 12) return [];
  const samples = (block[2] ?? "").split(sep).map((s) => s.trim().replace(/^["']|["']$/g, ""));
  const used = new Set<string>();
  const fields: FieldSpec[] = [];
  for (let i = 0; i < headers.length; i++) {
    const f = parseFieldToken(headers[i]!, used, i, samples[i]);
    if (f) fields.push(f);
  }
  return fields;
}

function extractFreeformTitle(requirement: string): { appTitle: string; entityLabel: string } | null {
  const cn = /(?:做一个|做个|帮我做(?:一个)?|想要一个|开发一个|建一个|搭建(?:一个)?)([^，,。.\n]{2,18}?)(?:应用|系统|工具|管理表|管理平台|台账|记录表|管理器|追踪器)/.exec(requirement);
  if (cn?.[1]) {
    const subject = cn[1].trim().replace(/^(?:简单的|轻量的|个人的|团队的)/, "").trim();
    if (subject.length >= 2) {
      return { appTitle: `${subject}应用`.slice(0, 40), entityLabel: subject.slice(0, 12) };
    }
  }
  const en = /(?:build|create|make)\s+(?:a|an)\s+([a-z0-9][a-z0-9\s-]{2,28}?)\s+(?:app|tracker|manager|system|tool)\b/i.exec(requirement);
  if (en?.[1]) {
    const subject = en[1].trim();
    return { appTitle: `${subject} Tracker`.slice(0, 40), entityLabel: subject.slice(0, 16) };
  }
  return null;
}

function extractExplicitFieldTokens(requirement: string): string[] {
  const clause = /(?:包含|字段(?:有|包括)?|列有|补充说明|with fields|fields)\s*[:：]?\s*([^\n。；;]+)/i.exec(requirement);
  if (!clause?.[1]) return [];
  const body = clause[1].replace(/(?:这两项|等字段|即可|等功能).*$/, "").trim();
  const tokens = body
    .split(/[、,，]|\s+(?:和|与|and)\s+/i)
    .flatMap((t) => (/[和与]/.test(t) && t.length <= 16 ? t.split(/[和与]/) : [t]))
    .map((t) => t.trim())
    .filter((t) => t.length >= 1 && t.length <= 24);
  return tokens.length >= 2 ? tokens.slice(0, 10) : [];
}

function findFieldMatchIndex(fields: FieldSpec[], target: string): number {
  const lower = target.toLowerCase();
  return fields.findIndex((f) => f.name.toLowerCase() === lower || f.label === target || f.label.includes(target));
}

function applyRevisionClauses(fields: FieldSpec[], requirement: string, allowAddOnRetype: boolean): {
  fields: FieldSpec[];
  changed: boolean;
  addedLabels: string[];
} {
  let next = fields.map((f) => ({ ...f }));
  let changed = false;
  const addedLabels: string[] = [];

  const removeMatch = /(?:删除|去掉|移除)(?:字段|列)?\s*([a-z][a-z0-9_]*|[一-龥]{1,10})/.exec(requirement);
  if (removeMatch?.[1] && next.length > 1) {
    const idx = findFieldMatchIndex(next, removeMatch[1]);
    if (idx >= 0) {
      next.splice(idx, 1);
      changed = true;
    }
  }

  const typeMatch = /(?:(?:请)?(?:把|将))?([a-z][a-z0-9_]*|[一-龥]{1,10})(?:字段|列)?\s*(?:改成|改为|类型改成|类型改为)\s*(整数|小数|金额|日期|是否|布尔|文本)/.exec(requirement);
  if (typeMatch?.[1] && typeMatch[2]) {
    const cleanTarget = typeMatch[1].replace(/^(?:请把|请将|把|将|请)/, "").trim();
    const targetType = TYPE_KEYWORD_MAP[typeMatch[2]]!;
    const idx = cleanTarget ? findFieldMatchIndex(next, cleanTarget) : -1;
    if (idx >= 0) {
      next[idx] = { ...next[idx]!, type: targetType };
      changed = true;
    } else if (allowAddOnRetype && cleanTarget && next.length < 12) {
      const used = new Set(next.map((f) => f.name));
      const added = parseFieldToken(cleanTarget, used, next.length);
      if (added) {
        next.push({ ...added, type: targetType });
        addedLabels.push(added.label);
        changed = true;
      }
    }
  }

  return { fields: next, changed, addedLabels };
}

function parseAdditiveFieldFromRequirement(existing: FieldSpec[], requirement: string): FieldSpec | null {
  if (existing.length >= 12) return null;
  const used = new Set(existing.map((f) => f.name));
  const snakeCandidates = requirement.match(/[a-z][a-z0-9_]{1,47}/g) ?? [];
  const snakeName = snakeCandidates.find((c) => !used.has(c) && !RESERVED_NAMES.has(c));
  if (snakeName) {
    const type: FieldType = /整数/.test(requirement) ? "integer"
      : /小数|金额/.test(requirement) ? "decimal"
      : /日期/.test(requirement) ? "date"
      : /是否|布尔/.test(requirement) ? "boolean"
      : "text";
    const labelMatch = /展示名[:：]?\s*([^\s,，、]+)/.exec(requirement) ?? /([一-龥]{1,10})(?:字段|列)/.exec(requirement);
    const label = (labelMatch?.[1] ?? snakeName).slice(0, 40);
    return { name: snakeName, label, type, required: false };
  }
  const cnAdd = /(?:加一个|新增一个|增加一个|加上|添加(?:一个)?)\s*([一-龥]{1,12}(?:[(（][^()（）]+[)）])?)(?:字段|列)?/.exec(requirement);
  if (!cnAdd?.[1]) return null;
  const parsed = parseFieldToken(cnAdd[1], used, existing.length);
  if (!parsed) return null;
  if (existing.some((f) => f.label === parsed.label || f.name === parsed.name)) return null;
  return parsed;
}

function mergeExtraFields(baseFields: FieldSpec[], extras: FieldSpec[]): FieldSpec[] {
  const out = baseFields.map((f) => ({ ...f }));
  const usedNames = new Set(out.map((f) => f.name));
  const usedLabels = new Set(out.map((f) => f.label));
  for (const extra of extras) {
    if (out.length >= 12) break;
    if (usedNames.has(extra.name) || usedLabels.has(extra.label)) continue;
    if (out.some((f) => extra.label.includes(f.label) || f.label.includes(extra.label))) continue;
    usedNames.add(extra.name);
    usedLabels.add(extra.label);
    out.push({ ...extra, required: false });
  }
  return out;
}

function matchTemplate(requirement: string): { tpl: EntityTemplate; matched: boolean } {
  const primaryReq = requirement.split("\n用户上传参考文件:")[0] ?? requirement;
  for (const entry of ALL_TEMPLATES) {
    if (entry.keywords.test(primaryReq)) return { tpl: entry.tpl, matched: true };
  }
  return { tpl: FALLBACK_TEMPLATE, matched: false };
}

/** 按应用标题或摘要确定性选择主色 (供 draftSpec 使用)。 */
export function pickPrimaryColor(text: string): string {
  for (const entry of ALL_TEMPLATES) {
    if (entry.keywords.test(text)) return entry.tpl.primaryColor;
  }
  return FALLBACK_TEMPLATE.primaryColor;
}

function resolveInitialFields(
  tpl: EntityTemplate,
  matched: boolean,
  csvFields: FieldSpec[],
  explicitTokens: string[],
  requirement: string,
): FieldSpec[] {
  let fields: FieldSpec[] = tpl.fields.map((f) => ({ ...f }));
  if (!matched && csvFields.length >= 2) {
    fields = csvFields;
  } else if (!matched && explicitTokens.length >= 2) {
    const used = new Set<string>();
    const parsed = explicitTokens
      .map((tok, i) => parseFieldToken(tok, used, i))
      .filter((f): f is FieldSpec => f !== null);
    if (parsed.length >= 2) fields = parsed;
  } else if (matched && explicitTokens.length >= 2) {
    const used = new Set(fields.map((f) => f.name));
    const extras = explicitTokens
      .map((tok, i) => parseFieldToken(tok, used, fields.length + i))
      .filter((f): f is FieldSpec => f !== null);
    fields = mergeExtraFields(fields, extras);
  }
  if (matched && csvFields.length >= 2) fields = mergeExtraFields(fields, csvFields);
  const revised = applyRevisionClauses(fields, requirement, true);
  fields = revised.fields;
  if (!revised.changed && /(?:加一个|新增一个|增加一个|加上|添加一个)/.test(requirement)) {
    const added = parseAdditiveFieldFromRequirement(fields, requirement);
    if (added) fields = [...fields, added];
  }
  return fields;
}

/** 合成初稿 PRD (供 DeterministicFakeProvider.draftPrd 调用)。 */
export function synthesizeInitialPrd(requirement: string): Prd {
  const { tpl, matched } = matchTemplate(requirement);
  const csvFields = parseCsvHeaderFields(requirement);
  const explicitTokens = extractExplicitFieldTokens(requirement);
  const titleHint = !matched ? extractFreeformTitle(requirement) : null;
  const csvOnly = !matched && csvFields.length >= 2 && !titleHint;
  const appTitle = csvOnly ? "CSV 数据表应用" : (titleHint?.appTitle ?? tpl.appTitle);
  const entityLabel = csvOnly ? "记录" : (titleHint?.entityLabel ?? tpl.entityLabel);
  const fields = resolveInitialFields(tpl, matched, csvFields, explicitTokens, requirement);

  const trimmedReq = requirement.trim().slice(0, 260);
  return {
    version: 1,
    title: appTitle,
    summary: `根据需求「${trimmedReq}」生成的${appTitle}: 支持${entityLabel}的新增、搜索筛选、统计汇总、编辑、删除与 CSV 导出, 数据持久化保存。`,
    entity: { name: tpl.entityName, label: entityLabel, fields },
    features: [
      `${entityLabel}列表查看与实时搜索筛选`,
      `新增、编辑与删除${entityLabel}`,
      `实时统计指标卡与 CSV 一键导出`,
    ],
    acceptance: [
      `WHEN 用户提交一条${entityLabel}, THE APP SHALL 保存后在列表中可见并刷新统计`,
      `WHEN 用户刷新页面, THE APP SHALL 仍能读到此前保存的${entityLabel}`,
      `WHEN 用户删除一条${entityLabel}, THE APP SHALL 在列表中移除且刷新后不复现`,
    ],
  };
}

/** 合成迭代 PRD (供 DeterministicFakeProvider.draftIterationPrd 调用)。 */
export function synthesizeIterationPrd(base: Prd, requirement: string): Prd {
  const prd: Prd = structuredClone(base);
  const revised = applyRevisionClauses(prd.entity.fields, requirement, false);
  if (revised.changed) {
    prd.entity.fields = revised.fields;
    prd.summary = `${base.summary} 本次迭代: ${requirement.trim()}`.slice(0, 500);
    return prd;
  }
  const added = parseAdditiveFieldFromRequirement(prd.entity.fields, requirement);
  if (!added) return prd;
  prd.entity.fields = [...prd.entity.fields, added];
  prd.features = [...prd.features, `新增字段「${added.label}」的录入与展示`].slice(0, 8);
  prd.summary = `${base.summary} 本次迭代: ${requirement.trim()}`.slice(0, 500);
  return prd;
}
