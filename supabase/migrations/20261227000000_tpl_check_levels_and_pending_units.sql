-- 送核定與核定前多兩項檢查：章節層級不跳層（Q161）、自評單位不能還是「待指定單位」（Q160 (5)）。
-- 兩項都只換 tpl_check_complete；已生效的版本不會再經過這個檢查，複製成下一版後送核定時才會檢查到。
--
-- (1) 章節層級（Q161；ADR-0001：規則放在 Postgres）。
-- 範本內容頁可以替每個章節選層級（第 1–3 層）之後，「第一個章節是第 1 層、往下一次只能深一層」這條規則原本只有畫面守著：
-- 資料表只檢查 level 在 1–3，直接呼叫 tpl_save_version 可以存出跳層的版本，畫面會把它畫成別的層級，和存的不一樣。
-- 題庫管理的同一條規則在寫入時就擋（20261125000000，hint section_level）；這裡編修中的版本是邊打邊存，
-- 所以比照其他內容檢查，放在送核定與核定前的 tpl_check_complete：不合就丟 23514，hint 一樣是 section_level。
--
-- (2) 待指定單位（Q160 (5)，使用者 2026-12-03）。「待指定單位」是轉檔時原檔沒有單位欄或格子空白留下的暫定單位，不是真的部門
-- （Q142：發出去沒人能答，現行題庫在發起檢查擋）。自評範本管理的版本要核定才生效，所以在這裡擋：控制作業的範本只要有
-- 控制要點的預設單位還是它、或要素類範本整份的單位是它，就不能送核定、也不能核定（稽核主管也一樣），hint unit_pending。
-- 單位用名稱認，同 launch_check（20261210000000）。廠區另外指定的單位（tpl_plant_unit）不經過核定，不在這裡檢查。

create or replace function public.tpl_check_complete(p_version public.tpl_version)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  is_cycle boolean;
begin
  is_cycle := public.tpl_units_per_point(p_version.template_id);
  if not exists (select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id where s.version_id = p_version.id) then
    raise exception '至少要有一個控制要點' using errcode = '23514', hint = 'no_points';
  end if;
  if exists (select 1 from public.tpl_section s where s.version_id = p_version.id and btrim(s.name) = '') then
    raise exception '有章節沒有名稱' using errcode = '23514', hint = 'blank_section';
  end if;
  -- 層級：第一個章節是 1，每個最多比前一個深一層（1–3 由資料表的 check 守著）。
  if exists (
       select 1
       from (select s.level, lag(s.level) over (order by s.position) as prev
             from public.tpl_section s where s.version_id = p_version.id) t
       where t.level > coalesce(t.prev, 0) + 1) then
    raise exception '章節的層級不對：第一個章節是第 1 層，往下一次只能深一層' using errcode = '23514', hint = 'section_level';
  end if;
  if exists (select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id
             where s.version_id = p_version.id and btrim(cp.text) = '') then
    raise exception '有控制要點是空白的' using errcode = '23514', hint = 'blank_point';
  end if;
  if is_cycle and exists (
       select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id
       where s.version_id = p_version.id
         and not exists (select 1 from public.tpl_control_point_unit u where u.control_point_id = cp.id)) then
    raise exception '有控制要點還沒指定自評單位' using errcode = '23514', hint = 'unit_missing';
  end if;
  if not is_cycle and p_version.element_unit_id is null then
    raise exception '還沒指定這份範本由哪個自評單位作答' using errcode = '23514', hint = 'element_unit_missing';
  end if;
  -- 「待指定單位」不是真的部門：還掛著它就是還沒設定好。
  if exists (
       select 1 from public.assessing_unit u
       where u.name = '待指定單位'
         and (u.id = p_version.element_unit_id
              or exists (select 1 from public.tpl_control_point_unit cpu
                         join public.tpl_control_point cp on cp.id = cpu.control_point_id
                         join public.tpl_section s on s.id = cp.section_id
                         where s.version_id = p_version.id and cpu.assessing_unit_id = u.id))) then
    raise exception '有自評單位還是「待指定單位」' using errcode = '23514', hint = 'unit_pending';
  end if;
end;
$$;
comment on function public.tpl_check_complete(public.tpl_version) is
  '送核定與核定前的檢查（Q158 (2)、Q160 (5)、Q161）：至少一個控制要點、章節有名稱、章節層級不跳層、控制要點不空白、'
  '自評單位都有指定而且不是「待指定單位」；不合就丟 23514，hint 是問題代號。';
