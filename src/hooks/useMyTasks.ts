import { useQuery } from '@tanstack/react-query'
import { fetchMyTasks, type MyTask } from '../api/myTasks'
import { useContentFields } from './useContentText'

/** `staleTime`: how old the list may be before a new mount refetches it (default: always refetch). */
export function useMyTasks(empId: string | undefined, staleTime = 0) {
  const select = useContentFields<MyTask>('plant_name', 'template_name', 'step_name')
  return useQuery({
    queryKey: ['my-tasks', empId],
    queryFn: fetchMyTasks,
    select,
    enabled: !!empId,
    staleTime,
  })
}
