// 廠區的年度備註（其他廠區：這一年是哪些境外公司做自評，使用者 2026-12-10）。只經資料庫的函式讀寫；誰能改由
// 資料庫決定（ADR-0001）：稽核主管、系統維護員，或負責這個廠區的稽核人員。
import { check } from './result'
import { supabase } from './supabase'

/** Null when the plant has no note for the year. */
export async function fetchPlantYearNote(plantId: string, year: number): Promise<string | null> {
  const { data, error } = await supabase.rpc('plant_year_note', { p_plant_id: plantId, p_year: year })
  if (error) throw error
  return (data as string | null) ?? null
}

/** An empty note clears it. */
export function setPlantYearNote(plantId: string, year: number, note: string): Promise<void> {
  return check(supabase.rpc('set_plant_year_note', { p_plant_id: plantId, p_year: year, p_note: note }))
}
