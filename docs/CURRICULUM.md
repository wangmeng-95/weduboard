# 教材课标目录

「按知识点出题」对话框中的知识点目录有两种来源：

1. **内置年级目录**：按当前学科 + 当前学段（年级）读取，切换年级会立即刷新；没有专门年级目录的学科仍按学段兜底。
2. **导入的教材课标版本**：在目录上方的版本下拉框选择，或点「课标库」导入、选用、删除。一个版本按 **年级 → 册别 → 章节 → 知识点** 组织，只显示当前年级的内容。

切换年级只刷新目录，不会清空已选知识点，方便跨年级复习的综合题；已选标签始终可见，可逐项移除。

## 导入

入口：出题对话框 → 展开目录 →「课标库」→「导入课标」。支持粘贴文本或选择不超过 3 MB 的文件，先解析预览、确认后保存。界面内提供三种格式的模板下载。

### JSON

一份对象是一个版本，传数组可一次导入多个版本。推荐用 `books`；也兼容 `grades → volumes → chapters` 的嵌套写法。

```json
{
  "name": "人教版初中数学（2022）",
  "subject": "数学",
  "edition": "人教版",
  "description": "可选备注",
  "books": [
    {
      "grade": "七年级",
      "volume": "上册",
      "units": [
        { "title": "第一章 有理数", "points": ["正数和负数", "有理数的加减法"] }
      ]
    }
  ]
}
```

- `subject` 可写 `数学` / `物理` / `化学` 或 `math` / `physics` / `chemistry`；缺省时取导入表单里的学科。
- `name` 缺省时取表单里的名称；两处都没有会提示补全。
- `grade` 支持 `七年级上册`、`初二`、`高中二年级` 等写法，统一归一为 `七年级`、`八年级`、`高二`。
- 同一本书内的同名章节会合并且知识点去重；同一版本内同年级多册都会保留。

### CSV / TSV

第一行表头为 `年级,册别,章节,知识点`（也识别 `grade,volume,chapter,point` 等英文列名）。一个知识点一行；同一章节重复写多行即可，后续行可留空年级、册别、章节沿用上一行。支持逗号、制表符和中文逗号分隔，双引号字段支持逗号与换行。Excel 可直接另存为 CSV 后导入。

### Markdown / TXT

```markdown
# 七年级 上册
## 第一章 有理数
- 正数和负数
- 有理数的加减法
```

`#` 写年级（可同时写册别），`##` 写章节，`-` / `*` / `1.` 开头写知识点。如果使用 `###` 写章节，则 `##` 可写册别（如 `上册`）。

### 规范化与限制

- 知识点复用 `cleanKnowledgePoint` 清洗，每个知识点最长 20 字；同一章节内去重。
- 单份课标最多 5000 个知识点、60 册、每册 200 章、每章 300 个知识点；完整校验在前端解析和保存接口两端执行。
- 同名版本可以并存、互不覆盖；每个版本有独立 `id`（`cur_` 前缀）。
- 导入的是**目录数据**，不会上传或外发课标全文，也不会调用模型。

## 存储与接口

- SQLite 迁移 v18 新增 `curriculum_standards` 表：`id, name, subject, edition, description, data_json, created_at, updated_at`；`data_json` 只存 `{ books }`。
- `GET /api/data/curricula` → `{ standards: CurriculumStandard[] }`，按更新时间倒序。
- `POST /api/data/curricula`，请求体为 `{ name, subject, edition?, description?, books }` → `{ standard }`；校验失败返回 400。
- `DELETE /api/data/curricula/:id` → `{ ok: true }`；不存在返回 404。
- 课标目录包含在跨机备份里；导入更早版本的备份（没有该表）时按空表处理，保持兼容，损坏的 `data_json` 会被拒绝。
- 前端按学科记住上次选用的课标版本（`localStorage: wb.compose.curriculumSource.v1`）；如果该版本已删除则自动回到内置目录。

## 代码位置

- 共用的数据模型、年级归一与解析器：`server/src/shared/curriculum.ts`（Web 端通过 `web/src/knowledge/curriculum.ts` 复用）。
- 内置年级目录：`server/src/shared/knowledge.ts` 的 `KP_GRADE_CATALOG` 与 `catalogFor()`。
- 目录选择界面：`web/src/ai/CurriculumBrowser.tsx`；导入与管理：`web/src/ai/CurriculumManager.tsx`。
- 校验：`npm run check:curriculum`（目录随年级变化、解析、SQLite、HTTP、备份恢复）。
