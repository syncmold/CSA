// 答題 (#5): 暫存與送出. Who may write what, and whether a submission is complete, is decided by the
// database (RLS + submit_assessment_step, ADR-0001); this file only calls it, types the answers, and turns
// database errors into the few outcomes the page shows (src/api/writeError.ts; the page never sees a SQLSTATE).
import { ANSWER_CHANGE_COLUMNS, type AnswerChange, type AnswerPayload, type SubmitResult } from './answerModel'
import { supabase } from './supabase'
import { toWriteError } from './writeError'

export * from './answerModel'

/**
 * 暫存: writes the given answers, 整體結論 and 整組不適用 (Q157) in one transaction. A write outside the editable scope
 * fails as a whole.
 */
export async function saveAnswers(assessmentId: string, payload: AnswerPayload): Promise<void> {
  const { error } = await supabase.rpc('save_assessment_answers', {
    p_assessment_id: assessmentId,
    p_answers: payload.answers,
    p_conclusions: payload.conclusions,
    p_section_na: payload.sectionNa,
  })
  if (error) throw toWriteError(error)
}

/** 送出 the 關卡 at `stepPosition`: the database validates its 自評單位 and, when complete, moves its 分流 on. */
export async function submitStep(assessmentId: string, stepPosition: number): Promise<SubmitResult> {
  const { data, error } = await supabase.rpc('submit_assessment_step', { p_assessment_id: assessmentId, p_step_position: stepPosition })
  if (error) throw toWriteError(error)
  return data as SubmitResult
}

/** The 答案修改紀錄 of a 自評表 the signed-in employee may see (RLS: those of the units whose answers they see), oldest first. */
export async function fetchAnswerChanges(assessmentId: string): Promise<AnswerChange[]> {
  const { data, error } = await supabase
    .from('assessment_answer_change')
    .select(ANSWER_CHANGE_COLUMNS)
    .eq('assessment_id', assessmentId)
    .order('changed_at')
    .order('id')
  if (error) throw error
  return data as unknown as AnswerChange[]
}
