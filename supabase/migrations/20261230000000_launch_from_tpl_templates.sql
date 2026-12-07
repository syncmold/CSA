-- 自評範本管理取代題庫管理（Q165；資料模型見 ADR-0008）：簽核流程改掛「廠區 × 自評範本」，自評表發起改讀自評範本。
--
-- 之前（Q158 (9)）自評範本管理的 tpl_* 和現行功能完全分開：流程（approval_route）與自評表（assessment）只認題庫的
-- questionnaire_template，tpl_* 的發起只有預覽。這支 migration 把兩邊接起來：
--
--   * approval_route、assessment 多一個 tpl_template_id：一列只認一邊（題庫的 template_id 或自評範本的 tpl_template_id）。
--     題庫那一邊的資料表、函式（launch_candidates、launch_annual_cycle…）一個都不刪：已發出的自評表凍結的內容與它們的
--     template_id 照舊（使用者 2026-12-04：留給稽核者看）。題庫停用是資料的事——切換時把題庫全部改成停用，題庫那一邊的
--     發起名單、待指派、追蹤總覽的適用範本就自然是空的（scripts/tpl/carry-routes.mjs）。
--   * 自評範本這一邊的發起是新的一組函式：tpl_launch_candidates(年度)、tpl_launch_signers、tpl_launch_cycle。發出的是
--     「那個年度、那個廠區選用的自評範本」當下生效的版本；自評單位照廠區自己指定的（tpl_plant_unit、
--     tpl_plant_element_unit），沒有就用版本上的預設單位（Q160 (3)(7)）；內容凍結進 assessment_* 同一組快照表，所以填答、
--     簽核、PDF、歷年自評表、進度追蹤不用分新舊。發出時寫 tpl_launch，那一格的範本選用從此鎖住（Q158 (4)）。
--   * 發起檢查（launch_check）與分流的單位（branch_units）看的是「這條流程的表用到哪些自評單位」：題庫的流程照舊看題庫，
--     自評範本的流程看那個廠區實際會用的單位（route_unit_order）。所以廠區改了自評單位，流程的分流要跟著調整，
--     發起檢查會指出缺哪個單位。
--
-- 沒有接的：內控依據（control_reference、section_control_document）。Q127 已經從畫面與 PDF 拿掉，自評範本也沒有這份資料，
-- 所以自評範本發出的自評表沒有 assessment_control_reference／assessment_section_document 的列。

-- 1. 流程與自評表：多認一邊 ------------------------------------------------------------------------------------------

alter table public.approval_route
  add column tpl_template_id uuid references public.tpl_template (id) on delete cascade,
  alter column template_id drop not null,
  add constraint approval_route_one_source check (num_nonnulls(template_id, tpl_template_id) = 1),
  add constraint approval_route_tpl_plant_key unique (tpl_template_id, plant_id);
comment on column public.approval_route.tpl_template_id is
  '這條流程是哪一份自評範本的（Q165）：一個廠區一份自評範本一條流程。和 template_id（題庫，已停用）只會有一個。'
  '範本整份刪掉（只有從沒生效過的才刪得掉）時流程跟著刪。';
grant select (tpl_template_id), insert (tpl_template_id) on public.approval_route to authenticated;

alter table public.assessment
  add column tpl_template_id uuid,
  add column tpl_version_no integer,
  alter column template_id drop not null,
  add constraint assessment_one_source check (num_nonnulls(template_id, tpl_template_id) = 1),
  add constraint assessment_tpl_version_present check ((tpl_template_id is null) = (tpl_version_no is null)),
  add constraint assessment_tpl_version_fkey
    foreign key (tpl_template_id, tpl_version_no) references public.tpl_version (template_id, no),
  add constraint assessment_cycle_tpl_plant_key unique (cycle_id, tpl_template_id, plant_id);
comment on column public.assessment.tpl_template_id is
  '由哪一份自評範本發出（Q165）；題庫發出的舊自評表是 null（它們認 template_id）。內容一律看快照，這一欄只記出處。';
comment on column public.assessment.tpl_version_no is '發出時用的是那份自評範本的第幾版（當時生效的版本）。';

-- 流程的適用廠區檢查只管題庫的流程；自評範本的流程不看選用（選用分年度，流程不分年度，換選別份時流程留著）。
create or replace function public.check_route_plant_applicable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.template_id is null then
    return new;
  end if;
  if not exists (
    select 1
    from public.questionnaire_template t
    join public.plant p on p.id = new.plant_id
    where t.id = new.template_id
      and (t.all_plants or exists (
        select 1 from public.template_plant tp where tp.template_id = t.id and tp.factory_code = p.factory_code))
  ) then
    raise exception '問卷範本不適用這個廠區，不能建立簽核流程' using errcode = '23514', hint = 'plant_not_applicable';
  end if;
  return new;
end
$$;

-- 2. 這個廠區的這張表用到哪些自評單位 ----------------------------------------------------------------------------------

create function public.tpl_next_launch_year()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select max(year) + 1 from public.annual_cycle),
                  extract(year from now() at time zone 'Asia/Taipei')::integer)
$$;
comment on function public.tpl_next_launch_year() is
  '下次發起的年度：最新一個發起過的年度的下一年；從沒發起過就是今年（台北時間）。同前端的 nextLaunchYear。';
revoke execute on function public.tpl_next_launch_year() from public, anon;
grant execute on function public.tpl_next_launch_year() to authenticated;

create function public.tpl_form_units(p_template_id uuid, p_plant_id uuid, p_version_id uuid default null)
returns table (control_point_id uuid, section_position integer, point_position integer, unit_position integer, assessing_unit_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with v as (
    select ver.id, ver.element_unit_id, public.tpl_units_per_point(ver.template_id) as per_point
    from public.tpl_version ver
    where ver.template_id = p_template_id
      and ver.id = coalesce(p_version_id, public.tpl_launch_version_id(p_template_id))
  ),
  points as (
    select cp.id, cp.key, s.position as section_position, cp.position as point_position, v.per_point, v.element_unit_id
    from v
    join public.tpl_section s on s.version_id = v.id
    join public.tpl_control_point cp on cp.section_id = s.id
  )
  -- 控制作業：廠區替這個控制要點另外指定的那一組……
  select p.id, p.section_position, p.point_position, pu.position, pu.assessing_unit_id
  from points p
  join public.tpl_plant_unit pu on pu.plant_id = p_plant_id and pu.template_id = p_template_id and pu.point_key = p.key
  where p.per_point
  union all
  -- ……沒有另外指定就是版本上的預設單位。
  select p.id, p.section_position, p.point_position, u.position, u.assessing_unit_id
  from points p
  join public.tpl_control_point_unit u on u.control_point_id = p.id
  where p.per_point
    and not exists (select 1 from public.tpl_plant_unit pu
                    where pu.plant_id = p_plant_id and pu.template_id = p_template_id and pu.point_key = p.key)
  union all
  -- 要素類：整份一個單位，廠區另外指定的優先。
  select p.id, p.section_position, p.point_position, 1, coalesce(eu.assessing_unit_id, p.element_unit_id)
  from points p
  left join public.tpl_plant_element_unit eu on eu.plant_id = p_plant_id and eu.template_id = p_template_id
  where not p.per_point and coalesce(eu.assessing_unit_id, p.element_unit_id) is not null
$$;
comment on function public.tpl_form_units(uuid, uuid, uuid) is
  '某廠區用某份自評範本時，每個控制要點由哪些自評單位作答（Q160 (3)(7)）：廠區另外指定的優先，沒有就用版本的預設單位；'
  '要素類整份一個單位。p_version_id 不給就是發起會用的那一版（生效的，沒有就最新的）。發起與發起檢查都讀這裡。';
revoke execute on function public.tpl_form_units(uuid, uuid, uuid) from public, anon, authenticated;

create function public.route_unit_order(r public.approval_route)
returns table (assessing_unit_id uuid, first_seen integer[])
language sql
stable
security definer
set search_path = public
as $$
  -- 以擁有者身分算，所以照資料表上這條流程的範本與廠區讀，不信呼叫端傳進來的列（同 20261229000000 的 branch_units）。
  with route as (
    select ar.template_id, ar.tpl_template_id, ar.plant_id
    from public.approval_route ar
    where ar.id = r.id
      and ((select public.can_read_settings()) or ar.id = any ((select public.my_coordinated_route_ids())::uuid[]))
  )
  select x.assessing_unit_id, min(x.first_seen)
  from (
    select o.assessing_unit_id, o.first_seen
    from route, public.template_unit_order(route.template_id) o
    where route.template_id is not null
    union all
    select u.assessing_unit_id, array[u.section_position, u.point_position, u.unit_position]
    from route, public.tpl_form_units(route.tpl_template_id, route.plant_id) u
    where route.tpl_template_id is not null
  ) x
  group by x.assessing_unit_id
$$;
comment on function public.route_unit_order(public.approval_route) is
  '這條流程的表用到的自評單位，以及各自第一次出現的位置（章節、控制要點、單位）：題庫的流程看題庫（template_unit_order），'
  '自評範本的流程看那個廠區實際會用的單位（tpl_form_units）。分流的順序與發起檢查都照它。看得到這條流程的人才有列。';
revoke execute on function public.route_unit_order(public.approval_route) from public, anon;
grant execute on function public.route_unit_order(public.approval_route) to authenticated;

-- 分流卡片（20261229000000：以擁有者身分算，只回給看得到設定的人與這一廠的廠區管理員）：用到的單位改讀 route_unit_order，
-- 它自己把關誰讀得到，讀不到的人 used 是空的，所以下面的關卡也要同一道關。
create or replace function public.branch_units(r public.approval_route)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with used as (
    select assessing_unit_id as unit_id, first_seen from public.route_unit_order(r)
  ),
  extra as (
    select branch_unit_id as unit_id, min(position) as pos
    from public.route_step
    where route_id = r.id and branch_unit_id is not null
      and branch_unit_id not in (select unit_id from used)
      and ((select public.can_read_settings()) or r.id = any ((select public.my_coordinated_route_ids())::uuid[]))
    group by branch_unit_id
  ),
  listed as (
    select unit_id, true as in_template, 0 as grp, first_seen, null::integer as pos from used
    union all
    select unit_id, false, 1, null, pos from extra
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('id', u.id, 'name', u.name, 'in_template', l.in_template)
    order by l.grp, l.first_seen, l.pos nulls last, u.name), '[]'::jsonb)
  from listed l
  join public.assessing_unit u on u.id = l.unit_id
$$;

-- 發起檢查：用到的單位和 route_unit_order 同一套算法（題庫的流程看題庫，自評範本的流程看這個廠區實際會用的單位）；「待指定單位」在自評範本這一邊看廠區實際會用的單位。其餘同 20261215000000。
create or replace function public.launch_check(r public.approval_route)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with steps as (
    select rs.id, rs.position, rs.name, rs.editable_unit_id, rs.branch_unit_id, rs.link, rs.signer_emp_id
    from public.route_step rs
    where rs.route_id = r.id
  ),
  -- 自評範本的流程：這個廠區實際會用的單位只算一次（下面的 used 與待指定單位都讀它；名單一次要檢查幾百條流程）。
  form as materialized (
    select fu.control_point_id, fu.assessing_unit_id, array[fu.section_position, fu.point_position, fu.unit_position] as seen
    from public.tpl_form_units(r.tpl_template_id, r.plant_id) fu
    where r.tpl_template_id is not null
  ),
  -- 同 route_unit_order（讀取權在最後的 where 把關）。
  used as (
    select o.assessing_unit_id as unit_id, o.first_seen
    from public.template_unit_order(r.template_id) o
    where r.template_id is not null
    union all
    select f.assessing_unit_id, min(f.seen)
    from form f
    group by f.assessing_unit_id
  ),
  missing as (
    select u.id, u.name, used.first_seen
    from used
    join public.assessing_unit u on u.id = used.unit_id
    where not exists (select 1 from steps where steps.editable_unit_id = used.unit_id)
  ),
  unused as (
    select u.id, u.name, min(steps.position) as first_step
    from steps
    join public.assessing_unit u on u.id = steps.editable_unit_id
    where not exists (select 1 from used where used.unit_id = steps.editable_unit_id)
    group by u.id, u.name
  ),
  -- 每條分流位置最前面的關卡；已列在 missing 的單位不重複列。
  branch_first as (
    select distinct on (branch_unit_id) branch_unit_id, editable_unit_id, position
    from steps
    where branch_unit_id is not null
    order by branch_unit_id, position
  ),
  misordered as (
    select u.id, u.name, f.position
    from branch_first f
    join public.assessing_unit u on u.id = f.branch_unit_id
    where f.editable_unit_id is null
      and not exists (select 1 from missing where missing.id = f.branch_unit_id)
  ),
  -- 還沒分派（Q147）：分流的在前（依分流第一次出現的位置），匯流後的在後，各自依位置。
  unassigned as (
    select steps.id, steps.name, steps.position, steps.branch_unit_id, bu.name as branch_unit_name,
           min(steps.position) over (partition by steps.branch_unit_id) as branch_first
    from steps
    left join public.assessing_unit bu on bu.id = steps.branch_unit_id
    where steps.link is null and steps.signer_emp_id is null
  ),
  facts as (
    select
      not exists (select 1 from steps) as no_steps,
      exists (select 1 from steps) and not exists (select 1 from steps where branch_unit_id is null) as no_merge_steps,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by first_seen) from missing), '[]'::jsonb) as missing_units,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by first_step) from unused), '[]'::jsonb) as unused_units,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by position) from misordered), '[]'::jsonb) as branch_first_step_not_editable,
      -- 必備的連動關卡只有稽核主管（Q143）；台北稽核人員可有可無。
      coalesce((select jsonb_agg(l.link order by l.ord) from public.route_links() l
                where l.link = 'audit_chief' and not exists (select 1 from steps where steps.link = l.link)), '[]'::jsonb) as missing_links,
      -- 有稽核主管、但匯流後還有關卡排在它後面（#187：每條流程最後一關是稽核主管）。分流的關卡與匯流後各自排順序，
      -- 位置數字在它後面不算。
      exists (select 1 from steps c where c.link = 'audit_chief'
                and exists (select 1 from steps s where s.branch_unit_id is null and s.position > c.position))
        as audit_chief_not_last,
      case when r.tpl_template_id is null then
        (select count(distinct cp.id)::int
         from public.template_section s
         join public.control_point cp on cp.section_id = s.id
         join public.control_point_unit cpu on cpu.control_point_id = cp.id
         join public.assessing_unit u on u.id = cpu.assessing_unit_id
         where s.template_id = r.template_id and u.name = '待指定單位')
      else
        (select count(distinct f.control_point_id)::int
         from form f
         join public.assessing_unit u on u.id = f.assessing_unit_id
         where u.name = '待指定單位')
      end as pending_unit_points,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'branch_unit_id', branch_unit_id, 'branch_unit_name', branch_unit_name)
                                 order by branch_unit_id is null, branch_first, position)
                from unassigned), '[]'::jsonb) as unassigned_steps
  )
  select jsonb_build_object(
    'ready', not no_steps and not no_merge_steps and not audit_chief_not_last
             and jsonb_array_length(missing_units) = 0 and jsonb_array_length(unused_units) = 0
             and jsonb_array_length(branch_first_step_not_editable) = 0
             and jsonb_array_length(missing_links) = 0
             and pending_unit_points = 0
             and jsonb_array_length(unassigned_steps) = 0,
    'no_steps', no_steps,
    'no_merge_steps', no_merge_steps,
    'missing_units', missing_units,
    'unused_units', unused_units,
    'branch_first_step_not_editable', branch_first_step_not_editable,
    'missing_links', missing_links,
    'audit_chief_not_last', audit_chief_not_last,
    'pending_unit_points', pending_unit_points,
    'unassigned_steps', unassigned_steps
  )
  from facts
  where (select public.can_read_settings()) or r.id = any ((select public.my_coordinated_route_ids())::uuid[])
$$;
comment on function public.launch_check(public.approval_route) is
  '簽核流程的發起檢查（原啟用檢查，Q137 (6)）：{ready, no_steps, no_merge_steps, missing_units, unused_units, branch_first_step_not_editable, '
  'missing_links, audit_chief_not_last, pending_unit_points, unassigned_steps}（單位為 [{id,name}]；missing_links 只看稽核主管，台北稽核人員可有可無，Q143；'
  'unassigned_steps 是非連動、還沒指派簽核人的關卡 [{id,name,branch_unit_id,branch_unit_name}]，Q147）。用到的單位與 pending_unit_points'
  '（還掛著「待指定單位」的控制要點數，Q142）：題庫的流程看題庫；自評範本的流程看這個廠區實際會用的自評單位（tpl_form_units，Q165）。'
  '也是 PostgREST 計算欄位。不通過的組合自評表發起不能勾。';
comment on function public.branch_units(public.approval_route) is
  '流程的分流卡片：[{id,name,in_template}]，表上用到的單位（route_unit_order，照第一次出現的位置）在前，流程有、表上沒用到的在後；'
  'PostgREST 計算欄位。以擁有者身分算，只回給看得到設定的人與這一廠的廠區管理員（Q164）。';

-- 刪除流程要打的確認編號：自評範本的流程打自評範本的編號。
create or replace function public.delete_route(p_route_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  perform public.require_route_editor(p_route_id);
  select coalesce(t.code, tt.code) into v_code
  from public.approval_route r
  left join public.questionnaire_template t on t.id = r.template_id
  left join public.tpl_template tt on tt.id = r.tpl_template_id
  where r.id = p_route_id
  for update of r;
  if not found then
    raise exception 'route % not found', p_route_id using errcode = 'P0002';
  end if;
  if btrim(coalesce(p_code, '')) <> v_code then
    raise exception '確認的編號與簽核流程的範本編號（%）不符', v_code using errcode = '22023';
  end if;
  delete from public.approval_route where id = p_route_id;
end
$$;
comment on function public.delete_route(uuid, text) is
  '刪除一條簽核流程連同關卡（自評表不參照流程，已發出的不受影響）；p_code 為確認用的範本編號（畫面要親手輸入「刪除 ＜編號＞」），'
  '自評範本的流程是自評範本的編號（Q165）。稽核主管，或負責這個廠區的稽核人員（Q144）。';

-- 廠區管理員看得到自己負責廠區的流程是哪一份自評範本（編號、名稱、評估類別）；內容仍只有稽核端看得到。
create policy tpl_template_select_coordinator on public.tpl_template for select to authenticated
  using (id in (select ar.tpl_template_id from public.approval_route ar
                where ar.id = any ((select public.my_coordinated_route_ids())::uuid[])));
create policy tpl_category_select_coordinator on public.tpl_category for select to authenticated
  using (exists (select 1 from public.plant_coordinator pc where pc.emp_id = (select public.current_emp_id())));

-- 3. 自評表發起：讀自評範本 --------------------------------------------------------------------------------------------

create function public.tpl_launch_candidates(p_year integer)
returns table (
  category_id uuid, component public.control_component, cycle text, category_position integer,
  template_id uuid, template_code text, template_name text, version_no integer,
  plant_id uuid, factory_code text, plant_name text,
  route_id uuid, step_count integer, problem text, launch_check jsonb, launched_years integer[]
)
language sql
stable
set search_path = public
as $$
  select
    c.id, c.component, c.cycle, c.position,
    t.id, t.code, t.name, coalesce(l.version_no, v.no),
    p.id, p.factory_code, p.name,
    ar.id,
    (select count(*)::integer from public.route_step rs where rs.route_id = ar.id),
    case
      when l.year is not null then null
      when t.id is null then 'unset'
      when v.no is null then 'no_effective'
      when ar.id is null then 'no_route'
      when not (chk.result ->> 'ready')::boolean then 'not_ready'
      when not exists (select 1 from public.plant_coordinator pc where pc.plant_id = p.id) then 'no_coordinator'
    end,
    chk.result,
    coalesce((select array_agg(x.year order by x.year) from public.tpl_launch x
              where x.plant_id = p.id and x.category_id = c.id), '{}')
  from public.plant p
  cross join public.tpl_category c
  left join public.tpl_launch l on l.year = p_year and l.plant_id = p.id and l.category_id = c.id
  left join public.tpl_selection_for(p_year) s on s.plant_id = p.id and s.category_id = c.id
  left join public.tpl_template t on t.id = coalesce(l.template_id, s.template_id)
  left join public.tpl_version v on v.template_id = t.id and v.status = 'effective'
  left join public.approval_route ar on ar.tpl_template_id = t.id and ar.plant_id = p.id
  left join lateral (select public.launch_check(ar) as result where ar.id is not null) chk on true
  -- 稽核端才有列（廠區管理員讀得到評估類別與自己流程的範本名稱，但範本選用不是他們的）。
  -- 本廠沒有這份自評項目的不列（使用者 2026-12-01）；已發起的照發起當時的範本列出。
  where (select public.can_read_settings())
    and (l.year is not null or not coalesce(s.not_applicable, false))
  order by p.factory_code, c.position
$$;
comment on function public.tpl_launch_candidates(integer) is
  '自評表發起的名單（Q165）：某年度每個廠區 × 評估類別一列——選用的自評範本、會發出的版本（生效的；這一年已發起的是當時'
  '發出的範本與版本）、流程與發起檢查、problem（null 可以發起或已發起；unset 尚未選擇範本、no_effective 範本沒有生效版本、'
  'no_route 沒有流程、not_ready 流程沒通過發起檢查、no_coordinator 廠區沒有廠區管理員）、launched_years 這一格發起過的年度。'
  '標成本廠沒有的不列。稽核端（can_read_settings）才有列。';
revoke execute on function public.tpl_launch_candidates(integer) from public, anon;
grant execute on function public.tpl_launch_candidates(integer) to authenticated;

create function public.tpl_launch_signers(p_combos jsonb)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_audit_admin() then
    raise exception 'only a 稽核主管 can launch an annual cycle' using errcode = '42501';
  end if;
  if jsonb_typeof(p_combos) is distinct from 'array' then
    raise exception 'p_combos must be an array of {template_id, plant_id}' using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(distinct who.emp_id order by who.emp_id)
    from public.approval_route ar
    join public.route_step rs on rs.route_id = ar.id
    cross join lateral (select public.launch_step_signer(rs, ar.plant_id) as emp_id) who
    where who.emp_id is not null
      and exists (select 1 from jsonb_array_elements(p_combos) e
                   where e ->> 'template_id' = ar.tpl_template_id::text and e ->> 'plant_id' = ar.plant_id::text)
  ), '{}');
end
$$;
comment on function public.tpl_launch_signers(jsonb) is
  '這些自評範本 × 廠區的流程發出時會放上自評表的人（工號）：前端拿去問 OMS 誰已離職，再交給 tpl_launch_cycle（同 launch_signers，Q147 (4)）。';
revoke execute on function public.tpl_launch_signers(jsonb) from public, anon;
grant execute on function public.tpl_launch_signers(jsonb) to authenticated;

create function public.tpl_launch_cycle(
  p_year integer, p_due_date date, p_combos jsonb default null, p_departed text[] default '{}', p_checked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_selected jsonb;
  v_invalid  jsonb;
  v_launched jsonb;
  v_missing  jsonb;
  v_left     jsonb;
  v_cycle    uuid;
  v_due      date;
  v_top_up   boolean;
  v_new      uuid;
  v_count    integer := 0;
  v_departed text[];
  r          record;
begin
  if not public.is_audit_admin() then
    raise exception 'only a 稽核主管 can launch an annual cycle' using errcode = '42501';
  end if;
  if p_year is null or p_year <= 0 then
    raise exception '年度不正確' using errcode = '22023';
  end if;

  if p_combos is not null then
    if jsonb_typeof(p_combos) <> 'array' then
      return jsonb_build_object('ok', false, 'error', 'invalid_combo', 'invalid', jsonb_build_array(p_combos));
    end if;
    select jsonb_agg(e) into v_invalid
    from jsonb_array_elements(p_combos) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'template_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(e ->> 'plant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    if v_invalid is not null then
      return jsonb_build_object('ok', false, 'error', 'invalid_combo', 'invalid', v_invalid);
    end if;
  end if;

  -- 同一年度的發起排隊（和題庫那一邊的 launch_annual_cycle 同一把鎖：年度作業一年一筆）。
  perform pg_advisory_xact_lock(hashtext('csa.launch_annual_cycle'), p_year);

  -- 生效的版本鎖住：核定下一版（這一版跟著停用）要等發起做完，發出的一定是讀到的那一版。
  perform 1
  from public.tpl_version v
  where v.status = 'effective'
    and (p_combos is null or exists (select 1 from jsonb_array_elements(p_combos) e where (e ->> 'template_id')::uuid = v.template_id))
  order by v.id
  for share;

  -- 流程鎖住（指派與修改流程要等發起做完），發起檢查與照抄的人是同一份。
  perform 1
  from public.approval_route ar
  where ar.tpl_template_id is not null
    and (p_combos is null
         or exists (select 1 from jsonb_array_elements(p_combos) e
                    where (e ->> 'template_id')::uuid = ar.tpl_template_id and (e ->> 'plant_id')::uuid = ar.plant_id))
  order by ar.id
  for share;

  -- 不給組合＝這個年度選了範本、還沒發過的全部；給了就照給的，已發過的留著下面拒絕。
  select coalesce(jsonb_agg(to_jsonb(c) order by c.factory_code, c.category_position), '[]'::jsonb)
  into v_selected
  from public.tpl_launch_candidates(p_year) c
  where c.template_id is not null
    and ((p_combos is null and not p_year = any (c.launched_years))
         or exists (select 1 from jsonb_array_elements(p_combos) e
                    where (e ->> 'template_id')::uuid = c.template_id and (e ->> 'plant_id')::uuid = c.plant_id));

  if p_combos is not null then
    select jsonb_agg(e) into v_invalid
    from jsonb_array_elements(p_combos) e
    where not exists (
      select 1 from jsonb_array_elements(v_selected) c
      where (c ->> 'template_id')::uuid = (e ->> 'template_id')::uuid
        and (c ->> 'plant_id')::uuid = (e ->> 'plant_id')::uuid
    );
    if v_invalid is not null then
      return jsonb_build_object('ok', false, 'error', 'invalid_combo', 'invalid', v_invalid);
    end if;
  end if;

  if jsonb_array_length(v_selected) = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_combos');
  end if;

  select jsonb_agg(c order by ord)
  into v_launched
  from jsonb_array_elements(v_selected) with ordinality as x(c, ord)
  where c -> 'launched_years' @> to_jsonb(p_year);
  if v_launched is not null then
    return jsonb_build_object('ok', false, 'error', 'already_launched', 'launched', v_launched);
  end if;

  -- 範本沒有生效版本、沒流程、沒通過發起檢查（含還沒指派，Q147）、沒有廠區管理員。
  select jsonb_agg(c order by ord)
  into v_missing
  from jsonb_array_elements(v_selected) with ordinality as x(c, ord)
  where c ->> 'problem' is not null;
  if v_missing is not null then
    return jsonb_build_object('ok', false, 'error', 'missing_route', 'missing', v_missing);
  end if;

  -- 流程上的人已離職（Q147 (4)）：整批拒絕，列出是誰，要先換人。
  v_departed := array(select upper(btrim(d)) from unnest(coalesce(p_departed, '{}')) d);
  select jsonb_agg(jsonb_build_object(
           'template_id', c.template_id, 'template_code', c.template_code, 'template_name', c.template_name,
           'plant_id', c.plant_id, 'factory_code', c.factory_code, 'plant_name', c.plant_name,
           'step_id', rs.id, 'step', rs.name, 'branch_unit_name', bu.name, 'link', rs.link,
           'emp_id', who.emp_id, 'name', (select e.name from public.employee_ref e where e.emp_id = who.emp_id)
         ) order by c.factory_code, c.category_position, rs.position)
  into v_left
  from jsonb_to_recordset(v_selected) as c(
    template_id uuid, template_code text, template_name text, plant_id uuid, factory_code text, plant_name text,
    route_id uuid, category_position integer
  )
  join public.route_step rs on rs.route_id = c.route_id
  left join public.assessing_unit bu on bu.id = rs.branch_unit_id
  cross join lateral (select public.launch_step_signer(rs, c.plant_id) as emp_id) who
  where upper(who.emp_id) = any (v_departed);
  if v_left is not null then
    return jsonb_build_object('ok', false, 'error', 'departed_signers', 'departed', v_left);
  end if;

  select id, due_date into v_cycle, v_due from public.annual_cycle where year = p_year;
  v_top_up := v_cycle is not null;
  if not v_top_up then
    insert into public.annual_cycle (year, due_date)
    values (p_year, p_due_date)
    returning id, due_date into v_cycle, v_due;
  end if;

  for r in
    select c.template_id, c.template_code, c.template_name, c.version_no, c.category_id, c.component,
           c.plant_id, c.route_id, ver.id as version_id
    from jsonb_to_recordset(v_selected) as c(
      template_id uuid, template_code text, template_name text, version_no integer, category_id uuid,
      component public.control_component, plant_id uuid, route_id uuid, factory_code text, category_position integer
    )
    join public.tpl_version ver on ver.template_id = c.template_id and ver.no = c.version_no
    order by c.factory_code, c.category_position
  loop
    insert into public.assessment (
      cycle_id, plant_id, tpl_template_id, tpl_version_no, template_code, template_name, template_layout
    )
    values (
      v_cycle, r.plant_id, r.template_id, r.version_no, r.template_code, r.template_name,
      (case when r.component = 'control_activities' then 'control_activity' else 'element' end)::public.template_layout
    )
    returning id into v_new;
    v_count := v_count + 1;

    -- 這一格從此鎖住（Q158 (4)）：tpl_set_selection 看到它就拒絕換範本。
    insert into public.tpl_launch (year, plant_id, category_id, template_id, version_no)
    values (p_year, r.plant_id, r.category_id, r.template_id, r.version_no);

    insert into public.assessment_section (assessment_id, position, name, level, code)
    select v_new, s.position, s.name, s.level, s.code
    from public.tpl_section s
    where s.version_id = r.version_id
    order by s.position;

    insert into public.assessment_control_point (assessment_id, section_id, position, text, code, is_reverse)
    select v_new, snap.id, cp.position, cp.text, cp.code, cp.is_reverse
    from public.tpl_section ts
    join public.assessment_section snap on snap.assessment_id = v_new and snap.position = ts.position
    join public.tpl_control_point cp on cp.section_id = ts.id
    where ts.version_id = r.version_id
    order by ts.position, cp.position;

    -- 自評單位：這個廠區另外指定的優先，沒有就用版本的預設單位（Q160 (3)(7)）；凍結的是單位名稱。
    insert into public.assessment_control_point_unit (assessment_id, control_point_id, position, assessing_unit_name)
    select v_new, snap_cp.id, fu.unit_position, u.name
    from public.tpl_form_units(r.template_id, r.plant_id, r.version_id) fu
    join public.assessment_section snap on snap.assessment_id = v_new and snap.position = fu.section_position
    join public.assessment_control_point snap_cp on snap_cp.section_id = snap.id and snap_cp.position = fu.point_position
    join public.assessing_unit u on u.id = fu.assessing_unit_id;

    -- 照抄流程上的人（Q147 (3)）：發起檢查已確定每一關都有人。
    insert into public.assessment_step (
      assessment_id, position, name, step_group, signer_emp_id, editable_unit_name, branch_unit_name, link
    )
    select v_new, rs.position, rs.name, rs.step_group, public.launch_step_signer(rs, r.plant_id), u.name, bu.name, rs.link
    from public.route_step rs
    left join public.assessing_unit u on u.id = rs.editable_unit_id
    left join public.assessing_unit bu on bu.id = rs.branch_unit_id
    where rs.route_id = r.route_id
    order by rs.position;

    -- 發起檢查之後、凍結之前，廠區的自評單位被改了（改單位不鎖流程）：表上有單位沒有分流可以答，或控制要點沒有單位。
    -- 整批退回，請重新發起，這時發起檢查會指出流程缺哪個單位。
    if exists (select 1 from public.assessment_control_point_unit cu
               where cu.assessment_id = v_new
                 and not exists (select 1 from public.assessment_step st
                                 where st.assessment_id = v_new and st.editable_unit_name = cu.assessing_unit_name))
       or exists (select 1 from public.assessment_control_point cp
                  where cp.assessment_id = v_new
                    and not exists (select 1 from public.assessment_control_point_unit cu where cu.control_point_id = cp.id)) then
      raise exception '發起的同時有人修改了 % 的自評單位，請重新發起', r.template_code using errcode = '40001', hint = 'units_changed';
    end if;

    -- 每條分流同時開始（Q116 (1)）。
    perform public.refresh_assessment_steps(v_new);
  end loop;

  return jsonb_build_object(
    'ok', true, 'cycle_id', v_cycle, 'top_up', v_top_up, 'due_date', v_due, 'assessments', v_count,
    'checked', coalesce(p_checked, false)
  );
end
$$;
comment on function public.tpl_launch_cycle(integer, date, jsonb, text[], boolean) is
  '自評表發起（Q165）：照這個年度的範本選用，把勾選的自評範本 × 廠區發成自評表（p_combos 不給＝選了範本、還沒發過的全部）。'
  '內容是那份範本當下生效的版本、自評單位照廠區指定（tpl_form_units），凍結進自評表；流程上的人照抄到關卡（Q147）；'
  '每張寫一筆 tpl_launch 鎖住那一格的選用。年度已有年度作業時是補發，沿用它的截止日。任何一項不合整批拒絕，'
  '回傳 ok=false 與原因（invalid_combo、no_combos、already_launched、missing_route、departed_signers），不建立任何東西。';
revoke execute on function public.tpl_launch_cycle(integer, date, jsonb, text[], boolean) from public, anon;
grant execute on function public.tpl_launch_cycle(integer, date, jsonb, text[], boolean) to authenticated;

-- 4. 讀取：新舊自評表並列 ----------------------------------------------------------------------------------------------

-- 歷年自評表、進度追蹤認「這張表是哪一份範本」只用來分組與當鍵值：自評範本發出的給自評範本的 id，題庫發出的照舊。
-- 多一欄 tpl_version_no：null 表示是停用前由題庫發出的。
create or replace view public.issued_template
with (security_invoker = true) as
select
  a.id                 as assessment_id,
  c.year,
  coalesce(a.tpl_template_id, a.template_id) as template_id,
  a.plant_id,
  p.factory_code,
  a.template_code      as code,
  a.template_name      as name,
  a.template_layout    as layout,
  coalesce(t.component, cat.component) as component,
  (select count(*)::integer from public.assessment_control_point cp where cp.assessment_id = a.id) as control_point_count,
  a.tpl_version_no
from public.assessment a
join public.annual_cycle c on c.id = a.cycle_id
join public.plant p on p.id = a.plant_id
left join public.questionnaire_template t on t.id = a.template_id
left join public.tpl_template tt on tt.id = a.tpl_template_id
left join public.tpl_category cat on cat.id = tt.category_id;
comment on view public.issued_template is
  '已發起年度的範本（Q128 (4)）：每張自評表一列，編號、名稱、版型取自當年快照，control_point_count＝快照的控制要點數；'
  'template_id 是自評範本的 id（題庫發出的舊自評表是題庫的 id），tpl_version_no 是發出時的版本（舊自評表為 null）。'
  '呼叫者看得到的自評表才有列。';

do $$
declare
  v_def text := pg_get_viewdef('public.tracking_assessment'::regclass);
  v_new text := regexp_replace(v_def, '(\n\s*)a\.template_id,', '\1COALESCE(a.tpl_template_id, a.template_id) AS template_id,');
begin
  if v_new = v_def then
    raise exception 'tracking_assessment 的定義和預期不同（找不到 a.template_id），請改寫這段 migration';
  end if;
  execute 'create or replace view public.tracking_assessment with (security_invoker = true) as ' || v_new;
end
$$;

-- 追蹤總覽的範本：自評範本照下次發起年度的範本選用算適用廠區；題庫只留自評表用到的（題庫啟用中的照舊列，停用後就沒有）。
create or replace function public.tracking_template()
returns table (
  template_id uuid, template_code text, template_name text, template_component public.control_component, applies_to uuid[]
)
language sql
stable
security definer
set search_path = public
as $$
  with me as materialized (
    select public.can_read_all() as all_plants, public.my_tracking_plant_ids() as plant_ids
  ),
  visible as (
    select p.id, p.factory_code from public.plant p cross join me
     where me.all_plants or p.id = any(me.plant_ids)
  ),
  applies as (
    select t.id as template_id, v.id as plant_id
      from public.questionnaire_template t
      join visible v
        on t.all_plants
        or exists (select 1 from public.template_plant tp where tp.template_id = t.id and tp.factory_code = v.factory_code)
     where t.status = 'active'
    union all
    select s.template_id, v.id
      from public.tpl_selection_for(public.tpl_next_launch_year()) s
      join visible v on v.id = s.plant_id
     where s.template_id is not null
  ),
  used as (
    select distinct coalesce(a.tpl_template_id, a.template_id) as template_id
      from public.assessment a join visible v on v.id = a.plant_id
  ),
  listed as (
    select t.id, t.code, t.name, t.component from public.questionnaire_template t
    union all
    select t.id, t.code, t.name, c.component from public.tpl_template t join public.tpl_category c on c.id = t.category_id
  )
  select l.id, l.code, l.name, l.component,
         coalesce((select array_agg(ap.plant_id order by ap.plant_id) from applies ap where ap.template_id = l.id), '{}')
    from listed l
   where l.id in (select template_id from applies union select template_id from used)
$$;
comment on function public.tracking_template() is
  '追蹤總覽的範本（#86、Q165）：呼叫者看得到的廠區上，適用的範本與自評表用到的範本，各帶組成要素與適用的廠區（applies_to）。'
  '自評範本的適用廠區＝下次發起年度選用它的廠區；題庫只算啟用中的（停用後只剩舊自評表用到的，applies_to 是空的）。'
  '稽核主管與系統維護員看全部廠區，檢視廠區與廠區管理員看自己的廠區，其他人拿到空清單。';

-- 待指派（Q147）：廠區管理員負責的廠區，下次發起年度選用的自評範本的流程還有關卡沒指派。題庫的流程（啟用中）照舊列，
-- 停用後就沒有。自評範本的選用只有稽核端讀得到，所以經由這個函式給廠區管理員自己廠區的那幾列。
create function public.my_plant_next_templates()
returns table (plant_id uuid, template_id uuid, template_code text)
language sql
stable
security definer
set search_path = public
as $$
  select s.plant_id, t.id, t.code
  from public.tpl_selection_for(public.tpl_next_launch_year()) s
  join public.tpl_template t on t.id = s.template_id
  where s.plant_id in (select pc.plant_id from public.plant_coordinator pc where pc.emp_id = public.current_emp_id())
$$;
comment on function public.my_plant_next_templates() is
  '目前登入者以廠區管理員負責的廠區，下次發起年度選用的自評範本（待指派用）。';
revoke execute on function public.my_plant_next_templates() from public, anon;
grant execute on function public.my_plant_next_templates() to authenticated;

-- 簽核設定的清單（Q165）：這個廠區下次發起年度選用的自評範本，照評估類別的順序。稽核端每個廠區都讀得到（還沒有流程的也列，
-- 要在簽核設定新增）；廠區管理員只拿到自己廠區已經有流程的（同原本：沒有流程的由稽核室建立）。
create function public.plant_next_templates(p_plant_id uuid)
returns table (id uuid, code text, name text, component public.control_component, cycle text, category_position integer)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.code, t.name, c.component, c.cycle, c.position
  from public.tpl_selection_for(public.tpl_next_launch_year()) s
  join public.tpl_template t on t.id = s.template_id
  join public.tpl_category c on c.id = t.category_id
  where s.plant_id = p_plant_id
    and ((select public.can_read_settings())
         or exists (select 1 from public.approval_route ar
                    where ar.tpl_template_id = t.id and ar.plant_id = p_plant_id
                      and ar.id = any ((select public.my_coordinated_route_ids())::uuid[])))
  order by c.position, t.code
$$;
comment on function public.plant_next_templates(uuid) is
  '某廠區下次發起年度選用的自評範本（簽核設定的清單與指派表，Q165）：稽核端全部；廠區管理員只有自己廠區已經有流程的。';
revoke execute on function public.plant_next_templates(uuid) from public, anon;
grant execute on function public.plant_next_templates(uuid) to authenticated;

create or replace view public.my_assignment_todo
with (security_invoker = true) as
select
  'route'::text                    as kind,
  p.id                             as plant_id,
  p.factory_code,
  p.name                           as plant_name,
  null::integer                    as year,
  null::date                       as due_date,
  count(distinct ar.id)::int       as forms,
  count(*)::int                    as steps,
  jsonb_agg(
    jsonb_build_object('template_code', f.template_code, 'name', rs.name, 'branch_unit_name', bu.name)
    order by f.template_code, rs.position
  )                                as pending
from public.plant_coordinator pc
join public.plant p on p.id = pc.plant_id
join public.approval_route ar on ar.plant_id = p.id
join lateral (
  select t.code as template_code
  from public.questionnaire_template t
  where t.id = ar.template_id and t.status = 'active'
    and (t.all_plants or exists (select 1 from public.template_plant tp where tp.template_id = t.id and tp.factory_code = p.factory_code))
  union all
  select n.template_code
  from public.my_plant_next_templates() n
  where n.plant_id = ar.plant_id and n.template_id = ar.tpl_template_id
) f on true
join public.route_step rs on rs.route_id = ar.id and rs.link is null and rs.signer_emp_id is null
left join public.assessing_unit bu on bu.id = rs.branch_unit_id
where pc.emp_id = (select public.current_emp_id())
group by p.id, p.factory_code, p.name
union all
select
  'assessment'::text,
  p.id,
  p.factory_code,
  p.name,
  c.year,
  c.due_date,
  count(distinct a.id)::int,
  count(*)::int,
  jsonb_agg(
    jsonb_build_object(
      'template_code', a.template_code, 'name', s.name, 'branch_unit_name', s.branch_unit_name,
      'vacated_emp_id', s.vacated_emp_id, 'vacated_name', s.vacated_name
    ) order by a.template_code, s.position
  )
from public.assessment a
join public.plant p on p.id = a.plant_id
join public.annual_cycle c on c.id = a.cycle_id
join public.assessment_step s on s.assessment_id = a.id and s.signer_emp_id is null
where a.status = 'in_progress' and (select public.is_audit_admin())
group by p.id, p.factory_code, p.name, c.year, c.due_date;
comment on view public.my_assignment_todo is
  '目前登入者還要指派的（Q147）：kind = route 是負責廠區還沒指派好的流程（一廠一列，forms 條流程、steps 關）——下次發起年度'
  '選用的自評範本的流程（Q165），以及題庫還啟用中的流程；kind = assessment 給稽核主管：還有關卡待指派的自評表'
  '（一廠一年度一列，forms 張、steps 關）；pending 是那些關卡。';

-- 移除放行名單前列出還排在哪些關卡：流程只列現行的（自評範本的流程，以及題庫還啟用中的流程）。題庫停用後它的流程
-- 不會再發出，留在上面的人不擋移除。
create or replace function public.access_removal_impact(p_emp_id text)
returns table (
  kind text, assessment_id uuid, route_id uuid, year integer, template_code text, template_name text,
  factory_code text, plant_name text, step_position integer, step_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_access_manager();
  return query
    select case when s.state = 'current' then 'current' else 'later' end,
           a.id, null::uuid, c.year, a.template_code, a.template_name, p.factory_code, p.name, s.position, s.name
      from public.assessment_step s
      join public.assessment a on a.id = s.assessment_id
      join public.annual_cycle c on c.id = a.cycle_id
      join public.plant p on p.id = a.plant_id
     where upper(btrim(s.signer_emp_id)) = upper(btrim(p_emp_id))
       and a.status = 'in_progress'
       and s.state <> 'done'
    union all
    select 'route', null::uuid, r.id, null::integer, coalesce(t.code, tt.code), coalesce(t.name, tt.name),
           p.factory_code, p.name, rs.position, rs.name
      from public.route_step rs
      join public.approval_route r on r.id = rs.route_id
      left join public.questionnaire_template t on t.id = r.template_id and t.status = 'active'
      left join public.tpl_template tt on tt.id = r.tpl_template_id
      join public.plant p on p.id = r.plant_id
     where upper(btrim(rs.signer_emp_id)) = upper(btrim(p_emp_id))
       and (t.id is not null or tt.id is not null)
    order by 1, 4, 7, 5, 9;
end
$$;
comment on function public.access_removal_impact(text) is
  '移除確認框的提醒：簽核中自評表上目前／之後輪到這個人的關卡，與現行簽核流程用到他的關卡（Q98 (5)）——自評範本的流程，'
  '以及題庫還啟用中的流程；題庫停用後它的流程不再列（Q165）。只給稽核主管與系統維護員。';

-- 5. 指派：認得自評範本的流程 -------------------------------------------------------------------------------------------

-- 在流程上指派（Q147）：紀錄裡的範本編號，自評範本的流程記自評範本的編號。其餘同 20261219000000。
create or replace function public.assign_route_signer(p_route_step_id uuid, p_emp_id text, p_emp_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.route_step;
  v_plant  uuid;
  -- 照 OMS 給的寫法存（同 assign_step_signer）：發出時照抄，輪到誰一律和登入的工號直接比對。
  v_emp    text := btrim(p_emp_id);
  v_where  jsonb;
begin
  select ar.plant_id into v_plant
  from public.route_step rs join public.approval_route ar on ar.id = rs.route_id
  where rs.id = p_route_step_id;
  if v_plant is null then
    raise exception 'route step % not found', p_route_step_id using errcode = 'P0002';
  end if;
  if not (public.is_audit_admin()
          or exists (select 1 from public.plant_coordinator pc where pc.plant_id = v_plant and pc.emp_id = public.current_emp_id())) then
    raise exception 'only the 廠區管理員 of this plant or a 稽核主管 can assign a 關卡 of its routes' using errcode = '42501';
  end if;
  -- 和發起（for share 鎖流程）、流程編輯器排隊；鎖到之後才讀關卡。
  perform 1 from public.approval_route ar where ar.id = (select route_id from public.route_step where id = p_route_step_id) for update;
  select * into s from public.route_step where id = p_route_step_id;
  if not found then
    raise exception 'route step % not found', p_route_step_id using errcode = 'P0002';
  end if;

  if s.link is not null then
    raise exception '連動的稽核室關卡由權限管理決定，不由分派決定' using errcode = '23514', hint = 'linked_step';
  end if;
  if coalesce(v_emp, '') = '' then
    raise exception '簽核人不能空白' using errcode = '23514', hint = 'signer_required';
  end if;
  if s.signer_emp_id is not distinct from v_emp then
    return;
  end if;

  -- 分派不算修改流程（同 sync_linked_steps）：不改流程的最後修改時間與修改人，紀錄在權限異動紀錄。
  perform set_config(public.route_txn_key('before', s.route_id), '1', true);
  update public.route_step set signer_emp_id = v_emp where id = s.id;

  v_where := jsonb_build_object(
    'plant', (select p.factory_code from public.plant p where p.id = v_plant),
    'template', (select coalesce(t.code, tt.code) from public.approval_route ar
                 left join public.questionnaire_template t on t.id = ar.template_id
                 left join public.tpl_template tt on tt.id = ar.tpl_template_id
                 where ar.id = s.route_id),
    'step', s.name,
    'branch', (select u.name from public.assessing_unit u where u.id = s.branch_unit_id)
  );
  if s.signer_emp_id is null then
    perform public.log_access_change(v_emp, 'route_step_assigned', null, v_where, nullif(btrim(p_emp_name), ''));
  else
    perform public.log_access_change(v_emp, 'route_step_reassigned',
      jsonb_build_object('emp_id', s.signer_emp_id, 'name', (select name from public.employee_ref where emp_id = s.signer_emp_id)),
      v_where, nullif(btrim(p_emp_name), ''));
  end if;
end
$$;

-- 在已發出的自評表上指派、換人：寫回流程時，自評範本發出的表寫回「這個廠區 × 這份自評範本」的流程（原本只認題庫，
-- 自評範本發出的表找不到流程，換的人明年不會沿用）。題庫發出的舊表照舊寫回題庫的流程。其餘同 20261219000000。
create or replace function public.assign_step_signer(p_step_id uuid, p_emp_id text, p_emp_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.assessment_step;
  a        public.assessment;
  -- 照 OMS 名單給的寫法存，輪到誰一律和登入的工號直接比對；放行名單那種統一大寫只有 is_admitted 比對時用。
  v_emp    text := btrim(p_emp_id);
  v_where  jsonb;
  v_route  uuid;
begin
  select assessment_id into s.assessment_id from public.assessment_step where id = p_step_id;
  if s.assessment_id is null then
    raise exception 'step % not found', p_step_id using errcode = 'P0002';
  end if;
  if not public.is_audit_admin() then
    raise exception 'only a 稽核主管 can replace the 簽核人 of an issued 自評表' using errcode = '42501';
  end if;
  -- 和送出、核准、退回同樣依自評表那一列排隊，鎖到之後才讀關卡的狀態。
  select * into a from public.assessment where id = s.assessment_id for update;
  select * into s from public.assessment_step where id = p_step_id;

  if a.status <> 'in_progress' then
    raise exception '這張自評表已結案' using errcode = '23514', hint = 'assessment_closed';
  end if;
  -- 連動的台北稽核人員、稽核主管由權限管理決定（#190）。
  if s.link is not null then
    raise exception '連動的稽核室關卡由權限管理決定，不由分派決定' using errcode = '23514', hint = 'linked_step';
  end if;
  if s.state = 'done' then
    raise exception '已簽的關卡不能換人' using errcode = '23514', hint = 'step_signed';
  end if;
  if coalesce(v_emp, '') = '' then
    raise exception '簽核人不能空白' using errcode = '23514', hint = 'signer_required';
  end if;
  if s.signer_emp_id is distinct from v_emp then
    update public.assessment_step set signer_emp_id = v_emp, vacated_emp_id = null, vacated_name = null where id = s.id;
    perform public.refresh_assessment_steps(a.id);
  end if;

  -- 寫回流程（明年沿用）：同範本 × 廠區的流程上（自評範本發出的表找自評範本的流程，題庫發出的舊表找題庫的流程），同名、同分流、同一組（廠區端或稽核室）的非連動關卡；同名不只一關時
  -- 取位置相同的，否則最前面的。流程後來刪掉或改了那一關就不寫。表上已經是這個人時也寫（流程可能後來換過）。分派不算
  -- 修改流程：不改流程的最後修改時間（同 assign_route_signer）。
  select ar.id into v_route
  from public.approval_route ar
  left join public.questionnaire_template t on t.id = ar.template_id
  where ar.plant_id = a.plant_id
    and (ar.tpl_template_id = a.tpl_template_id or ar.template_id = a.template_id
         or (a.tpl_template_id is null and t.code = a.template_code))
  order by coalesce(ar.tpl_template_id = a.tpl_template_id or ar.template_id = a.template_id, false) desc
  limit 1;
  if v_route is not null then
    perform 1 from public.approval_route where id = v_route for update;
    perform set_config(public.route_txn_key('before', v_route), '1', true);
    update public.route_step rs
    set signer_emp_id = v_emp
    where rs.id = (
      select x.id
      from public.route_step x
      left join public.assessing_unit bu on bu.id = x.branch_unit_id
      where x.route_id = v_route and x.link is null and x.name = s.name and x.step_group = s.step_group
        and bu.name is not distinct from s.branch_unit_name
      order by x.position = s.position desc, x.position
      limit 1
    )
      and rs.signer_emp_id is distinct from v_emp;
  end if;

  -- 表上本來就是這個人：只對齊流程，不記紀錄。
  if s.signer_emp_id is not distinct from v_emp then
    return;
  end if;

  v_where := jsonb_build_object(
    'year', (select c.year from public.annual_cycle c where c.id = a.cycle_id),
    'plant', (select p.factory_code from public.plant p where p.id = a.plant_id),
    'template', a.template_code,
    'step', s.name,
    'branch', s.branch_unit_name
  );
  if s.signer_emp_id is null then
    perform public.log_access_change(v_emp, 'step_assigned', null, v_where, nullif(btrim(p_emp_name), ''));
  else
    perform public.log_access_change(v_emp, 'step_reassigned',
      jsonb_build_object('emp_id', s.signer_emp_id, 'name', (select name from public.employee_ref where emp_id = s.signer_emp_id)),
      v_where, nullif(btrim(p_emp_name), ''));
  end if;
end
$$;
