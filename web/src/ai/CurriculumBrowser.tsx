// 出题对话框里的目录选择区：
// - 目录来源可选「内置按年级目录」或任意一个已导入的课标版本；
// - 无论哪种来源，都只显示当前学科 + 当前年级的内容（切换年级即时刷新）；
// - 导入的目录按 册别 → 章节 → 知识点 展开；一个版本没有当前年级时，可直接点它包含的年级切换。
import { Icon } from '../ui/icons';
import { Select } from '../ui/controls';
import { SUBJECTS, type SubjectId } from '../subjects/subjects';
import { catalogFor, MAX_KP } from './knowledge';
import { canonicalGrade, curriculumBooksFor, curriculumPointsFor, type CurriculumStandard } from '../knowledge/curriculum';
import { curriculumStats } from '../knowledge/curriculum';

export function CurriculumBrowser({
  subjectId,
  grade,
  standards,
  selectedId,
  loading,
  loadError,
  points,
  onSelectSource,
  onSelectGrade,
  onToggle,
  onOpenManager,
  onReload,
}: {
  subjectId: SubjectId;
  grade: string;
  standards: CurriculumStandard[];
  selectedId: string;
  loading: boolean;
  loadError: string;
  points: string[];
  onSelectSource: (id: string) => void;
  onSelectGrade: (grade: string) => void;
  onToggle: (point: string) => void;
  onOpenManager: () => void;
  onReload: () => void;
}) {
  const subjectName = SUBJECTS[subjectId].label;
  const subjectStandards = standards.filter((s) => s.subject === subjectId);
  const active = subjectStandards.find((s) => s.id === selectedId) ?? null;
  const builtIn = catalogFor(subjectName, grade);
  const books = active ? curriculumBooksFor(active, grade) : [];
  const importedPoints = active ? curriculumPointsFor(active, grade) : [];
  const gradeLabel = grade || '未选年级';
  const options = [
    {
      value: '',
      label: '内置年级目录',
      hint: `${gradeLabel} · ${builtIn.length ? `${builtIn.length} 个知识点` : '该年级暂无目录'}`,
    },
    ...subjectStandards.map((s) => {
      const n = curriculumPointsFor(s, grade).length;
      const stats = curriculumStats(s);
      return {
        value: s.id,
        label: s.name,
        hint: `${s.edition || '自定义课标'} · ${gradeLabel} ${n ? `${n} 个知识点` : '无目录'} · 共 ${stats.points} 个`,
      };
    }),
  ];
  const isFull = (p: string) => points.length >= MAX_KP && !points.includes(p);
  const availableGrades = active ? [...new Set(active.books.map((b) => canonicalGrade(b.grade)).filter(Boolean))] : [];

  return (
    <div className="curriculum-browser">
      <div className="curriculum-toolbar">
        <Select<string>
          value={active ? active.id : ''}
          options={options}
          onChange={onSelectSource}
          ariaLabel="选择知识点目录来源（内置或已导入课标版本）"
          size="sm"
          searchable={options.length > 8}
          searchPlaceholder="搜索课标版本…"
          className="curriculum-source-select"
          minMenuWidth={300}
        />
        <button type="button" className="btn-plain btn-sm curriculum-manage-btn" onClick={onOpenManager} title="导入不同版本的教材课标，或管理已导入的版本">
          <Icon name="folder" size={13} /> 课标库
        </button>
      </div>
      {loading && <div className="curriculum-note">正在读取已导入的课标版本…</div>}
      {loadError && (
        <div className="curriculum-error" role="alert">
          <span>{loadError}</span>
          <button type="button" className="link-btn" onClick={onReload}>
            重试
          </button>
        </div>
      )}
      {active ? (
        <>
          <div className="curriculum-meta">
            <span className="curriculum-meta-name" title={active.description || active.name}>
              {active.name}
            </span>
            {active.edition && <span className="curriculum-badge">{active.edition}</span>}
            <span className="curriculum-meta-count">
              {gradeLabel} · {books.length} 册 · {importedPoints.length} 个知识点
            </span>
          </div>
          {books.length === 0 ? (
            <div className="curriculum-empty">
              <Icon name="tree" size={22} />
              <strong>《{active.name}》没有「{gradeLabel}」的目录</strong>
              {availableGrades.length > 0 ? (
                <>
                  <span>这个版本包含以下年级，点击切换学段：</span>
                  <div className="curriculum-grade-chips">
                    {availableGrades.map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={`kp-chip ${canonicalGrade(grade) === g ? 'is-active' : ''}`}
                        onClick={() => onSelectGrade(g)}
                      >
                        {g} · {curriculumPointsFor(active, g).length}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <span>这个课标版本还没有目录数据。</span>
              )}
              <span className="curriculum-empty-hint">也可以换一个课标版本，或切回「内置年级目录」。</span>
            </div>
          ) : (
            <div className="curriculum-tree" role="group" aria-label={`${active.name} ${gradeLabel} 教材目录`}>
              {books.map((book, bi) => (
                <div className="curriculum-book" key={`${book.grade}-${book.volume}-${bi}`}>
                  <div className="curriculum-book-title">
                    <span>{book.volume || '本册'}</span>
                    <small>
                      {book.units.length} 章 · {book.units.reduce((n, u) => n + u.points.length, 0)} 个知识点
                    </small>
                  </div>
                  {book.units.map((unit, ui) => (
                    <div className="curriculum-unit" key={`${unit.title}-${ui}`}>
                      <div className="curriculum-unit-title">{unit.title}</div>
                      <div className="curriculum-points">
                        {unit.points.map((p) => {
                          const on = points.includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              className={`kp-chip ${on ? 'is-active' : ''}`}
                              aria-pressed={on}
                              disabled={isFull(p)}
                              title={isFull(p) ? `最多选 ${MAX_KP} 个知识点，先移除一个再选` : p}
                              onClick={() => onToggle(p)}
                            >
                              {p}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="curriculum-meta">
            <span className="curriculum-meta-name">内置 {gradeLabel} 目录</span>
            <span className="curriculum-meta-count">{builtIn.length} 个知识点</span>
            <span className="curriculum-meta-hint">切换年级会自动更新 · 可导入教材课标版本</span>
          </div>
          {builtIn.length > 0 ? (
            <div className="kp-catalog curriculum-builtin" role="group" aria-label={`${subjectName}${gradeLabel}知识点目录`}>
              {builtIn.map((c) => {
                const on = points.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    className={`kp-chip ${on ? 'is-active' : ''}`}
                    aria-pressed={on}
                    disabled={isFull(c)}
                    title={isFull(c) ? `最多选 ${MAX_KP} 个知识点，先移除一个再选` : c}
                    onClick={() => onToggle(c)}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="curriculum-empty">
              <Icon name="tree" size={22} />
              <strong>内置目录暂无「{gradeLabel}」的{subjectName}知识点</strong>
              <span className="curriculum-empty-hint">可以切换年级，或点「课标库」导入该年级的教材课标目录。</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
