-- 廠區自評單位（Q160 (3)）：題目跟著範本版本，自評單位由各廠區各自指定。
--
-- 起因：題庫正規化的定稿裡，自評單位是每個廠區各記一份；控制作業 1202 個控制要點中有 205 個各廠不同（多半是個別控制要點
-- 不同，不是整組換單位）。使用者不要因此拆成不同版本，所以：
--   * 範本版本上的單位（tpl_control_point_unit）是「預設單位」，全部選用這份範本的廠區都照它；
--   * 某廠區不一樣時記在這張表（廠區 × 自評範本 × 控制要點），改它立刻生效、不產生新版本、不用核定；
--   * 發起時那個廠區有另外指定就用它的，沒有就用預設單位（切換後由發起函式讀；試用期間沒有東西讀它）。
-- 控制要點用 key 認：複製成下一版時 key 沿用，所以廠區指定的單位跟著同一個控制要點走到下一版。
-- 不分年度，也不看那個廠區現在有沒有選用這份範本：改選別份時留著，日後選回來照舊；下一版刪掉的控制要點留下的列沒有作用。
-- 「和預設相同就不記」在寫入當下判斷：廠區明講過的單位會留著，之後預設單位改到和它一樣時畫面當成同預設，
-- 預設再改走時它仍是那個廠區自己的單位。
-- 其他四個組成要素（控制環境、風險評估、資訊與溝通、監督）整份範本一個單位，沒有分題：廠區不一樣時記在
-- tpl_plant_element_unit（廠區 × 自評範本），規則相同（Q160 (7)，使用者 2026-12-02：現在就做，不等有廠區提出）。

create table public.tpl_plant_unit (
  plant_id           uuid not null references public.plant (id) on delete cascade,
  template_id        uuid not null references public.tpl_template (id) on delete cascade,
  point_key          uuid not null,
  position           integer not null check (position > 0),
  assessing_unit_id  uuid not null references public.assessing_unit (id),
  updated_at         timestamptz not null default now(),
  updated_by         text,
  updated_by_name    text,
  primary key (plant_id, template_id, point_key, assessing_unit_id),
  unique (plant_id, template_id, point_key, position)
);
create index tpl_plant_unit_template_idx on public.tpl_plant_unit (template_id);
comment on table public.tpl_plant_unit is
  '廠區自評單位（Q160 (3)）：某廠區對某份自評範本的某個控制要點另外指定的自評單位，一個單位一列。'
  '沒有列＝照範本版本的預設單位（tpl_control_point_unit）。改它不產生新版本、不用核定。';
comment on column public.tpl_plant_unit.point_key is
  '控制要點的 key（tpl_control_point.key）：同一題在各版之間相同，所以不指向某一版的那一列。';

alter table public.tpl_plant_unit enable row level security;
create policy tpl_plant_unit_select on public.tpl_plant_unit for select to authenticated using ((select public.can_read_settings()));
revoke all on public.tpl_plant_unit from anon;
revoke insert, update, delete, truncate on public.tpl_plant_unit from authenticated;
grant select on public.tpl_plant_unit to authenticated;

create function public.tpl_launch_version_id(p_template_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select v.id from public.tpl_version v
  where v.template_id = p_template_id
  order by (v.status = 'effective') desc, v.no desc
  limit 1
$$;
comment on function public.tpl_launch_version_id(uuid) is
  '這份範本發起會用的那一版：生效的；還沒有生效版本就看最新的一版。預設單位以它為準（Q160 (3)）。';
revoke execute on function public.tpl_launch_version_id(uuid) from public, anon, authenticated;

create function public.tpl_set_plant_units(p_plant_id uuid, p_template_id uuid, p_point_key uuid, p_unit_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted uuid[];
  defaults uuid[];
begin
  if not public.tpl_can_select(p_plant_id) then
    raise exception '只有稽核主管、系統維護員，或負責這個廠區的稽核人員能改它的自評單位' using errcode = '42501', hint = 'not_unit_editor';
  end if;
  if not coalesce(public.tpl_units_per_point(p_template_id), false) then
    raise exception '這份範本整份一個自評單位，不分控制要點指定' using errcode = '23514', hint = 'not_per_point';
  end if;
  if not exists (select 1
                 from public.tpl_control_point cp
                 join public.tpl_section s on s.id = cp.section_id
                 join public.tpl_version v on v.id = s.version_id
                 where v.template_id = p_template_id and cp.key = p_point_key) then
    raise exception '這份範本沒有這個控制要點' using errcode = '22023';
  end if;
  -- 同一格的兩次寫入排隊，後寫的整組取代先寫的。
  perform pg_advisory_xact_lock(hashtextextended(p_plant_id::text || p_template_id::text || p_point_key::text, 0));
  delete from public.tpl_plant_unit
   where plant_id = p_plant_id and template_id = p_template_id and point_key = p_point_key;
  -- 照畫面的順序，重複的只留第一個；空的就是回到預設單位。
  select coalesce(array_agg(g.unit_id order by g.ord), '{}'::uuid[]) into wanted
  from (select x.unit_id, min(x.ord) ord
        from unnest(coalesce(p_unit_ids, '{}'::uuid[])) with ordinality x (unit_id, ord)
        where x.unit_id is not null
        group by x.unit_id) g;
  -- 和預設單位相同就不記（不同才記）：預設看發起會用的那一版，生效的，沒有就最新的。
  select coalesce(array_agg(u.assessing_unit_id) filter (where u.assessing_unit_id is not null), '{}'::uuid[]) into defaults
  from public.tpl_control_point cp
  join public.tpl_section s on s.id = cp.section_id
  left join public.tpl_control_point_unit u on u.control_point_id = cp.id
  where cp.key = p_point_key
    and s.version_id = public.tpl_launch_version_id(p_template_id);
  if wanted <@ defaults and defaults <@ wanted then
    return;
  end if;
  insert into public.tpl_plant_unit (plant_id, template_id, point_key, position, assessing_unit_id, updated_by, updated_by_name)
  select p_plant_id, p_template_id, p_point_key, x.ord, x.unit_id, public.current_emp_id(), public.tpl_my_name()
  from unnest(wanted) with ordinality x (unit_id, ord);
end;
$$;
comment on function public.tpl_set_plant_units(uuid, uuid, uuid, uuid[]) is
  '替某廠區指定某份控制作業範本某個控制要點的自評單位（Q160 (3)），整組取代；p_unit_ids 空的、或和預設單位相同＝回到範本的預設單位（不記）。'
  '能改的人同範本選用（tpl_can_select）。不動範本版本，不用核定。';
revoke execute on function public.tpl_set_plant_units(uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.tpl_set_plant_units(uuid, uuid, uuid, uuid[]) to authenticated;

-- 要素類：整份範本的自評單位，各廠區也能另外指定 -----------------------------------------------------------

create table public.tpl_plant_element_unit (
  plant_id           uuid not null references public.plant (id) on delete cascade,
  template_id        uuid not null references public.tpl_template (id) on delete cascade,
  assessing_unit_id  uuid not null references public.assessing_unit (id),
  updated_at         timestamptz not null default now(),
  updated_by         text,
  updated_by_name    text,
  primary key (plant_id, template_id)
);
create index tpl_plant_element_unit_template_idx on public.tpl_plant_element_unit (template_id);
comment on table public.tpl_plant_element_unit is
  '廠區自評單位，要素類（Q160 (7)）：某廠區對某份要素類自評範本整份另外指定的自評單位（一個）。'
  '沒有列＝照範本版本的 element_unit_id。改它不產生新版本、不用核定。';

alter table public.tpl_plant_element_unit enable row level security;
create policy tpl_plant_element_unit_select on public.tpl_plant_element_unit for select to authenticated using ((select public.can_read_settings()));
revoke all on public.tpl_plant_element_unit from anon;
revoke insert, update, delete, truncate on public.tpl_plant_element_unit from authenticated;
grant select on public.tpl_plant_element_unit to authenticated;

create function public.tpl_set_plant_element_unit(p_plant_id uuid, p_template_id uuid, p_unit_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  default_unit uuid;
begin
  if not public.tpl_can_select(p_plant_id) then
    raise exception '只有稽核主管、系統維護員，或負責這個廠區的稽核人員能改它的自評單位' using errcode = '42501', hint = 'not_unit_editor';
  end if;
  -- 沒有這份範本時 tpl_units_per_point 是 null，一樣擋下。
  if coalesce(public.tpl_units_per_point(p_template_id), true) then
    raise exception '控制作業的範本要逐個控制要點指定自評單位' using errcode = '23514', hint = 'not_element';
  end if;
  -- 和預設單位相同就不記（不同才記）：預設看發起會用的那一版，生效的，沒有就最新的。
  select v.element_unit_id into default_unit
  from public.tpl_version v where v.id = public.tpl_launch_version_id(p_template_id);
  if p_unit_id is null or p_unit_id is not distinct from default_unit then
    delete from public.tpl_plant_element_unit where plant_id = p_plant_id and template_id = p_template_id;
    return;
  end if;
  insert into public.tpl_plant_element_unit (plant_id, template_id, assessing_unit_id, updated_by, updated_by_name)
  values (p_plant_id, p_template_id, p_unit_id, public.current_emp_id(), public.tpl_my_name())
  on conflict (plant_id, template_id) do update
    set assessing_unit_id = excluded.assessing_unit_id, updated_at = now(),
        updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name;
end;
$$;
comment on function public.tpl_set_plant_element_unit(uuid, uuid, uuid) is
  '替某廠區指定某份要素類範本整份的自評單位（Q160 (7)）；p_unit_id 是 null、或和預設單位相同＝回到範本的預設單位（不記）。'
  '能改的人同範本選用（tpl_can_select）。不動範本版本，不用核定。';
revoke execute on function public.tpl_set_plant_element_unit(uuid, uuid, uuid) from public, anon;
grant execute on function public.tpl_set_plant_element_unit(uuid, uuid, uuid) to authenticated;

-- 範本版本庫：每一版發起過的年度 -----------------------------------------------------------------------------

create function public.tpl_launch_years()
returns table (template_id uuid, version_no integer, year integer, forms integer)
language sql
stable
set search_path = public
as $$
  select l.template_id, l.version_no, l.year, count(*)::integer
  from public.tpl_launch l
  group by l.template_id, l.version_no, l.year
$$;
comment on function public.tpl_launch_years() is
  '每份範本每一版在哪些年度發起過、各幾張（Q160 (8) ①，範本版本庫的「發起過的年度」）。在資料庫彙總：'
  'tpl_launch 一年一列是廠區 × 評估類別，逐列讀很快超過資料 API 的列數上限。照呼叫者的讀取權限（tpl_launch 的 RLS）。';
revoke execute on function public.tpl_launch_years() from public, anon;
grant execute on function public.tpl_launch_years() to authenticated;
