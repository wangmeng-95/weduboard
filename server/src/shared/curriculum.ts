// 教材课标目录：纯数据与导入解析（前后端共用同一份源码）。
// - 一个「课标版本」包含名称、学科、版本说明，以及按年级/册别/章节组织的知识点目录；
// - 支持 JSON、CSV/TSV、Markdown/TXT 大纲三种导入格式，统一规范化为 CurriculumDraft；
// - 年级可写「初二」「八年级上册」等常见写法，统一归一到 GradeField 使用的年级名。
import { cleanKnowledgePoint } from './knowledge.js';
import { subjectFromText, type SubjectId } from './subjects.js';

export const CURRICULUM_GRADES = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级', '高一', '高二', '高三'] as const;

export interface CurriculumUnit {
  /** 章 / 单元 / 专题标题 */
  title: string;
  /** 该章节下的知识点（已清洗、去重） */
  points: string[];
}

export interface CurriculumBook {
  /** 规范年级名：七年级、八年级、高一…… */
  grade: string;
  /** 册别：上册 / 下册 / 全一册 / 必修一……，可为空 */
  volume: string;
  units: CurriculumUnit[];
}

export interface CurriculumDraft {
  name: string;
  subject: SubjectId;
  edition: string;
  description: string;
  books: CurriculumBook[];
}

export interface CurriculumStandard extends CurriculumDraft {
  id: string;
  createdAt: number;
  updatedAt: number;
}

export interface CurriculumParseOptions {
  /** 文件名或扩展名，用于判断格式 */
  fileName?: string;
  /** 导入表单里填写的课标名称（内容里没有 name 时使用；非 JSON 必填） */
  name?: string;
  /** 导入表单里选择的学科（内容里没有 subject 时使用） */
  subject?: string;
  edition?: string;
  description?: string;
}

export type CurriculumParseResult = { ok: true; drafts: CurriculumDraft[] } | { ok: false; error: string };

const GRADE_ALIASES: Record<string, string> = {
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

/** 归一常见年级写法；「七年级上册」→「七年级」，无法识别的自定义年级原样保留。 */
export function canonicalGrade(input: unknown): string {
  const s = String(input ?? '').trim().replace(/\s+/g, '').slice(0, 30);
  if (!s) return '';
  if (GRADE_ALIASES[s]) return GRADE_ALIASES[s];
  for (const [alias, grade] of Object.entries(GRADE_ALIASES)) {
    if (s.startsWith(alias)) return grade;
  }
  for (const g of CURRICULUM_GRADES) {
    if (s === g || s.startsWith(g)) return g;
  }
  return s.slice(0, 20);
}

function gradeSortIndex(grade: string): number {
  const i = (CURRICULUM_GRADES as readonly string[]).indexOf(grade);
  return i < 0 ? 100 : i;
}

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function gradeVolumeOf(rawGrade: unknown, rawVolume: unknown): { grade: string; volume: string } {
  const original = String(rawGrade ?? '').trim().replace(/\s+/g, '');
  let gradePart = original;
  let inferred = '';
  const m = original.match(/(上册|下册|全一册|全册)$/);
  if (m) {
    inferred = m[1] === '全册' ? '全一册' : m[1];
    gradePart = original.slice(0, -m[1].length);
  }
  return { grade: canonicalGrade(gradePart), volume: cleanText(rawVolume, 24) || inferred };
}

function normalizeUnits(raw: unknown): CurriculumUnit[] {
  if (!Array.isArray(raw)) return [];
  const units: CurriculumUnit[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const title = cleanText(item.title ?? item.chapter ?? item.name, 80) || '未分章';
    const rawPoints = Array.isArray(item.points)
      ? item.points
      : typeof item.points === 'string'
        ? item.points.split(/\r?\n/)
        : item.point !== undefined
          ? [item.point]
          : [];
    const points: string[] = [];
    const seen = new Set<string>();
    for (const p of rawPoints) {
      const c = cleanKnowledgePoint(typeof p === 'number' ? String(p) : p);
      if (!c) continue;
      const k = c.toLowerCase().replace(/\s+/g, '');
      if (seen.has(k)) continue;
      seen.add(k);
      points.push(c);
    }
    if (!points.length) continue;
    units.push({ title, points });
  }
  return units;
}

/** 把 JSON 的 grades/volumes/chapters 嵌套写法展开为统一的 book 列表。 */
function booksFromGrades(rawGrades: unknown): unknown[] {
  if (!Array.isArray(rawGrades)) return [];
  const out: unknown[] = [];
  for (const g of rawGrades) {
    if (!isObj(g)) continue;
    const volumes = Array.isArray(g.volumes) ? g.volumes : null;
    if (volumes) {
      for (const v of volumes) {
        if (!isObj(v)) continue;
        out.push({
          grade: g.grade,
          volume: v.name ?? v.volume ?? v.title ?? '',
          units: v.chapters ?? v.units ?? v.sections ?? [],
        });
      }
    } else {
      out.push({ grade: g.grade, volume: g.volume ?? '', units: g.chapters ?? g.units ?? g.sections ?? [] });
    }
  }
  return out;
}

/** 校验并规范化一份课标内容（不负责 id/时间戳）。 */
export function normalizeCurriculumDraft(input: unknown, fallback: { name?: string; subject?: string; edition?: string; description?: string } = {}): { ok: true; draft: CurriculumDraft } | { ok: false; error: string } {
  if (!isObj(input)) return { ok: false, error: '课标文件格式不正确：顶层应是一个 JSON 对象。' };
  const name = cleanText(input.name, 80) || cleanText(fallback.name, 80);
  if (!name) return { ok: false, error: '请填写课标名称。' };
  const subject = subjectFromText(input.subject) ?? subjectFromText(fallback.subject);
  if (!subject) return { ok: false, error: '请选择学科（数学 / 物理 / 化学），或在 JSON 中填写 subject。' };
  const edition = cleanText(input.edition ?? input.publisher ?? input.version, 40) || cleanText(fallback.edition, 40);
  const description = cleanText(input.description ?? input.note, 400) || cleanText(fallback.description, 400);
  const rawBooks = Array.isArray(input.books) ? input.books : booksFromGrades(input.grades);
  if (!Array.isArray(rawBooks) || !rawBooks.length) return { ok: false, error: '没有找到目录：请至少提供 books 或 grades 中的一个年级。' };

  const books: CurriculumBook[] = [];
  const grouped = new Map<string, CurriculumBook>();
  let totalPoints = 0;
  for (let i = 0; i < rawBooks.length; i++) {
    const b = rawBooks[i];
    if (!isObj(b)) continue;
    const gv = gradeVolumeOf(b.grade, b.volume);
    if (!gv.grade) return { ok: false, error: `第 ${i + 1} 个目录缺少年级（grade）。` };
    const units = normalizeUnits(b.units ?? b.chapters ?? b.sections ?? b.units);
    if (!units.length) continue;
    let book = grouped.get(`${gv.grade}|${gv.volume}`);
    if (!book) {
      book = { grade: gv.grade, volume: gv.volume, units: [] };
      grouped.set(`${gv.grade}|${gv.volume}`, book);
      books.push(book);
    }
    for (const u of units) {
      // 同一本书里同名章节合并，不丢已有点
      const existing = book.units.find((x) => x.title === u.title);
      if (existing) {
        const seen = new Set(existing.points.map((p) => p.toLowerCase().replace(/\s+/g, '')));
        for (const p of u.points) {
          const k = p.toLowerCase().replace(/\s+/g, '');
          if (!seen.has(k)) {
            seen.add(k);
            existing.points.push(p);
            totalPoints++;
          }
        }
      } else {
        book.units.push(u);
        totalPoints += u.points.length;
      }
    }
  }
  if (!books.length || totalPoints === 0) return { ok: false, error: '没有解析到有效的知识点：每个章节至少需要一个知识点。' };
  if (totalPoints > 5000) return { ok: false, error: '课标目录过大（超过 5000 个知识点），请拆分后导入。' };
  // 与保存接口的 Schema 上限保持一致，避免预览通过、保存时才失败。
  if (books.length > 60) return { ok: false, error: '课标目录过大（超过 60 册），请拆分后导入。' };
  for (const book of books) {
    if (book.units.length > 200) return { ok: false, error: `「${book.grade}${book.volume ? ` ${book.volume}` : ''}」超过 200 章，请拆分后导入。` };
    for (const unit of book.units) {
      if (unit.points.length > 300) return { ok: false, error: `「${unit.title}」超过 300 个知识点，请拆分后导入。` };
    }
  }
  // 保持导入顺序更贴近老师手中的教材，但年级顺序稳定的在前。
  books.sort((a, b) => gradeSortIndex(a.grade) - gradeSortIndex(b.grade) || a.grade.localeCompare(b.grade, 'zh'));
  return { ok: true, draft: { name, subject, edition, description, books } };
}

/** 某课标在某年级下的教材册（年级不匹配时返回空数组）。 */
export function curriculumBooksFor(standard: CurriculumStandard | CurriculumDraft, grade: string | undefined): CurriculumBook[] {
  const g = canonicalGrade(grade);
  if (!g) return [];
  return standard.books.filter((b) => canonicalGrade(b.grade) === g);
}

/** 某课标在某年级下的全部知识点（去重、保持章节顺序）。 */
export function curriculumPointsFor(standard: CurriculumStandard | CurriculumDraft, grade: string | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const book of curriculumBooksFor(standard, grade)) {
    for (const unit of book.units) {
      for (const p of unit.points) {
        const k = p.toLowerCase().replace(/\s+/g, '');
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(p);
      }
    }
  }
  return out;
}

export function curriculumStats(standard: CurriculumDraft): { grades: number; books: number; chapters: number; points: number } {
  const grades = new Set(standard.books.map((b) => b.grade));
  let chapters = 0;
  let points = 0;
  for (const b of standard.books) {
    chapters += b.units.length;
    for (const u of b.units) points += u.points.length;
  }
  return { grades: grades.size, books: standard.books.length, chapters, points };
}

/** 解析 CSV 文本（支持双引号包裹、引号内换行和逗号；自动识别逗号/制表符分隔）。 */
function parseDelimited(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = firstLine.includes('\t') ? '\t' : firstLine.includes(',') ? ',' : firstLine.includes('，') ? '，' : '';
  if (!delim) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

function parseCsv(text: string, opts: CurriculumParseOptions): CurriculumParseResult {
  const rows = parseDelimited(text);
  if (rows.length < 2) return { ok: false, error: 'CSV/TSV 至少需要表头和一行数据。' };
  const headers = rows[0].map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());
  const find = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const iGrade = find('年级', 'grade');
  const iVolume = find('册别', '册', 'volume', 'book');
  const iChapter = find('章节', '章', '单元', 'chapter', 'unit');
  const iPoint = find('知识点', '考点', '目录项', 'point', 'knowledgepoint', 'knowledge_point');
  if (iGrade < 0 || iPoint < 0) return { ok: false, error: 'CSV 表头需要包含「年级」和「知识点」列（可选：册别、章节）。' };

  const grades = new Map<string, Map<string, Map<string, string[]>>>();
  let lastGrade = '';
  let lastVolume = '';
  let lastChapter = '';
  let count = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const rawGrade = cleanText(row[iGrade], 30) || lastGrade;
    if (!rawGrade) return { ok: false, error: `CSV 第 ${r + 1} 行缺少年级。` };
    const { grade, volume: inferred } = gradeVolumeOf(rawGrade, iVolume >= 0 ? row[iVolume] : '');
    const volume = cleanText(iVolume >= 0 ? row[iVolume] : '', 24) || inferred || lastVolume;
    const chapter = cleanText(iChapter >= 0 ? row[iChapter] : '', 80) || lastChapter || '未分章';
    const point = cleanKnowledgePoint(row[iPoint]);
    lastGrade = rawGrade;
    if (volume) lastVolume = volume;
    if (chapter) lastChapter = chapter;
    if (!point) continue;
    let byVolume = grades.get(grade);
    if (!byVolume) grades.set(grade, (byVolume = new Map()));
    let byChapter = byVolume.get(volume);
    if (!byChapter) byVolume.set(volume, (byChapter = new Map()));
    let pts = byChapter.get(chapter);
    if (!pts) byChapter.set(chapter, (pts = []));
    const k = point.toLowerCase().replace(/\s+/g, '');
    if (!pts.some((p) => p.toLowerCase().replace(/\s+/g, '') === k)) {
      pts.push(point);
      count++;
    }
  }
  if (!count) return { ok: false, error: 'CSV 中没有读到有效知识点。' };
  if (!opts.name?.trim()) return { ok: false, error: 'CSV/TSV 导入请在表单里填写课标名称。' };
  if (!subjectFromText(opts.subject)) return { ok: false, error: 'CSV/TSV 导入请选择学科。' };
  const books: CurriculumBook[] = [];
  for (const [grade, byVolume] of grades) {
    for (const [volume, byChapter] of byVolume) {
      books.push({ grade, volume, units: [...byChapter].map(([title, points]) => ({ title, points })) });
    }
  }
  const normalized = normalizeCurriculumDraft({ name: opts.name, subject: opts.subject, edition: opts.edition, description: opts.description, books });
  return normalized.ok ? { ok: true, drafts: [normalized.draft] } : normalized;
}

function isVolumeHeading(s: string): boolean {
  return /^(?:上册|下册|全一册|全册|必修|选择性必修|选修)/.test(s);
}

function parseMarkdown(text: string, opts: CurriculumParseOptions): CurriculumParseResult {
  const lines = text.split(/\r?\n/);
  const hasLevel3 = lines.some((l) => /^\s*###\s+/.test(l));
  let grade = '';
  let volume = '';
  let chapter = '';
  const booksMap = new Map<string, CurriculumBook>();
  let count = 0;
  const ensureBook = (): CurriculumBook | null => {
    if (!grade) return null;
    const k = `${grade}|${volume}`;
    let b = booksMap.get(k);
    if (!b) {
      b = { grade, volume, units: [] };
      booksMap.set(k, b);
    }
    return b;
  };
  const addPoint = (raw: string) => {
    const point = cleanKnowledgePoint(raw);
    const b = ensureBook();
    if (!point || !b) return;
    let unit = b.units.find((u) => u.title === (chapter || '未分章'));
    if (!unit) {
      unit = { title: chapter || '未分章', points: [] };
      b.units.push(unit);
    }
    if (!unit.points.some((p) => p.toLowerCase().replace(/\s+/g, '') === point.toLowerCase().replace(/\s+/g, ''))) {
      unit.points.push(point);
      count++;
    }
  };
  for (const rawLine of lines) {
    const line = rawLine.replace(/^\uFEFF/, '').trim();
    if (!line) continue;
    let m = line.match(/^#\s+(.+)$/);
    if (m) {
      const gv = gradeVolumeOf(m[1], '');
      grade = gv.grade;
      volume = gv.volume;
      chapter = '';
      continue;
    }
    m = line.match(/^##\s+(.+)$/);
    if (m && !line.startsWith('###')) {
      const h = cleanText(m[1], 80);
      if (hasLevel3 && isVolumeHeading(h)) volume = h;
      else chapter = h;
      continue;
    }
    m = line.match(/^###\s+(.+)$/);
    if (m) {
      chapter = cleanText(m[1], 80);
      continue;
    }
    m = line.match(/^(?:[-*•·]|\d+[.、．)）])\s*(.+)$/);
    if (m) addPoint(m[1]);
  }
  if (!count) return { ok: false, error: '没有读到知识点：Markdown 大纲用 # 年级、##（可选册别/章节）、- 知识点。' };
  if (!opts.name?.trim()) return { ok: false, error: 'Markdown/TXT 导入请在表单里填写课标名称。' };
  if (!subjectFromText(opts.subject)) return { ok: false, error: 'Markdown/TXT 导入请选择学科。' };
  // 没写 ### 时 ## 是章节；写了 ### 时 ## 识别为册别（若不是上册/下册则仍按章节处理）
  const normalized = normalizeCurriculumDraft({ name: opts.name, subject: opts.subject, edition: opts.edition, description: opts.description, books: [...booksMap.values()] });
  return normalized.ok ? { ok: true, drafts: [normalized.draft] } : normalized;
}

/** 从上传的文本自动识别 JSON / CSV / TSV / Markdown 并解析（返回 1 份或多份课标草稿）。 */
export function parseCurriculumText(rawText: string, opts: CurriculumParseOptions = {}): CurriculumParseResult {
  const text = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) return { ok: false, error: '导入内容为空，请选择文件或粘贴目录文本。' };
  const ext = (opts.fileName ?? '').toLowerCase().split('.').pop() ?? '';
  const startsJson = text.startsWith('{') || text.startsWith('[');
  if (ext === 'json' || startsJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: `JSON 解析失败：${e instanceof Error ? e.message : String(e)}` };
    }
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (!list.length) return { ok: false, error: 'JSON 里没有课标数据。' };
    const drafts: CurriculumDraft[] = [];
    for (let i = 0; i < list.length; i++) {
      const r = normalizeCurriculumDraft(list[i], opts);
      if (!r.ok) return { ok: false, error: list.length > 1 ? `第 ${i + 1} 份课标：${r.error.replace('请填写课标名称。', '缺少 name。')}` : r.error };
      drafts.push(r.draft);
    }
    return { ok: true, drafts };
  }
  if (ext === 'md' || ext === 'markdown' || ext === 'txt' || /^#\s+/m.test(text)) return parseMarkdown(text, opts);
  if (ext === 'csv' || ext === 'tsv' || text.includes(',') || text.includes('\t') || text.includes('，')) return parseCsv(text, opts);
  return { ok: false, error: '无法识别文件格式：请使用 JSON、CSV/TSV 或 Markdown 大纲。' };
}

export const CURRICULUM_JSON_TEMPLATE = JSON.stringify(
  {
    name: '示例：人教版初中数学（请改成你的课标名称）',
    subject: 'math',
    edition: '人教版',
    description: '按年级、册别、章节整理的教材目录，可在导入后修改名称',
    grades: [
      {
        grade: '七年级',
        volumes: [
          {
            name: '上册',
            chapters: [
              { title: '第一章 有理数', points: ['正数和负数', '有理数的加减法', '有理数的乘除法'] },
              { title: '第二章 整式的加减', points: ['单项式', '多项式', '整式的加减'] },
            ],
          },
        ],
      },
      {
        grade: '八年级',
        volumes: [{ name: '上册', chapters: [{ title: '第十一章 三角形', points: ['三角形的边', '三角形的高、中线与角平分线', '三角形的内角和'] }] }],
      },
    ],
  },
  null,
  2,
);

export const CURRICULUM_CSV_TEMPLATE = ['年级,册别,章节,知识点', '七年级,上册,第一章 有理数,正数和负数', '七年级,上册,第一章 有理数,有理数的加减法', '八年级,上册,第十一章 三角形,三角形的内角和'].join('\n');

export const CURRICULUM_MD_TEMPLATE = ['# 七年级 上册', '## 第一章 有理数', '- 正数和负数', '- 有理数的加减法', '', '# 八年级 上册', '## 第十一章 三角形', '- 三角形的内角和'].join('\n');
