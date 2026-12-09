-- 保留的自評單位與「無自評單位」（Q166，2026-12-09 使用者提出並看示意頁確認）。用語依 GLOSSARY.md 的「無自評單位」。
--
--   保留單位   「待指定單位」（還沒設定好，Q142、Q160 (5)）與「無自評單位」：程式靠名稱認它們，所以不能改名、不能刪除
--              （所有身分都擋，含 service_role；hint unit_reserved）。這裡補建「無自評單位」，「待指定單位」原本就在。
--   無自評單位 控制要點掛它＝那個廠區本年度沒有這項作業：發起後這題不用填、沒有人負責。
--              * 只能單獨掛（hint no_unit_alone）：範本版本的預設單位（tpl_control_point_unit）與廠區另外指定的單位
--                （tpl_plant_unit）都一樣，交易結束時檢查（存檔是先刪後寫）。
--              * 要素類整份一個單位，不能選它（hint no_unit_element）：整份都不用答就在範本選用取消那份範本。
--              * 不是部門：流程用到的單位（route_unit_order）、發起檢查（launch_check）都不算它，所以不產生分流、
--                不要求關卡；發起照樣凍結它的列（assessment_control_point_unit 的名稱是「無自評單位」），沒有關卡能寫它，
--                首頁已答題數、送出與核准的檢查本來就只看某個單位自己的題，不用改。
--              * 題庫（已停用）那一邊不改。
-- 名稱只寫在這支 migration 與前端 src/domain/reservedUnits.ts（同「待指定單位」的寫法）。

insert into public.assessing_unit (name) values ('無自評單位') on conflict (name) do nothing;

create function public.no_assessing_unit_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.assessing_unit where name = '無自評單位'
$$;
comment on function public.no_assessing_unit_id() is '「無自評單位」的 id（Q166）。';
revoke execute on function public.no_assessing_unit_id() from public, anon, authenticated;

-- 保留單位不能改名、不能刪除 -------------------------------------------------------------------------------------------

create function public.guard_reserved_assessing_unit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.name in ('待指定單位', '無自評單位') and (tg_op = 'DELETE' or new.name is distinct from old.name) then
    raise exception '「%」是系統保留的自評單位，不能改名或刪除', old.name using errcode = '23514', hint = 'unit_reserved';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
revoke execute on function public.guard_reserved_assessing_unit() from public, anon, authenticated;

create trigger assessing_unit_reserved
  before update of name or delete on public.assessing_unit
  for each row execute function public.guard_reserved_assessing_unit();

-- 無自評單位只能單獨掛 ------------------------------------------------------------------------------------------------

create function public.check_no_unit_alone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_units uuid[];
begin
  -- 延後到交易結束才看這一題「最後」掛了哪些單位：同一筆交易裡先改成無自評單位、再換成其他單位也照樣可以。
  if tg_table_name = 'tpl_control_point_unit' then
    select array_agg(assessing_unit_id) into v_units
    from public.tpl_control_point_unit where control_point_id = new.control_point_id;
  else
    select array_agg(assessing_unit_id) into v_units
    from public.tpl_plant_unit where plant_id = new.plant_id and template_id = new.template_id and point_key = new.point_key;
  end if;
  if public.no_assessing_unit_id() = any (v_units) and cardinality(v_units) > 1 then
    raise exception '「無自評單位」只能單獨掛，同一個控制要點不能再有其他自評單位' using errcode = '23514', hint = 'no_unit_alone';
  end if;
  return null;
end
$$;
revoke execute on function public.check_no_unit_alone() from public, anon, authenticated;

create constraint trigger tpl_control_point_unit_no_unit_alone
  after insert or update on public.tpl_control_point_unit
  deferrable initially deferred
  for each row execute function public.check_no_unit_alone();
create constraint trigger tpl_plant_unit_no_unit_alone
  after insert or update on public.tpl_plant_unit
  deferrable initially deferred
  for each row execute function public.check_no_unit_alone();

-- 要素類不能選無自評單位 ------------------------------------------------------------------------------------------------

create function public.check_element_not_no_unit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unit uuid;
begin
  if tg_table_name = 'tpl_version' then
    v_unit := new.element_unit_id;
  else
    v_unit := new.assessing_unit_id;
  end if;
  if v_unit = public.no_assessing_unit_id() then
    raise exception '要素類範本整份一個自評單位，不能選「無自評單位」' using errcode = '23514', hint = 'no_unit_element';
  end if;
  return new;
end
$$;
revoke execute on function public.check_element_not_no_unit() from public, anon, authenticated;

create trigger tpl_version_element_not_no_unit
  before insert or update of element_unit_id on public.tpl_version
  for each row execute function public.check_element_not_no_unit();
create trigger tpl_plant_element_unit_not_no_unit
  before insert or update of assessing_unit_id on public.tpl_plant_element_unit
  for each row execute function public.check_element_not_no_unit();

-- 流程用到的單位不算無自評單位：不產生分流（branch_units 讀它）。其餘同 20261230000000。
create or replace function public.route_unit_order(r public.approval_route)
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
      and u.assessing_unit_id is distinct from public.no_assessing_unit_id()
  ) x
  group by x.assessing_unit_id
$$;


-- 發起檢查：用到的單位不算無自評單位，所以不要求流程有它的關卡。其餘同 20261230000000。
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
      and fu.assessing_unit_id is distinct from public.no_assessing_unit_id()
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


-- 發起：無自評單位的列照樣凍結，但沒有關卡能寫它，「表上有單位沒有分流可以答」的檢查不算它。其餘同 20261230000000。
create or replace function public.tpl_launch_cycle(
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
                 and cu.assessing_unit_name <> '無自評單位'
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

