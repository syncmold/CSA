import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addBranch,
  createRoute,
  createStep,
  deleteBranch,
  deleteRoute,
  deleteStep,
  fetchRoute,
  fetchRoutePlace,
  fetchRoutes,
  reorderSteps,
  updateStep,
  type RouteTree,
  type NewStepInput,
  type RouteStepRow,
} from '../api/approvalRoutes'
import { stepInput } from '../domain/routes'
import { applyOrder } from '../domain/templates'
import { useWrite } from './useWrite'

const LIST = ['approval-routes']
/**
 * 指派's view of the same routes (useAssignmentRoutes, the 指派表): a new route or a change of structure changes it too,
 * and 簽核設定 shows both on one page (Q159).
 */
const ASSIGNMENT_ROUTES = ['assignment', 'routes']

export function useApprovalRoutes() {
  return useQuery({ queryKey: LIST, queryFn: fetchRoutes })
}

export function useApprovalRoute(id: string | undefined) {
  return useQuery({
    queryKey: ['approval-routes', id],
    queryFn: () => fetchRoute(id!),
    enabled: !!id,
  })
}

/** Where an old route address leads (fetchRoutePlace). */
export function useRoutePlace(id: string) {
  return useQuery({ queryKey: ['approval-routes', 'place', id], queryFn: () => fetchRoutePlace(id) })
}

export function useCreateRoute() {
  return useWrite(createRoute, [LIST, ASSIGNMENT_ROUTES])
}

/**
 * The 流程編輯器 edits of one route. Every edit can change the 發起檢查 and the step count shown in the
 * list, so each refreshes every route query (the list key is a prefix of the single-route keys). A reorder shows the new order at once and the refetch replaces it
 * with the database's (or puts it back when the write was refused).
 */
export function useRouteEditing(routeId: string) {
  const queryClient = useQueryClient()

  return {
    createStep: useWrite(
      (input: NewStepInput, beforePosition: number | null, branchUnitId: string | null = null) => createStep(routeId, input, beforePosition, branchUnitId),
      [LIST, ASSIGNMENT_ROUTES],
    ),
    updateStep: useWrite(updateStep, [LIST, ASSIGNMENT_ROUTES]),
    deleteStep: useWrite(deleteStep, [LIST, ASSIGNMENT_ROUTES]),
    /**
     * Deletes a 分流 step. When it was the one that answers the unit's control points, `heir` (the next step of the
     * 分流) takes that over first (Q177), so the unit is never left with nobody to answer.
     */
    deleteBranchStep: useWrite(async (step: RouteStepRow, heir: RouteStepRow | null) => {
      if (heir) await updateStep(heir.id, { ...stepInput(heir), editable_unit_id: step.editable_unit_id })
      return deleteStep(step.id)
    }, [LIST, ASSIGNMENT_ROUTES]),
    reorderSteps: useWrite((ids: string[]) => {
      queryClient.setQueryData<RouteTree | null>(['approval-routes', routeId], (current) =>
        current ? { ...current, route_step: applyOrder(current.route_step, ids) } : current,
      )
      return reorderSteps(routeId, ids)
    }, [LIST, ASSIGNMENT_ROUTES]),
    addBranch: useWrite((unitId: string) => addBranch(routeId, unitId), [LIST, ASSIGNMENT_ROUTES]),
    deleteBranch: useWrite((unitId: string) => deleteBranch(routeId, unitId), [LIST, ASSIGNMENT_ROUTES]),
    /**
     * `confirmCode` is the 範本編號. The caller leaves the page afterwards, so a success refreshes the list alone
     * (refetching the deleted route would only come back empty); a refusal refreshes this route.
     */
    remove: useWrite(
      (confirmCode: string) =>
        deleteRoute(routeId, confirmCode).then(
          () => {
            void queryClient.invalidateQueries({ queryKey: LIST, exact: true })
            void queryClient.invalidateQueries({ queryKey: ASSIGNMENT_ROUTES })
          },
          (error: unknown) => {
            void queryClient.invalidateQueries({ queryKey: ['approval-routes', routeId] })
            throw error
          },
        ),
      [],
    ),
  }
}
