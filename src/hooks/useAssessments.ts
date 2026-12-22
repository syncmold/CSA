import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchAssessment, type AssessmentView } from '../api/assessments'
import { useContentText } from './useContentText'

/**
 * One 自評表, its 範本 and 廠區 names, 章節, 控制要點 and 關卡 (with their 分流 unit) in the page's language (越南文 and 泰文 so far). The
 * 自評單位 answers are saved under stay 中文 (editable_unit_name, revisable_unit_name, the units of the control points):
 * the components translate them where they show them. Writes go by 關卡 position, never by these names.
 */
export function useAssessment(id: string | undefined) {
  const tContent = useContentText()
  const select = useCallback((a: AssessmentView | null) => a && translateAssessment(a, tContent), [tContent])
  return useQuery({
    queryKey: ['assessment', id],
    queryFn: () => fetchAssessment(id!),
    enabled: !!id,
    select,
  })
}

function translateAssessment(a: AssessmentView, tContent: (text: string) => string): AssessmentView {
  // A 分流 關卡's unit goes with its name, so stepLabel and nameInBranch still find the one in the other.
  const step = <S extends { name: string; branch_unit_name: string | null }>(s: S): S => ({
    ...s,
    name: tContent(s.name),
    branch_unit_name: s.branch_unit_name && tContent(s.branch_unit_name),
  })
  const steps = a.assessment_step.map(step)
  return {
    ...a,
    template_name: tContent(a.template_name),
    plant: { ...a.plant, name: tContent(a.plant.name) },
    assessment_section: a.assessment_section.map((s) => ({
      ...s,
      name: tContent(s.name),
      assessment_control_point: s.assessment_control_point.map((p) => ({ ...p, text: tContent(p.text) })),
    })),
    assessment_step: steps,
    my_current_steps: a.my_current_steps.map(step),
    // The same object as in assessment_step, as fetchAssessment hands it out.
    currentStep: a.currentStep && (steps.find((s) => s.id === a.currentStep!.id) ?? null),
  }
}
