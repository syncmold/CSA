import { useQuery } from '@tanstack/react-query'
import { fetchPlantYearNote, setPlantYearNote } from '../api/plantNote'
import { useWrite } from './useWrite'

const KEY = 'plant-year-note'

export function usePlantYearNote(plantId: string, year: number) {
  return useQuery({ queryKey: [KEY, plantId, year], queryFn: () => fetchPlantYearNote(plantId, year) })
}

export function useSetPlantYearNote() {
  return useWrite(setPlantYearNote, [[KEY]])
}
