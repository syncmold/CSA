-- 其他廠區（使用者 2026-12-10，Q175）：CSA 自己的廠區 OTHER（Q139）名稱照舊是「其他廠區」，但不再帶代碼顯示。
--   代碼   OTHER 不變（範本適用廠區、OMS 比對、指派表匯入都拿它對照）；畫面、PDF、檔名只寫「其他廠區」
--          （src/domain/plantChoice.ts 的 plantCodeName）。
--   公司   PDF 抬頭印公司名稱：SAMOA 改名「其他廠區」。
--   備註   每年做自評的境外公司不一樣：稽核室在簽核設定替這個廠區的每個年度寫一段備註（哪些境外公司做自評），
--          印在自評表 PDF 的整體結論下方。資料表不限廠區，畫面只在其他廠區出現。

update public.company c set name = '其他廠區'
 where c.name = 'SAMOA'
   and not exists (select 1 from public.company o where o.name = '其他廠區');

create table public.plant_year_note (
  plant_id uuid not null references public.plant (id) on delete cascade,
  year integer not null,
  note text not null check (btrim(note) <> '' and char_length(note) <= 500),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (plant_id, year)
);
comment on table public.plant_year_note is
  '廠區某一年度的備註（其他廠區：這一年是哪些境外公司做自評）；沒有備註就沒有這一列。只經下面的函式讀寫。';

alter table public.plant_year_note enable row level security;
revoke all on table public.plant_year_note from public, anon, authenticated;
grant select, insert, update, delete on table public.plant_year_note to service_role;

create function public.plant_year_note(p_plant_id uuid, p_year integer)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select n.note from public.plant_year_note n
   where n.plant_id = p_plant_id and n.year = p_year and public.current_emp_id() is not null
$$;
comment on function public.plant_year_note(uuid, integer) is '廠區這一年度的備註，沒有就是 null；登入的人都讀得到（簽核設定）。';
revoke execute on function public.plant_year_note(uuid, integer) from public, anon;
grant execute on function public.plant_year_note(uuid, integer) to authenticated;

create function public.set_plant_year_note(p_plant_id uuid, p_year integer, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not (public.is_audit_admin() or p_plant_id = any (public.my_staff_plant_ids())) then
    raise exception '只有稽核主管、系統維護員或負責這個廠區的稽核人員可以改備註' using errcode = '42501';
  end if;
  if v_note = '' then
    delete from public.plant_year_note where plant_id = p_plant_id and year = p_year;
    return;
  end if;
  insert into public.plant_year_note (plant_id, year, note, updated_by, updated_at)
  values (p_plant_id, p_year, v_note, public.current_emp_id(), now())
  on conflict (plant_id, year) do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
end
$$;
comment on function public.set_plant_year_note(uuid, integer, text) is
  '寫廠區這一年度的備註（空白就清掉）：稽核主管、系統維護員，或負責這個廠區的稽核人員（Q144）。最多 500 字。';
revoke execute on function public.set_plant_year_note(uuid, integer, text) from public, anon;
grant execute on function public.set_plant_year_note(uuid, integer, text) to authenticated;

create function public.assessment_plant_note(p_assessment_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select n.note
    from public.assessment a
    join public.annual_cycle c on c.id = a.cycle_id
    join public.plant_year_note n on n.plant_id = a.plant_id and n.year = c.year
   where a.id = p_assessment_id and a.id in (select public.my_visible_assessment_ids())
$$;
comment on function public.assessment_plant_note(uuid) is
  '這張自評表的廠區在它那個年度的備註（匯出 PDF 印在整體結論下方），沒有或看不到這張自評表就是 null。';
revoke execute on function public.assessment_plant_note(uuid) from public, anon;
grant execute on function public.assessment_plant_note(uuid) to authenticated;
