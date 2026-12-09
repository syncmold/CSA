-- 要素類範本可以由廠區改成「逐題指定」自評單位（Q170，修訂 Q160 (7) 的「整份一個單位」）。
--
-- 起因（使用者 2026-12-09）：SY 的控制環境、風險評估要拆成每一題分開自評單位，不要全部同一個單位。
--   * 開關記在 tpl_plant_per_point（廠區 × 自評範本），有列＝那個廠區這份要素類範本逐題指定；沒有列＝整份同一個單位（原樣）。
--   * 逐題的單位沿用 tpl_plant_unit（廠區 × 自評範本 × 控制要點），和控制作業同一張表、同一個寫入函式；
--     只記和「整份的單位」（廠區另外指定的，沒有就是版本的 element_unit_id）不同的控制要點，沒記的照整份的單位。
--     要素類仍然不能掛「無自評單位」（Q166：要素類的版型與 PDF 沒有那一列的呈現）。
--   * 切回整份同一個單位：開關與逐題的列一起刪掉。
--   * 發起、發起檢查、分流的單位都讀 tpl_form_units，所以只改它的讀法，其餘不動。
-- 規則同廠區自評單位（Q160 (4)）：能改的人同範本選用（tpl_can_select）、立刻生效、不用核定、不產生新版本、不分年度。

create table public.tpl_plant_per_point (
  plant_id         uuid not null references public.plant (id) on delete cascade,
  template_id      uuid not null references public.tpl_template (id) on delete cascade,
  updated_at       timestamptz not null default now(),
  updated_by       text,
  updated_by_name  text,
  primary key (plant_id, template_id)
);
create index tpl_plant_per_point_template_idx on public.tpl_plant_per_point (template_id);
comment on table public.tpl_plant_per_point is
  '要素類範本逐題指定（Q170）：有列＝這個廠區對這份要素類自評範本逐個控制要點指定自評單位（記在 tpl_plant_unit），'
  '沒有列＝整份同一個單位。控制作業的範本本來就逐題，不記在這裡。';

alter table public.tpl_plant_per_point enable row level security;
create policy tpl_plant_per_point_select on public.tpl_plant_per_point for select to authenticated using ((select public.can_read_settings()));
revoke all on public.tpl_plant_per_point from anon;
revoke insert, update, delete, truncate on public.tpl_plant_per_point from authenticated;
grant select on public.tpl_plant_per_point to authenticated;

create function public.tpl_set_plant_per_point(p_plant_id uuid, p_template_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.tpl_can_select(p_plant_id) then
    raise exception '只有稽核主管、系統維護員，或負責這個廠區的稽核人員能改它的自評單位' using errcode = '42501', hint = 'not_unit_editor';
  end if;
  -- 沒有這份範本時 tpl_units_per_point 是 null，一樣擋下。
  if coalesce(public.tpl_units_per_point(p_template_id), true) then
    raise exception '控制作業的範本本來就逐個控制要點指定自評單位' using errcode = '23514', hint = 'not_element';
  end if;
  -- 和這個廠區這份範本的逐題寫入排隊：tpl_set_plant_units 對要素類拿同一把鎖的共用版。
  perform pg_advisory_xact_lock(hashtextextended(p_plant_id::text || p_template_id::text, 0));
  if coalesce(p_on, false) then
    if exists (select 1 from public.tpl_plant_per_point where plant_id = p_plant_id and template_id = p_template_id) then
      return;
    end if;
    -- 從整份的單位開始：之前留下的逐題列（不該有）不帶進來。
    delete from public.tpl_plant_unit where plant_id = p_plant_id and template_id = p_template_id;
    insert into public.tpl_plant_per_point (plant_id, template_id, updated_by, updated_by_name)
    values (p_plant_id, p_template_id, public.current_emp_id(), public.tpl_my_name());
  else
    delete from public.tpl_plant_unit where plant_id = p_plant_id and template_id = p_template_id;
    delete from public.tpl_plant_per_point where plant_id = p_plant_id and template_id = p_template_id;
  end if;
end;
$$;
comment on function public.tpl_set_plant_per_point(uuid, uuid, boolean) is
  '某廠區的某份要素類範本改成逐題指定自評單位（true），或改回整份同一個單位（false，逐題的設定一併清掉）（Q170）。'
  '能改的人同範本選用（tpl_can_select）。不動範本版本，不用核定。';
revoke execute on function public.tpl_set_plant_per_point(uuid, uuid, boolean) from public, anon;
grant execute on function public.tpl_set_plant_per_point(uuid, uuid, boolean) to authenticated;

-- 逐個控制要點指定：控制作業照舊；要素類在那個廠區開了逐題指定時也可以，預設是整份的單位。其餘同 20261226000000。
create or replace function public.tpl_set_plant_units(p_plant_id uuid, p_template_id uuid, p_point_key uuid, p_unit_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted uuid[];
  defaults uuid[];
  per_point boolean;
begin
  if not public.tpl_can_select(p_plant_id) then
    raise exception '只有稽核主管、系統維護員，或負責這個廠區的稽核人員能改它的自評單位' using errcode = '42501', hint = 'not_unit_editor';
  end if;
  per_point := coalesce(public.tpl_units_per_point(p_template_id), false);
  if not per_point then
    -- 要素類：等切換（tpl_set_plant_per_point）做完再看開關，免得切回整份之後又寫進逐題的列。
    perform pg_advisory_xact_lock_shared(hashtextextended(p_plant_id::text || p_template_id::text, 0));
    if not exists (select 1 from public.tpl_plant_per_point where plant_id = p_plant_id and template_id = p_template_id) then
      raise exception '這份範本整份一個自評單位，不分控制要點指定' using errcode = '23514', hint = 'not_per_point';
    end if;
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
  -- 要素類不能掛無自評單位（Q166），逐題指定時也一樣。
  if not per_point and public.no_assessing_unit_id() = any (wanted) then
    raise exception '要素類範本不能選「無自評單位」' using errcode = '23514', hint = 'no_unit_element';
  end if;
  -- 和預設單位相同就不記（不同才記）：預設看發起會用的那一版，生效的，沒有就最新的。
  if per_point then
    select coalesce(array_agg(u.assessing_unit_id) filter (where u.assessing_unit_id is not null), '{}'::uuid[]) into defaults
    from public.tpl_control_point cp
    join public.tpl_section s on s.id = cp.section_id
    left join public.tpl_control_point_unit u on u.control_point_id = cp.id
    where cp.key = p_point_key
      and s.version_id = public.tpl_launch_version_id(p_template_id);
  else
    -- 要素類：預設是整份的單位，廠區另外指定的優先（Q170）。
    select coalesce(array_agg(x.unit_id) filter (where x.unit_id is not null), '{}'::uuid[]) into defaults
    from (select coalesce(
            (select eu.assessing_unit_id from public.tpl_plant_element_unit eu where eu.plant_id = p_plant_id and eu.template_id = p_template_id),
            (select v.element_unit_id from public.tpl_version v where v.id = public.tpl_launch_version_id(p_template_id))) as unit_id) x;
  end if;
  if wanted <@ defaults and defaults <@ wanted then
    return;
  end if;
  insert into public.tpl_plant_unit (plant_id, template_id, point_key, position, assessing_unit_id, updated_by, updated_by_name)
  select p_plant_id, p_template_id, p_point_key, x.ord, x.unit_id, public.current_emp_id(), public.tpl_my_name()
  from unnest(wanted) with ordinality x (unit_id, ord);
end;
$$;
comment on function public.tpl_set_plant_units(uuid, uuid, uuid, uuid[]) is
  '替某廠區指定某份範本某個控制要點的自評單位（Q160 (3)），整組取代；p_unit_ids 空的、或和預設單位相同＝回到預設單位（不記）。'
  '控制作業的範本都可以；要素類的範本要那個廠區先改成逐題指定（tpl_set_plant_per_point，Q170），預設是整份的單位，不能選無自評單位。'
  '能改的人同範本選用（tpl_can_select）。不動範本版本，不用核定。';

create function public.tpl_set_plant_units_many(p_plant_id uuid, p_template_id uuid, p_point_keys uuid[], p_unit_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k uuid;
begin
  -- 固定的順序，兩次批次寫入不會互相卡住；每一題的檢查與寫入同 tpl_set_plant_units，有一題不行就整批不寫。
  for k in select distinct x from unnest(coalesce(p_point_keys, '{}'::uuid[])) x where x is not null order by x loop
    perform public.tpl_set_plant_units(p_plant_id, p_template_id, k, p_unit_ids);
  end loop;
end;
$$;
comment on function public.tpl_set_plant_units_many(uuid, uuid, uuid[], uuid[]) is
  '一次替某廠區的多個控制要點指定同一組自評單位（Q170 的勾選後套用）：逐題呼叫 tpl_set_plant_units，全部成功才寫入。';
revoke execute on function public.tpl_set_plant_units_many(uuid, uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.tpl_set_plant_units_many(uuid, uuid, uuid[], uuid[]) to authenticated;

-- 某廠區用某份範本時每個控制要點的單位：要素類在那個廠區逐題指定時，有另外指定的控制要點用它的，其餘照整份的單位。
-- 其餘同 20261230000000。
create or replace function public.tpl_form_units(p_template_id uuid, p_plant_id uuid, p_version_id uuid default null)
returns table (control_point_id uuid, section_position integer, point_position integer, unit_position integer, assessing_unit_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with v as (
    select ver.id, ver.element_unit_id,
           public.tpl_units_per_point(ver.template_id) as per_point,
           exists (select 1 from public.tpl_plant_per_point pp
                   where pp.plant_id = p_plant_id and pp.template_id = p_template_id) as plant_per_point
    from public.tpl_version ver
    where ver.template_id = p_template_id
      and ver.id = coalesce(p_version_id, public.tpl_launch_version_id(p_template_id))
  ),
  points as (
    select cp.id, cp.key, s.position as section_position, cp.position as point_position, v.per_point, v.element_unit_id,
           -- 這個控制要點看廠區逐題指定的列嗎：控制作業都看；要素類要那個廠區開了逐題指定（Q170）。
           (v.per_point or v.plant_per_point)
             and exists (select 1 from public.tpl_plant_unit pu
                         where pu.plant_id = p_plant_id and pu.template_id = p_template_id and pu.point_key = cp.key) as has_own
    from v
    join public.tpl_section s on s.version_id = v.id
    join public.tpl_control_point cp on cp.section_id = s.id
  )
  -- 廠區替這個控制要點另外指定的那一組……
  select p.id, p.section_position, p.point_position, pu.position, pu.assessing_unit_id
  from points p
  join public.tpl_plant_unit pu on pu.plant_id = p_plant_id and pu.template_id = p_template_id and pu.point_key = p.key
  where p.has_own
  union all
  -- ……控制作業沒有另外指定就是版本上的預設單位。
  select p.id, p.section_position, p.point_position, u.position, u.assessing_unit_id
  from points p
  join public.tpl_control_point_unit u on u.control_point_id = p.id
  where p.per_point and not p.has_own
  union all
  -- 要素類沒有另外指定：整份的單位，廠區另外指定的優先。
  select p.id, p.section_position, p.point_position, 1, coalesce(eu.assessing_unit_id, p.element_unit_id)
  from points p
  left join public.tpl_plant_element_unit eu on eu.plant_id = p_plant_id and eu.template_id = p_template_id
  where not p.per_point and not p.has_own and coalesce(eu.assessing_unit_id, p.element_unit_id) is not null
$$;
comment on function public.tpl_form_units(uuid, uuid, uuid) is
  '某廠區用某份自評範本時，每個控制要點由哪些自評單位作答（Q160 (3)(7)、Q170）：廠區另外指定的優先，沒有就用版本的預設單位；'
  '要素類整份一個單位，那個廠區改成逐題指定（tpl_plant_per_point）時，有另外指定的控制要點用它的。'
  'p_version_id 不給就是發起會用的那一版（生效的，沒有就最新的）。發起與發起檢查都讀這裡。';
