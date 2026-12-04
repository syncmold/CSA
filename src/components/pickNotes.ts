// What OMS pointed out about whoever was just picked for a 關卡 (another plant's colleague, OMS not asked, …), said once
// they are on it (#218). One place for 簽核設定's route and its issued 自評表.
import type { MessageInstance } from 'antd/es/message/interface'
import type { TFunction } from 'i18next'
import type { PickerRow } from '../../exchange/core'
import { formatSigner } from '../domain/signoff'
import type { PickNote } from './PlantEmployeeSelect'

/** `t` is the `assignment` namespace; `plant` the 廠區代碼 the 關卡 belongs to. */
export function warnPickNotes(
  messageApi: MessageInstance,
  t: TFunction,
  picked: Pick<PickerRow, 'emp_id' | 'name' | 'factory_code'>,
  notes: readonly PickNote[],
  plant: string,
): void {
  const person = formatSigner(picked.name, picked.emp_id)
  for (const note of notes) void messageApi.warning(t(`picker.assigned.${note}`, { person, plant, home: picked.factory_code }), 8)
}
