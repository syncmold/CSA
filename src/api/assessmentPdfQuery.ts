// 匯出 PDF (#7): what the PDF is made from. Kept apart from assessmentPdf.ts (which goes through the browser
// client) and given the client, so tests/db reads it exactly as the page does, signed in as each 簽核人.
// Who may read it is RLS's call, as for the page (ADR-0001).
import type { SupabaseClient } from '@supabase/supabase-js'
import { ANSWER_CHANGE_COLUMNS, type AnswerChange } from './answerModel'
import type { Assessment } from './assessments'
import type { PdfCompany } from './plants'
import { ASSESSMENT_COMPANY, ASSESSMENT_TREE, SIGNOFF_COLUMNS } from './assessmentQuery'
import type { Signoff } from './signoffModel'

export interface AssessmentPdfSource {
  /** As stored; the PDF puts sections, control points and 關卡 in order itself. */
  assessment: Assessment
  /** The whole 簽核歷程, voided sign-offs included. */
  signoffs: Signoff[]
  /** The 答案修改紀錄 the exporter may see (RLS, as for the answers; Q155). */
  changes: AnswerChange[]
  company: PdfCompany
  /** The plant's 備註 for the 自評表's 年度 (其他廠區), null when it has none. */
  plantNote: string | null
}

type Company = AssessmentPdfSource['company']

/**
 * One read of the 自評表 with its company, one of its 簽核歷程, one of its 答案修改紀錄 and one of its plant's 年度備註; null when RLS hides it (or it
 * does not exist).
 */
export async function readAssessmentPdfSource(client: SupabaseClient, id: string): Promise<AssessmentPdfSource | null> {
  const [row, signoffs, changes, note] = await Promise.all([
    client
      .from('assessment')
      .select(`${ASSESSMENT_TREE},${ASSESSMENT_COMPANY}`)
      .eq('id', id)
      .maybeSingle<Assessment & { pdf_company: { company: Company } }>(),
    client.from('assessment_signoff').select(SIGNOFF_COLUMNS).eq('assessment_id', id).order('signed_at').order('serial_no'),
    client.from('assessment_answer_change').select(ANSWER_CHANGE_COLUMNS).eq('assessment_id', id).order('changed_at').order('id'),
    client.rpc('assessment_plant_note', { p_assessment_id: id }),
  ])
  if (row.error) throw row.error
  if (signoffs.error) throw signoffs.error
  if (changes.error) throw changes.error
  if (note.error) throw note.error
  if (!row.data) return null
  const { pdf_company, ...assessment } = row.data
  return {
    assessment,
    signoffs: signoffs.data as unknown as Signoff[],
    changes: changes.data as unknown as AnswerChange[],
    company: pdf_company.company,
    plantNote: (note.data as string | null) ?? null,
  }
}
