// /api/data/curricula：课标版本的读取、导入与删除。
import { getJson, sendJson } from '../persistence/api';
import type { CurriculumDraft, CurriculumStandard } from '../knowledge/curriculum';

export async function listCurricula(): Promise<CurriculumStandard[]> {
  const r = await getJson<{ standards: CurriculumStandard[] }>('/curricula');
  return Array.isArray(r.standards) ? r.standards : [];
}

export async function createCurriculum(draft: CurriculumDraft): Promise<CurriculumStandard> {
  const r = await sendJson<{ standard: CurriculumStandard }>('/curricula', 'POST', draft);
  return r.standard;
}

export async function deleteCurriculum(id: string): Promise<void> {
  await sendJson<{ ok: boolean }>(`/curricula/${encodeURIComponent(id)}`, 'DELETE');
}

export function curriculumErrorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return '操作失败，请稍后重试。';
}
