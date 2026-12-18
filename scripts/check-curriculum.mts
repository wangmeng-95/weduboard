// 教材课标目录校验：
// 1. 内置知识点目录随年级变化（七/八年级等不再共用同一学段目录）；
// 2. JSON（含嵌套 grades / 数组多份）、CSV、TSV、Markdown/TXT 的解析与规范化；
// 3. SQLite v18 存储、HTTP 接口与备份/恢复（旧备份缺新表仍可导入）。
// 用法：npm run check:curriculum
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'wb-curriculum-'));
process.env.WEDUBOARD_DB_PATH = join(tmp, 'unused.sqlite');
process.env.WEDUBOARD_ACCESS_CODES = '';
process.env.LOG_LEVEL = 'silent';

const srv = (p: string) => new URL(`../server/src/${p}`, import.meta.url).href;
let step = 0;
const ok = (msg: string) => console.log(`PASS ${++step}. ${msg}`);

const { catalogFor, catalogGradeKey, KP_GRADE_CATALOG, KP_CATALOG, stageOf } = await import(srv('shared/knowledge.ts'));
const {
  canonicalGrade,
  CURRICULUM_JSON_TEMPLATE,
  CURRICULUM_CSV_TEMPLATE,
  CURRICULUM_MD_TEMPLATE,
  normalizeCurriculumDraft,
  parseCurriculumText,
  curriculumBooksFor,
  curriculumPointsFor,
  curriculumStats,
} = await import(srv('shared/curriculum.ts'));
const { openDatabase, schemaVersion, SCHEMA_VERSION } = await import(srv('storage/sqlite.ts'));
const { Repo, RepoError } = await import(srv('storage/repo.ts'));
const { exportData, importData } = await import(srv('storage/backup.ts'));
const { buildApp } = await import(srv('app.ts'));

try {
  // ====================== 1. 内置目录按年级变化 ======================
  {
    for (const [subject, byGrade] of Object.entries(KP_GRADE_CATALOG)) {
      for (const [grade, points] of Object.entries(byGrade)) {
        assert.ok(points.length > 0, `${subject} ${grade} should not be empty`);
        assert.equal(new Set(points).size, points.length, `${subject} ${grade} should not contain duplicates`);
      }
    }
    assert.equal(catalogGradeKey('初一'), '七年级');
    assert.equal(catalogGradeKey('初二'), '八年级');
    assert.equal(catalogGradeKey('七年级上册'), '七年级');
    assert.equal(catalogGradeKey('高中二年级'), '高二');
    assert.equal(canonicalGrade('初中三年级'), '九年级');

    const math7 = catalogFor('数学', '七年级');
    const math8 = catalogFor('数学', '八年级');
    assert.deepEqual(math7, [...KP_GRADE_CATALOG.数学.七年级!]);
    assert.deepEqual(math8, [...KP_GRADE_CATALOG.数学.八年级!]);
    assert.notDeepEqual(math7, math8, 'choosing another grade must change the built-in catalog');
    assert.ok(math7.includes('有理数') && !math7.includes('全等三角形'));
    assert.ok(math8.includes('全等三角形') && !math8.includes('有理数'));
    assert.deepEqual(catalogFor('数学', '初二'), math8, 'grade aliases should resolve to the same catalog');
    assert.deepEqual(catalogFor('数学', '八年级上册'), math8);
    assert.notDeepEqual(catalogFor('数学', '一年级'), catalogFor('数学', '二年级'));
    assert.notDeepEqual(catalogFor('数学', '高一'), catalogFor('数学', '高二'));
    for (const subject of ['数学', '物理', '化学'] as const) {
      assert.notDeepEqual(catalogFor(subject, '高一'), catalogFor(subject, '高三'));
    }
    // 没有按年级细分时的旧行为保留：仍按学段兜底。
    if (!KP_GRADE_CATALOG.物理.七年级) {
      assert.equal(stageOf('七年级'), '初中');
      assert.deepEqual(catalogFor('物理', '七年级'), [...(KP_CATALOG.物理.初中 ?? [])]);
    }
    ok('内置目录按年级动态变化；年级别名、学段兜底正常');
  }

  // ====================== 2. 导入解析 ======================
  {
    const template = parseCurriculumText(CURRICULUM_JSON_TEMPLATE, { fileName: 'template.json' });
    assert.ok(template.ok);
    assert.equal(template.drafts.length, 1);
    assert.equal(template.drafts[0].subject, 'math');
    assert.deepEqual(curriculumStats(template.drafts[0]), { grades: 2, books: 2, chapters: 3, points: 9 });
    assert.deepEqual(curriculumBooksFor(template.drafts[0], '七年级').map((b) => b.volume), ['上册']);
    assert.equal(curriculumPointsFor(template.drafts[0], '七年级').length, 6);
    assert.equal(curriculumPointsFor(template.drafts[0], '八年级').length, 3);
    assert.deepEqual(curriculumPointsFor(template.drafts[0], '小学'), []);

    const csv = parseCurriculumText(CURRICULUM_CSV_TEMPLATE, { fileName: 'template.csv', name: 'CSV 数学', subject: '数学' });
    assert.ok(csv.ok);
    assert.equal(csv.drafts.length, 1);
    assert.deepEqual(curriculumStats(csv.drafts[0]), { grades: 2, books: 2, chapters: 2, points: 3 });
    const md = parseCurriculumText(CURRICULUM_MD_TEMPLATE, { fileName: 'template.md', name: 'Markdown 数学', subject: '数学' });
    assert.ok(md.ok);
    assert.deepEqual(curriculumStats(md.drafts[0]), { grades: 2, books: 2, chapters: 2, points: 3 });
    assert.equal(canonicalGrade(md.drafts[0].books[0].grade), '七年级');
    assert.equal(md.drafts[0].books[0].volume, '上册');

    // JSON 数组可一次导入多个版本；兼容 grades → volumes → chapters 嵌套写法；清洗并去重。
    const multiple = parseCurriculumText(
      JSON.stringify([
        {
          name: '人教版初中数学',
          subject: '数学',
          edition: '人教版',
          books: [
            {
              grade: '初二',
              volume: '上册',
              units: [
                {
                  title: '第一章 三角形',
                  points: ['三角形的边', ' 三角形的高、中线与角平分线 ', '三角形的边'],
                },
              ],
            },
          ],
        },
        {
          name: '人教版高中物理',
          subject: '物理',
          grades: [{ grade: '高一', volumes: [{ name: '必修第一册', chapters: [{ title: '第一章 运动的描述', points: ['质点', '参考系'] }] }] }],
        },
      ]),
      { fileName: 'multiple.json' },
    );
    assert.ok(multiple.ok);
    assert.equal(multiple.drafts.length, 2);
    assert.equal(multiple.drafts[0].subject, 'math');
    assert.equal(multiple.drafts[0].books[0].grade, '八年级');
    assert.equal(multiple.drafts[0].books[0].volume, '上册');
    assert.deepEqual(multiple.drafts[0].books[0].units[0].points, ['三角形的边', '三角形的高、中线与角平分线']);
    assert.equal(multiple.drafts[1].subject, 'physics');
    assert.equal(multiple.drafts[1].books[0].grade, '高一');
    assert.equal(multiple.drafts[1].books[0].volume, '必修第一册');
    assert.deepEqual(multiple.drafts[1].books[0].units[0].points, ['质点', '参考系']);
    ok('JSON 模板/数组多份/grades 嵌套与 CSV/Markdown 模板解析正常');

    // CSV 支持重复年级、章节留空沿用上一行；TSV 同样支持。
    const csvText = [
      '年级,册别,章节,知识点',
      '初二,上册,第十一章 三角形,三角形的边',
      ',,,三角形的内角和',
      '初三,全一册,第二十一章 一元二次方程,一元二次方程',
    ].join('\n');
    const csv2 = parseCurriculumText(csvText, { fileName: 'book.CSV', name: '人教版初中数学', subject: '数学', edition: '人教版' });
    assert.ok(csv2.ok);
    const d2 = csv2.drafts[0];
    assert.equal(d2.books.length, 2);
    assert.equal(d2.books[0].units[0].title, '第十一章 三角形');
    assert.deepEqual(d2.books[0].units[0].points, ['三角形的边', '三角形的内角和']);
    assert.equal(d2.books[1].grade, '九年级');
    assert.equal(d2.edition, '人教版');
    const tsv = parseCurriculumText('年级\t册别\t章节\t知识点\n七年级\t上册\t第一章 有理数\t正数和负数', {
      fileName: 'book.tsv',
      name: 'TSV 数学',
      subject: '数学',
    });
    assert.ok(tsv.ok);
    assert.deepEqual(tsv.drafts[0].books[0].units[0].points, ['正数和负数']);
    ok('CSV 续行/引号字段/TSV 与 fallback 表单字段正常');

    // 引号内可以有逗号和换行。
    const quoted = parseCurriculumText('年级,册别,章节,知识点\n七年级,上册,"第一章, 有理数","正数,负数"\n', {
      fileName: 'q.csv',
      name: '引号测试',
      subject: '数学',
    });
    assert.ok(quoted.ok);
    assert.equal(quoted.drafts[0].books[0].units[0].title, '第一章, 有理数');
    assert.deepEqual(quoted.drafts[0].books[0].units[0].points, ['正数,负数']);

    // JSON 缺省名称/学科时取表单值；完全没有则报清楚错误。
    const fallback = parseCurriculumText(JSON.stringify({ books: [{ grade: '七年级', units: [{ title: '第一章', points: ['有理数'] }] }] }), {
      fileName: 'n.json',
      name: '表单名称',
      subject: '数学',
      edition: '苏教版',
    });
    assert.ok(fallback.ok);
    assert.equal(fallback.drafts[0].name, '表单名称');
    assert.equal(fallback.drafts[0].edition, '苏教版');
    const noName = parseCurriculumText(JSON.stringify({ subject: '数学', books: [{ grade: '七年级', units: [{ title: '第一章', points: ['有理数'] }] }] }), { fileName: 'x.json' });
    assert.equal(noName.ok, false);
    assert.match(noName.ok ? '' : noName.error, /课标名称/);
    const badCsv = parseCurriculumText('年级,章节\n七年级,第一章', { fileName: 'x.csv', name: 'X', subject: '数学' });
    assert.equal(badCsv.ok, false);
    assert.match(badCsv.ok ? '' : badCsv.error, /知识点/);
    const empty = parseCurriculumText('   ', {});
    assert.equal(empty.ok, false);
    const unknown = parseCurriculumText('这只是一段没有目录的内容', {});
    assert.equal(unknown.ok, false);
    // 服务端与前端共用解析器：经过 JSON 序列化再规范化不应丢数据。
    const normalized = normalizeCurriculumDraft(multiple.drafts[0]);
    assert.ok(normalized.ok);
    assert.deepEqual(normalized.draft, multiple.drafts[0]);
    // 与保存接口同口径的上限：在预览阶段就报错，而不是保存时才失败。
    const tooManyBooks = normalizeCurriculumDraft({
      name: '超限课标',
      subject: '数学',
      books: Array.from({ length: 61 }, (_, i) => ({ grade: '七年级', volume: `第${i + 1}册`, units: [{ title: '第一章', points: ['知识点'] }] })),
    });
    assert.equal(tooManyBooks.ok, false);
    assert.match(tooManyBooks.ok ? '' : tooManyBooks.error, /60 册/);
    const tooManyUnits = normalizeCurriculumDraft({
      name: '超限课标',
      subject: '数学',
      books: [{ grade: '七年级', volume: '上册', units: Array.from({ length: 201 }, (_, i) => ({ title: `第${i + 1}章`, points: ['知识点'] })) }],
    });
    assert.equal(tooManyUnits.ok, false);
    assert.match(tooManyUnits.ok ? '' : tooManyUnits.error, /200 章/);
    const tooManyPoints = normalizeCurriculumDraft({
      name: '超限课标',
      subject: '数学',
      books: [{ grade: '七年级', volume: '上册', units: [{ title: '第一章', points: Array.from({ length: 301 }, (_, i) => `知识点${i + 1}`) }] }],
    });
    assert.equal(tooManyPoints.ok, false);
    assert.match(tooManyPoints.ok ? '' : tooManyPoints.error, /300 个知识点/);
    ok('解析错误提示、缺省字段、CSV 引号转义与规范化幂等正常');
  }

  // ====================== 3. SQLite 仓储与 HTTP ======================
  {
    const db = openDatabase(':memory:');
    const repo = new Repo(db);
    assert.ok(SCHEMA_VERSION >= 18);
    assert.equal(schemaVersion(db), SCHEMA_VERSION);
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='curriculum_standards'").get());

    const created = repo.createCurriculum({
      name: '人教版初中数学（2022）',
      subject: '数学',
      edition: '人教版',
      description: '七、八年级',
      books: [
        { grade: '七年级上册', units: [{ title: '第一章 有理数', points: ['正数和负数', '有理数的加减法', '正数和负数'] }] },
        { grade: '八年级', volume: '上册', units: [{ title: '第十一章 三角形', points: ['三角形的边'] }] },
      ],
    });
    assert.match(created.id, /^cur_[0-9a-f]+$/);
    assert.equal(created.subject, 'math');
    assert.equal(created.books[0].grade, '七年级');
    assert.equal(created.books[0].volume, '上册');
    assert.deepEqual(created.books[0].units[0].points, ['正数和负数', '有理数的加减法']);
    assert.equal(repo.listCurricula().length, 1);
    assert.deepEqual(repo.getCurriculum(created.id), created);
    // 同名版本可并存（便于对照），各自有独立 id。
    const another = repo.createCurriculum({
      name: '人教版初中数学（2022）',
      subject: '数学',
      edition: '北师大版',
      books: [{ grade: '七年级', units: [{ title: '丰富的图形世界', points: ['生活中的立体图形'] }] }],
    });
    assert.notEqual(another.id, created.id);
    assert.equal(repo.listCurricula().length, 2);
    assert.throws(
      () => repo.createCurriculum({ name: '无目录', subject: '数学', books: [] }),
      (e: unknown) => e instanceof RepoError && e.code === 'INVALID',
    );
    assert.equal(repo.deleteCurriculum(created.id), true);
    assert.equal(repo.getCurriculum(created.id), null);
    assert.equal(repo.deleteCurriculum(created.id), false);
    assert.equal(repo.listCurricula().length, 1);
    ok('SQLite v18 迁移、创建/读取/同名并存/删除与校验正常');

    const app = await buildApp(repo, { logger: false, serveWeb: false });
    await app.ready();
    try {
      let r = await app.inject({ method: 'GET', url: '/api/data/curricula' });
      assert.equal(r.statusCode, 200);
      assert.equal(r.json().standards.length, 1);
      r = await app.inject({
        method: 'POST',
        url: '/api/data/curricula',
        payload: {
          name: '苏教版初中数学',
          subject: '数学',
          edition: '苏教版',
          books: [{ grade: '七年级', volume: '上册', units: [{ title: '第一章', points: ['有理数'] }] }],
        },
      });
      assert.equal(r.statusCode, 200, r.body);
      const posted = r.json().standard;
      assert.match(posted.id, /^cur_/);
      assert.equal(posted.edition, '苏教版');
      r = await app.inject({ method: 'GET', url: '/api/data/curricula' });
      assert.equal(r.json().standards.length, 2);
      r = await app.inject({ method: 'POST', url: '/api/data/curricula', payload: { name: '坏数据', subject: '数学', books: [] } });
      assert.equal(r.statusCode, 400);
      r = await app.inject({ method: 'DELETE', url: `/api/data/curricula/${posted.id}` });
      assert.equal(r.statusCode, 200);
      r = await app.inject({ method: 'DELETE', url: `/api/data/curricula/${posted.id}` });
      assert.equal(r.statusCode, 404);
    } finally {
      await app.close();
    }
    ok('HTTP /api/data/curricula 读取/新增/非法校验/删除/404 正常');

    // 备份恢复：带课标版本完整往返；旧备份缺少 curriculum_standards 时仍可导入。
    const src = new Repo(openDatabase(':memory:'));
    const source = src.createCurriculum(multipleDraft());
    const raw = exportData(src);
    const backup = JSON.parse(raw);
    assert.equal(backup.payload.tables.curriculum_standards.length, 1);
    assert.equal(backup.payload.tables.curriculum_standards[0].id, source.id);
    const dst = new Repo(openDatabase(':memory:'));
    const imported = importData(dst, backup);
    assert.equal(imported.added.curriculum_standards, 1);
    assert.deepEqual(dst.listCurricula(), src.listCurricula());
    const legacy = JSON.parse(raw);
    delete legacy.payload.tables.curriculum_standards;
    legacy.checksum = createHash('sha256').update(JSON.stringify(legacy.payload)).digest('hex');
    const old = new Repo(openDatabase(':memory:'));
    const importedOld = importData(old, legacy);
    assert.equal(importedOld.added.curriculum_standards, 0);
    assert.equal(old.listCurricula().length, 0);
    // 篡改课标数据（books 不是数组）必须被备份校验拒绝。
    const bad = JSON.parse(raw);
    bad.payload.tables.curriculum_standards[0].data_json = JSON.stringify({ books: 'oops' });
    bad.checksum = createHash('sha256').update(JSON.stringify(bad.payload)).digest('hex');
    const target = new Repo(openDatabase(':memory:'));
    assert.throws(() => importData(target, bad), /备份文件损坏/);
    assert.equal(target.listCurricula().length, 0);
    dst.db.close();
    old.db.close();
    target.db.close();
    src.db.close();
    ok('备份导出/恢复与旧备份兼容；损坏课标数据会被拒绝');

    db.close();
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nALL ${step} CURRICULUM CHECKS PASSED`);

function multipleDraft() {
  return {
    name: '备份测试课标',
    subject: '数学' as const,
    edition: '人教版',
    description: '',
    books: [{ grade: '七年级', volume: '上册', units: [{ title: '第一章', points: ['有理数'] }] }],
  };
}
