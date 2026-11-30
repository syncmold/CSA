import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAnswerChanges, saveAnswers, submitStep, type AnswerPayload } from '../api/answers'

const changesKey = (assessmentId: string | undefined) => ['assessment', assessmentId, 'answer-changes']

/**
 * 暫存 and 送出 for one 自評表. A 暫存 refreshes only the 答案修改紀錄 (it may have added some, Q155): the sheet keeps
 * its own copy of the answers. A successful 送出 refreshes the 自評表, 我的待簽 and 我參與的自評表.
 */
export function useAnswering(assessmentId: string) {
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: (payload: AnswerPayload) => saveAnswers(assessmentId, payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: changesKey(assessmentId) }),
  })

  const submit = useMutation({
    mutationFn: (stepPosition: number) => submitStep(assessmentId, stepPosition),
    onSuccess: async (result) => {
      if (!result.ok) return
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['assessment', assessmentId] }),
        queryClient.invalidateQueries({ queryKey: ['my-tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['my-assessments'] }),
      ])
    },
  })

  return { save, submit }
}

/** The 答案修改紀錄 of one 自評表 (Q155). Its key sits under ['assessment', id], so refreshing the 自評表 refreshes it too. */
export function useAnswerChanges(assessmentId: string | undefined) {
  return useQuery({
    queryKey: changesKey(assessmentId),
    queryFn: () => fetchAnswerChanges(assessmentId!),
    enabled: !!assessmentId,
  })
}
