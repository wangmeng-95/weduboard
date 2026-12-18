// 知识点（无依赖，前后端共用同一份源码：web/src/ai/knowledge.ts 转出）。
// - 规范化：去首尾空白与标点、合并空白、去重（忽略大小写与全半角空格）、每个 ≤ 20 字、最多 MAX_KP 个；
// - 内置目录：常见 K12 数学 / 物理 / 化学知识点（按学段），用于「按知识点出题」的建议与浏览；
// - 建议排序：板书上已有的（按出现次数）优先，其次目录里的；前缀命中优先于包含命中。
export const MAX_KP = 4;
export const KP_LEN = 20;

const EDGE_PUNCT = /^[\s,，、;；。.:：!！?？·"'“”‘’()（）[\]【】]+|[\s,，、;；。.:：!！?？·"'“”‘’()（）[\]【】]+$/g;

export function cleanKnowledgePoint(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s.replace(/\s+/g, ' ').replace(EDGE_PUNCT, '').trim().slice(0, KP_LEN);
}

const keyOf = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 规范化知识点列表：清洗、去重、去空、截断数量。旧数据（非数组、脏值）得到 []。 */
export function normalizeKnowledgePoints(raw: unknown, max = MAX_KP): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    // 模型偶尔把多个知识点写成一个「A、B」：拆开
    for (const part of typeof r === 'string' ? r.split(/[、；;]/) : []) {
      const c = cleanKnowledgePoint(part);
      if (!c || seen.has(keyOf(c))) continue;
      seen.add(keyOf(c));
      out.push(c);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** 模型输出的知识点检查：需要 1–MAX_KP 个（规范化之后）。 */
export function knowledgePointErrors(raw: unknown): string[] {
  const n = normalizeKnowledgePoints(raw, 99).length;
  if (n < 1) return [`knowledgePoints 需要 1–${MAX_KP} 个（如「线面垂直的判定」「线面角」），用教材中的规范说法`];
  if (n > MAX_KP) return [`knowledgePoints 最多 ${MAX_KP} 个，请只保留本题主要考查的`];
  return [];
}

export type Stage = '小学' | '初中' | '高中';
export type KpSubject = '数学' | '物理' | '化学';

/** 由「八年级」「高一」「初二」「小学」等推断学段；推不出返回 null。 */
export function stageOf(grade: string | undefined): Stage | null {
  const g = (grade ?? '').trim();
  if (!g) return null;
  if (/高|高中/.test(g)) return '高中';
  if (/初|七|八|九|中考/.test(g)) return '初中';
  if (/小学|[一二三四五六]年级/.test(g)) return '小学';
  return null;
}

/** 内置目录：每学科每学段一组常见知识点（教材常用说法，精简）。 */
export const KP_CATALOG: Record<KpSubject, Partial<Record<Stage, readonly string[]>>> = {
  数学: {
    小学: ['四则运算', '分数的意义', '分数加减法', '小数乘除法', '百分数', '比和比例', '简易方程', '长方形和正方形的面积', '圆的周长和面积', '长方体和正方体', '统计图', '鸡兔同笼', '和差倍问题', '行程问题'],
    初中: [
      '有理数', '整式的加减', '一元一次方程', '二元一次方程组', '一元一次不等式', '因式分解', '分式', '二次根式', '一元二次方程', '一次函数', '反比例函数', '二次函数',
      '平行线的性质', '三角形全等的判定', '等腰三角形', '勾股定理', '平行四边形', '特殊平行四边形', '相似三角形', '锐角三角函数', '圆的性质', '圆周角定理', '切线的判定与性质',
      '轴对称', '旋转', '数据的分析', '概率初步',
    ],
    高中: [
      '集合', '充分条件与必要条件', '函数的单调性', '函数的奇偶性', '指数函数', '对数函数', '幂函数', '函数的零点', '三角函数的图象与性质', '三角恒等变换', '解三角形', '平面向量',
      '等差数列', '等比数列', '数列求和', '不等式', '直线与方程', '圆的方程', '椭圆', '双曲线', '抛物线', '空间几何体', '线面平行的判定', '线面垂直的判定', '面面垂直的判定',
      '线面角', '二面角', '空间向量', '导数的几何意义', '导数与函数的单调性', '导数与极值', '排列组合', '二项式定理', '古典概型', '条件概率', '离散型随机变量', '正态分布', '复数',
    ],
  },
  物理: {
    初中: ['机械运动', '声现象', '光的反射', '光的折射', '透镜成像', '物态变化', '质量和密度', '力与运动', '压强', '浮力', '功和功率', '机械能', '简单机械', '内能', '欧姆定律', '电功率', '电与磁'],
    高中: ['匀变速直线运动', '自由落体运动', '相互作用', '牛顿运动定律', '曲线运动', '平抛运动', '圆周运动', '万有引力定律', '机械能守恒定律', '动量守恒定律', '电场强度', '电势能和电势', '电容器', '闭合电路欧姆定律', '磁场对电流的作用', '带电粒子在磁场中的运动', '电磁感应', '交变电流', '机械振动', '机械波'],
  },
  化学: {
    初中: ['物质的变化和性质', '空气', '氧气', '水的组成', '分子和原子', '元素', '化学式与化合价', '质量守恒定律', '化学方程式', '碳和碳的氧化物', '燃料及其利用', '金属的化学性质', '溶液', '酸和碱', '盐和化肥'],
    高中: ['物质的量', '离子反应', '氧化还原反应', '钠及其化合物', '氯及其化合物', '原子结构', '元素周期律', '化学键', '化学反应速率', '化学平衡', '电离平衡', '盐类的水解', '原电池', '电解池', '有机物的结构', '烃', '烃的衍生物'],
  },
};

export type GradeKey = '一年级' | '二年级' | '三年级' | '四年级' | '五年级' | '六年级' | '七年级' | '八年级' | '九年级' | '高一' | '高二' | '高三';

const GRADE_KEYS: readonly GradeKey[] = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级', '高一', '高二', '高三'];
const GRADE_ALIASES: Record<string, GradeKey> = {
  初一: '七年级',
  初二: '八年级',
  初三: '九年级',
  初中一年级: '七年级',
  初中二年级: '八年级',
  初中三年级: '九年级',
  高中一年级: '高一',
  高中二年级: '高二',
  高中三年级: '高三',
};

/** 把常见年级写法归一成年级目录的键；「七年级上册」「初二」「高中一年级」都能识别。 */
export function catalogGradeKey(grade: string | undefined): GradeKey | null {
  const s = (grade ?? '').trim().replace(/\s+/g, '');
  if (!s) return null;
  if (GRADE_ALIASES[s]) return GRADE_ALIASES[s];
  for (const [alias, key] of Object.entries(GRADE_ALIASES)) if (s.startsWith(alias)) return key;
  for (const k of GRADE_KEYS) if (s === k || s.startsWith(k)) return k;
  return null;
}

/**
 * 内置的按年级细分目录（教材常见章节/知识点说法，精简）。用于「按知识点出题」的浏览与建议，
 * 让切换年级时目录真正变化。需要严格对照某版课标/教材时，请从「课标目录」导入对应版本。
 */
export const KP_GRADE_CATALOG: Record<KpSubject, Partial<Record<GradeKey, readonly string[]>>> = {
  数学: {
    一年级: ['20以内数的认识', '20以内的进位加法', '20以内的退位减法', '认识图形', '分类与整理', '100以内数的认识', '认识人民币', '100以内的加法和减法', '找规律', '认识钟表'],
    二年级: ['长度单位', '100以内的加法和减法', '角的初步认识', '表内乘法', '观察物体', '认识时间', '数学广角——搭配', '数据收集整理', '表内除法', '图形的运动', '混合运算', '有余数的除法', '万以内数的认识', '克和千克', '数学广角——推理'],
    三年级: ['时分秒', '万以内的加法和减法', '测量', '倍的认识', '多位数乘一位数', '长方形和正方形', '分数的初步认识', '数学广角——集合', '位置与方向', '除数是一位数的除法', '复式统计表', '两位数乘两位数', '面积', '年、月、日', '小数的初步认识'],
    四年级: ['大数的认识', '公顷和平方千米', '角的度量', '三位数乘两位数', '平行四边形和梯形', '除数是两位数的除法', '条形统计图', '数学广角——优化', '四则运算', '观察物体', '运算定律', '小数的意义和性质', '三角形', '小数的加法和减法', '图形的运动', '平均数与条形统计图', '数学广角——鸡兔同笼'],
    五年级: ['小数乘法', '位置', '小数除法', '可能性', '简易方程', '多边形的面积', '数学广角——植树问题', '观察物体', '因数与倍数', '长方体和正方体', '分数的意义和性质', '图形的运动', '分数的加法和减法', '折线统计图', '数学广角——找次品'],
    六年级: ['分数乘法', '位置与方向', '分数除法', '比', '圆', '扇形统计图', '数学广角——数与形', '负数', '百分数', '圆柱与圆锥', '比例', '数学思考', '整理和复习'],
    七年级: ['有理数', '有理数的运算', '代数式', '整式的加减', '一元一次方程', '几何图形初步', '相交线与平行线', '实数', '平面直角坐标系', '二元一次方程组', '不等式与不等式组', '数据的收集、整理与描述'],
    八年级: ['三角形', '全等三角形', '轴对称', '整式的乘法与因式分解', '分式', '二次根式', '勾股定理', '平行四边形', '一次函数', '数据的分析'],
    九年级: ['一元二次方程', '二次函数', '旋转', '圆', '概率初步', '反比例函数', '相似', '锐角三角函数', '投影与视图'],
    高一: ['集合与常用逻辑用语', '一元二次函数、方程和不等式', '函数的概念与性质', '幂函数', '指数函数', '对数函数', '三角函数', '平面向量及其应用', '复数', '立体几何初步', '统计', '概率'],
    高二: ['空间向量与立体几何', '直线和圆的方程', '圆锥曲线的方程', '数列', '一元函数的导数及其应用', '计数原理', '随机变量及其分布', '成对数据的统计分析'],
    高三: ['集合与逻辑', '函数与导数', '三角函数与解三角形', '平面向量与复数', '数列', '不等式', '立体几何', '解析几何', '概率与统计', '计数原理', '数学归纳法'],
  },
  物理: {
    八年级: ['机械运动', '声现象', '物态变化', '光现象', '透镜及其应用', '质量与密度', '力', '运动和力', '压强', '浮力', '功和机械能', '简单机械'],
    九年级: ['内能', '内能的利用', '电流和电路', '电压', '电阻', '欧姆定律', '电功率', '生活用电', '电与磁', '信息的传递', '能源与可持续发展'],
    高一: ['运动的描述', '匀变速直线运动的研究', '相互作用——力', '运动和力的关系', '抛体运动', '圆周运动', '万有引力与宇宙航行', '机械能守恒定律', '静电场及其应用', '静电场中的能量', '电路及其应用', '电能 能量守恒定律', '电磁感应与电磁波初步'],
    高二: ['动量守恒定律', '机械振动', '机械波', '光', '电磁感应', '交变电流', '电磁振荡与电磁波', '传感器', '分子动理论', '气体、固体和液体', '热力学定律', '原子结构和波粒二象性', '原子核'],
    高三: ['运动的描述与匀变速直线运动', '相互作用与牛顿运动定律', '曲线运动与万有引力', '机械能', '动量', '电场与电路', '磁场与电磁感应', '交变电流与电磁波', '热学', '光学', '近代物理', '实验与探究'],
  },
  化学: {
    九年级: ['走进化学世界', '我们周围的空气', '物质构成的奥秘', '自然界的水', '化学方程式', '碳和碳的氧化物', '燃料及其利用', '金属和金属材料', '溶液', '酸和碱', '盐 化肥', '化学与生活'],
    高一: ['物质及其变化', '海水中的重要元素——钠和氯', '铁 金属材料', '物质结构和元素周期律', '化工生产中的重要非金属元素', '化学反应与能量', '有机化合物', '化学与可持续发展', '氧化还原反应', '离子反应'],
    高二: ['化学反应的热效应', '化学反应速率', '化学平衡', '电离平衡', '水溶液中的离子反应与平衡', '沉淀溶解平衡', '原电池', '电解池', '金属的腐蚀与防护', '原子结构与元素性质', '分子结构与化学键', '分子空间结构与性质', '晶体结构与性质'],
    高三: ['物质的分类与转化', '化学计量与物质的量', '离子反应与氧化还原反应', '元素及其化合物', '化学反应与能量', '化学反应速率与化学平衡', '水溶液中的离子平衡', '电化学', '物质结构与性质', '有机化学基础', '化学实验', '化学与STSE'],
  },
};

/** 目录里某学科某年级的知识点（学科名不在目录里时返回 []）。 */
export function catalogFor(subject: string | undefined, grade: string | undefined): string[] {
  const subj = (Object.keys(KP_CATALOG) as KpSubject[]).find((s) => (subject ?? '').includes(s));
  if (!subj) return [];
  const key = catalogGradeKey(grade);
  if (key) {
    const exact = KP_GRADE_CATALOG[subj][key];
    if (exact) return [...exact];
  }
  const st = stageOf(grade);
  const book = KP_CATALOG[subj];
  if (st) return [...(book[st] ?? [])];
  return Object.values(book).flatMap((x) => [...(x ?? [])]);
}

/**
 * 建议：board 是板书上已有的知识点（可重复，次数越多越靠前）；catalog 是目录候选。
 * query 为空时：板书的在前、目录的在后；有 query 时只保留命中的，前缀命中排在包含命中前。exclude 中的不再建议。
 */
export function suggestKnowledge(query: string, board: readonly string[], catalog: readonly string[], exclude: readonly string[] = [], limit = 12): string[] {
  const q = keyOf(cleanKnowledgePoint(query));
  const ex = new Set(exclude.map((s) => keyOf(s)));
  const count = new Map<string, { s: string; n: number }>();
  for (const b of board) {
    const c = cleanKnowledgePoint(b);
    if (!c) continue;
    const k = keyOf(c);
    const cur = count.get(k);
    if (cur) cur.n++;
    else count.set(k, { s: c, n: 1 });
  }
  const boardList = [...count.values()].sort((a, b) => b.n - a.n || a.s.localeCompare(b.s, 'zh')).map((x) => x.s);
  const seen = new Set<string>();
  const ranked: { s: string; score: number }[] = [];
  const consider = (s: string, base: number, order: number) => {
    const k = keyOf(s);
    if (seen.has(k) || ex.has(k)) return;
    let score = base - order * 0.001;
    if (q) {
      if (k.startsWith(q)) score += 2;
      else if (k.includes(q)) score += 1;
      else return;
    }
    seen.add(k);
    ranked.push({ s, score });
  };
  boardList.forEach((s, i) => consider(s, 10, i));
  catalog.forEach((s, i) => consider(s, 0, i));
  return ranked.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}
