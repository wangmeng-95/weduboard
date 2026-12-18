// 课标库：导入、预览、选用和删除不同版本的教材课标目录。
// 解析规则与后端共用 server/src/shared/curriculum.ts，前端只负责读文件、预览和调用接口。
import { useEffect, useState, type ChangeEvent } from 'react';
import { Icon } from '../ui/icons';
import { Select } from '../ui/controls';
import { askConfirm } from '../ui/ChoiceDialog';
import { SUBJECTS, SUBJECT_IDS, type SubjectId } from '../subjects/subjects';
import {
  CURRICULUM_CSV_TEMPLATE,
  CURRICULUM_JSON_TEMPLATE,
  CURRICULUM_MD_TEMPLATE,
  curriculumPointsFor,
  curriculumStats,
  parseCurriculumText,
  type CurriculumDraft,
  type CurriculumStandard,
} from '../knowledge/curriculum';
import { createCurriculum, curriculumErrorMessage, deleteCurriculum } from './curriculumApi';

const MAX_IMPORT_BYTES = 3 * 1024 * 1024;

const SUBJECT_OPTIONS = SUBJECT_IDS.map((id) => ({ value: id, label: SUBJECTS[id].label }));

function downloadTemplate(fileName: string, text: string, bom = false) {
  const blob = new Blob([bom ? '\uFEFF' : '', text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function gradeSummary(s: CurriculumStandard): string {
  const grades = [...new Set(s.books.map((b) => b.grade))];
  return grades
    .slice(0, 8)
    .map((g) => `${g} ${curriculumPointsFor(s, g).length}`)
    .join(' · ') + (grades.length > 8 ? ' …' : '');
}

interface ImportForm {
  name: string;
  subject: SubjectId;
  edition: string;
  description: string;
}

export function CurriculumManager({
  subjectId,
  standards,
  selectedId,
  onChanged,
  onUse,
  onClose,
}: {
  subjectId: SubjectId;
  standards: CurriculumStandard[];
  selectedId: string;
  onChanged: () => Promise<void>;
  onUse: (id: string, standard?: CurriculumStandard) => void;
  onClose: () => void;
}) {
  const [openImport, setOpenImport] = useState(standards.length === 0);
  const [form, setForm] = useState<ImportForm>({ name: '', subject: subjectId, edition: '', description: '' });
  const [fileName, setFileName] = useState('');
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<CurriculumDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 内层还有下拉菜单或删除确认框时交给它们先处理。
      if (document.querySelector('.ui-menu, .choice-backdrop--top')) return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const patchForm = (patch: Partial<ImportForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDrafts(null);
    setNotice('');
    setError('');
  };

  const resetImport = () => {
    setFileName('');
    setText('');
    setDrafts(null);
    setError('');
    setForm((f) => ({ ...f, name: '', edition: '', description: '' }));
  };

  const chooseFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError(`文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），请控制在 3 MB 以内。`);
      return;
    }
    setError('');
    setNotice('');
    try {
      const content = await file.text();
      const derived = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80);
      const nextName = form.name.trim() || derived;
      setText(content);
      setFileName(file.name);
      if (!form.name.trim()) setForm((f) => ({ ...f, name: derived }));
      const parsed = parseCurriculumText(content, {
        fileName: file.name,
        name: nextName,
        subject: form.subject,
        edition: form.edition.trim(),
        description: form.description.trim(),
      });
      if (parsed.ok) {
        setDrafts(parsed.drafts);
      } else {
        setDrafts(null);
        setError(parsed.error);
      }
    } catch {
      setError('读取文件失败，请重试或直接粘贴目录文本。');
    }
  };

  const analyze = () => {
    setError('');
    setNotice('');
    const parsed = parseCurriculumText(text, {
      fileName,
      name: form.name.trim(),
      subject: form.subject,
      edition: form.edition.trim(),
      description: form.description.trim(),
    });
    if (parsed.ok) {
      setDrafts(parsed.drafts);
    } else {
      setDrafts(null);
      setError(parsed.error);
    }
  };

  const importNow = async () => {
    if (busy) return;
    setError('');
    setNotice('');
    const parsed = parseCurriculumText(text, {
      fileName,
      name: form.name.trim(),
      subject: form.subject,
      edition: form.edition.trim(),
      description: form.description.trim(),
    });
    if (!parsed.ok) {
      setDrafts(null);
      setError(parsed.error);
      return;
    }
    setBusy(true);
    try {
      const created: CurriculumStandard[] = [];
      for (const draft of parsed.drafts) created.push(await createCurriculum(draft));
      await onChanged();
      // 传刚创建的对象：此时父组件的 standards 还是导入前的列表。
      onUse(created[0].id, created[0]);
      setNotice(`已导入 ${created.length} 个版本：${created.map((c) => `「${c.name}」`).join('、')}，并已选用第一个版本。`);
      resetImport();
      setOpenImport(false);
    } catch (err) {
      setError(curriculumErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: CurriculumStandard) => {
    if (busy) return;
    const yes = await askConfirm({
      title: '删除课标版本',
      message: `确定删除「${s.name}」吗？删除后无法恢复，已选中的知识点不会受影响。`,
      confirmLabel: '删除',
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteCurriculum(s.id);
      await onChanged();
      if (selectedId === s.id) onUse('');
      setNotice(`已删除「${s.name}」。`);
    } catch (err) {
      setError(curriculumErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const use = (id: string) => {
    onUse(id);
    setNotice(id ? '已选用该版本，关闭课标库后即可在目录中查看对应年级的知识点。' : '已切回内置年级目录。');
  };

  return (
    <div
      className="curriculum-manager-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="curriculum-manager" role="dialog" aria-modal="true" aria-label="课标库">
        <div className="curriculum-manager-head">
          <div>
            <h3>课标库</h3>
            <p>导入不同版本、不同学科的教材课标目录，按年级在出题时选用。当前学科：{SUBJECTS[subjectId].label}</p>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭课标库" onClick={onClose} disabled={busy}>
            <Icon name="close" size={16} />
          </button>
        </div>

        {notice && (
          <div className="curriculum-notice" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="curriculum-error" role="alert">
            {error}
          </div>
        )}

        <div className="curriculum-manager-scroll">
          <section className="curriculum-section">
            <div className="curriculum-section-head">
              <div>
                <strong>已导入的课标版本</strong>
                <span className="muted small">　共 {standards.length} 个；各学科版本都可以在这里管理</span>
              </div>
              <button type="button" className={`btn-sm ${openImport ? 'btn-ghost' : 'btn-primary'}`} onClick={() => setOpenImport((v) => !v)} disabled={busy}>
                <Icon name={openImport ? 'close' : 'plus'} size={14} /> {openImport ? '收起导入' : '导入课标'}
              </button>
            </div>

            {standards.length === 0 ? (
              <div className="curriculum-empty curriculum-list-empty">
                <Icon name="folder" size={24} />
                <strong>还没有导入课标版本</strong>
                <span>导入后，出题时可按年级和章节选择课标目录中的知识点。</span>
                <button type="button" className="btn-primary btn-sm" onClick={() => setOpenImport(true)}>
                  <Icon name="plus" size={14} /> 导入第一份课标
                </button>
              </div>
            ) : (
              <ul className="curriculum-list">
                {standards.map((s) => {
                  const stats = curriculumStats(s);
                  const current = s.id === selectedId;
                  const sameSubject = s.subject === subjectId;
                  return (
                    <li key={s.id} className={`curriculum-list-item ${current ? 'is-current' : ''}`}>
                      <div className="curriculum-list-main">
                        <div className="curriculum-list-title">
                          <strong>{s.name}</strong>
                          {s.edition && <span className="curriculum-badge">{s.edition}</span>}
                          <span className="curriculum-subject-badge">{SUBJECTS[s.subject]?.label ?? s.subject}</span>
                          {current && <span className="curriculum-current-badge">当前使用</span>}
                        </div>
                        <div className="curriculum-list-meta">
                          {stats.grades} 个年级 · {stats.books} 册 · {stats.chapters} 章 · {stats.points} 个知识点
                        </div>
                        <div className="curriculum-list-grades" title="各年级知识点数量">
                          {gradeSummary(s)}
                        </div>
                        {s.description && <div className="curriculum-list-desc">{s.description}</div>}
                      </div>
                      <div className="curriculum-list-actions">
                        <button
                          type="button"
                          className="btn-plain btn-sm"
                          disabled={busy || current}
                          title={sameSubject ? '在出题时使用这个版本' : `将在出题参数中切换到${SUBJECTS[s.subject]?.label ?? s.subject}学科并使用这个版本`}
                          onClick={() => use(s.id)}
                        >
                          {current ? '使用中' : sameSubject ? '选用' : `切到${SUBJECTS[s.subject]?.label ?? s.subject}使用`}
                        </button>
                        <button type="button" className="btn-plain btn-sm danger" onClick={() => void remove(s)} disabled={busy} aria-label={`删除课标版本 ${s.name}`}>
                          <Icon name="trash" size={13} /> 删除
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {openImport && (
            <section className="curriculum-section curriculum-import">
              <div className="curriculum-section-head">
                <div>
                  <strong>导入课标目录</strong>
                  <span className="muted small">　支持 JSON、CSV/TSV、Markdown/TXT</span>
                </div>
                <div className="curriculum-template-buttons">
                  <button type="button" className="link-btn" onClick={() => downloadTemplate('课标导入模板.json', CURRICULUM_JSON_TEMPLATE)}>
                    <Icon name="download" size={12} /> JSON 模板
                  </button>
                  <button type="button" className="link-btn" onClick={() => downloadTemplate('课标导入模板.csv', CURRICULUM_CSV_TEMPLATE, true)}>
                    <Icon name="download" size={12} /> CSV 模板
                  </button>
                  <button type="button" className="link-btn" onClick={() => downloadTemplate('课标导入模板.md', CURRICULUM_MD_TEMPLATE)}>
                    <Icon name="download" size={12} /> Markdown 模板
                  </button>
                </div>
              </div>

              <details className="curriculum-format-help">
                <summary>不知道文件怎么写？查看格式说明</summary>
                <ul>
                  <li>
                    <b>JSON</b>：一个对象就是一个版本，也可以传数组一次导入多个版本；含 name、subject、edition 和 books（年级 → 册别 → 章节 → points）。也兼容 grades→volumes→chapters 写法。
                  </li>
                  <li>
                    <b>CSV / TSV</b>：第一行表头为「年级,册别,章节,知识点」，一个知识点一行；同一章节写多行即可。Excel 可另存为 CSV 后导入。
                  </li>
                  <li>
                    <b>Markdown / TXT</b>：用 # 写年级+册别（如 # 七年级 上册），## 写章节，- 开头写知识点。
                  </li>
                  <li>年级可写 七年级、八年级上册、初二、高一 等；同一个版本里可以包含多个年级、多册。</li>
                </ul>
              </details>

              <div className="curriculum-file-row">
                <label className="curriculum-file-pick">
                  <Icon name="folder" size={14} /> 选择课标文件
                  <input type="file" accept=".json,.csv,.tsv,.txt,.md,.markdown,application/json,text/csv,text/tab-separated-values,text/markdown,text/plain" onChange={(e) => void chooseFile(e)} />
                </label>
                <span className="muted small">{fileName ? `已读取：${fileName}` : '也可以直接把目录文本粘贴到下面'}</span>
              </div>

              <div className="curriculum-form-grid">
                <label className="field-label">
                  <span>课标名称（CSV/大纲必填；JSON 可写在文件里）</span>
                  <input
                    className="field"
                    value={form.name}
                    maxLength={80}
                    placeholder="例如：人教版初中数学（2022年版）"
                    onChange={(e) => patchForm({ name: e.target.value })}
                  />
                </label>
                <label className="field-label">
                  <span>学科</span>
                  <Select<string>
                    value={form.subject}
                    options={SUBJECT_OPTIONS}
                    ariaLabel="导入课标的学科"
                    size="sm"
                    onChange={(v) => patchForm({ subject: v as SubjectId })}
                  />
                </label>
                <label className="field-label">
                  <span>版本 / 出版社（可选）</span>
                  <input
                    className="field"
                    value={form.edition}
                    maxLength={40}
                    placeholder="例如：人教版、北师大版、苏教版"
                    onChange={(e) => patchForm({ edition: e.target.value })}
                  />
                </label>
                <label className="field-label">
                  <span>说明（可选）</span>
                  <input
                    className="field"
                    value={form.description}
                    maxLength={400}
                    placeholder="例如：2022 新课标 / 使用年级 / 备注"
                    onChange={(e) => patchForm({ description: e.target.value })}
                  />
                </label>
              </div>

              <label className="field-label">
                <span>或粘贴目录文本</span>
                <textarea
                  className="field curriculum-textarea"
                  value={text}
                  rows={7}
                  spellCheck={false}
                  placeholder={'JSON、CSV/TSV 或 Markdown 大纲均可，例如：\n年级,册别,章节,知识点\n七年级,上册,第一章 有理数,正数和负数'}
                  onChange={(e) => {
                    setText(e.target.value);
                    setDrafts(null);
                    setNotice('');
                    setError('');
                  }}
                />
              </label>

              <div className="curriculum-import-actions">
                <button type="button" className="btn-plain btn-sm" onClick={analyze} disabled={busy || !text.trim()}>
                  解析并预览
                </button>
                <button type="button" className="btn-primary btn-sm" onClick={() => void importNow()} disabled={busy || !text.trim()}>
                  {busy ? '正在保存…' : drafts ? `导入并选用（${drafts.length} 个版本）` : '解析并导入'}
                </button>
                {text && (
                  <button type="button" className="btn-ghost btn-sm" onClick={resetImport} disabled={busy}>
                    清空
                  </button>
                )}
              </div>

              {drafts && (
                <div className="curriculum-preview">
                  <strong>解析成功，确认后导入：</strong>
                  <ul>
                    {drafts.map((d, i) => {
                      const stats = curriculumStats(d);
                      return (
                        <li key={`${d.name}-${i}`}>
                          <strong>{d.name}</strong>
                          <span className="curriculum-badge">{SUBJECTS[d.subject].label}</span>
                          {d.edition && <span className="curriculum-badge">{d.edition}</span>}
                          <span className="muted small">
                            {stats.grades} 个年级 · {stats.books} 册 · {stats.chapters} 章 · {stats.points} 个知识点
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="curriculum-manager-foot">
          <span className="muted small">导入的课标目录只保存在你的本地数据中，可随时删除。</span>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose} disabled={busy}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
