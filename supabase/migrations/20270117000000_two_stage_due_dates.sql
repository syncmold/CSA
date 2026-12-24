-- 兩段截止日（Q195）：一個年度作業兩個截止日。台北稽核人員那一關以前的都是第一段，看廠區截止日；台北稽核人員起到稽核主管
-- 核准結案是第二段，看稽核截止日。
--
--   切分點   看關卡的連動標記（taipei_auditor，#189），不看名稱也不看第幾關：前面的關卡改名、增減都不影響。流程沒有台北稽核
--            人員時，第二段從稽核主管開始。
--   退回     進過第二段的自評表（第二段的人退回過），退回後每一關都看稽核截止日，廠區才不會一收到退回就逾期。
--   欄位     annual_cycle.due_date 照舊是最後的截止日＝稽核截止日，多一欄 plant_due_date＝廠區截止日。已發起的年度兩個同一天，
--            和原本一樣。題庫那一邊的 launch_annual_cycle（只剩測試與腳本用）只有一個截止日，也是兩個同一天。
--   誰看哪一個   我的待辦與自評表頁看自己那一關的（assessment_due_date）；進度追蹤看自評表停在的那一關的；截止日提醒看收件人那一關的。
--            規則只在 step_due_date 一處。截止日照舊只用來提醒與標逾期，過了仍可填寫、簽核。

-- 1. 兩個截止日 ------------------------------------------------------------------------------------------------------

alter table public.annual_cycle add column plant_due_date date;
update public.annual_cycle set plant_due_date = due_date;

create function public.default_plant_due_date()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.plant_due_date := coalesce(new.plant_due_date, new.due_date);
  return new;
end
$$;
comment on function public.default_plant_due_date() is
  '觸發器：新增年度作業沒給廠區截止日（題庫的 launch_annual_cycle、腳本）就和稽核截止日同一天。';
revoke execute on function public.default_plant_due_date() from public, anon, authenticated;
create trigger annual_cycle_plant_due_date
  before insert on public.annual_cycle
  for each row execute function public.default_plant_due_date();

alter table public.annual_cycle
  alter column plant_due_date set not null,
  add constraint annual_cycle_due_order check (plant_due_date <= due_date);
comment on table public.annual_cycle is '年度作業：稽核主管每年發起一次，有年度與兩個截止日（Q195）。';
comment on column public.annual_cycle.plant_due_date is '廠區截止日：第一段，台北稽核人員那一關以前的都看它（Q195）。';
comment on column public.annual_cycle.due_date is '稽核截止日：第二段，台北稽核人員那一關起到結案看它；進過第二段又被退回的也看它（Q195）。';

-- 2. 這一關看哪一個截止日 --------------------------------------------------------------------------------------------

create function public.step_due_date(a public.assessment, p_position integer)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_position >= second.starts_at or exists (
      select 1 from public.assessment_signoff g
      join public.assessment_step s on s.id = g.step_id
      where g.assessment_id = a.id and g.action = 'return' and s.position >= second.starts_at
    ) then c.due_date
    else c.plant_due_date
  end
  from public.annual_cycle c
  cross join lateral (
    select coalesce(min(s.position) filter (where s.link = 'taipei_auditor'),
                    min(s.position) filter (where s.link = 'audit_chief')) as starts_at
    from public.assessment_step s
    where s.assessment_id = a.id
  ) second
  where c.id = a.cycle_id
$$;
comment on function public.step_due_date(public.assessment, integer) is
  '自評表的第幾關看哪一個截止日，分段的唯一規則（Q195）：台北稽核人員（沒有就是稽核主管）那一關起看稽核截止日，之前看廠區截止日；'
  '第二段的人退回過的自評表，每一關都看稽核截止日。';

create function public.assessment_due_date(a public.assessment)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select public.step_due_date(a, coalesce(
    (
      select coalesce(min(s.position) filter (where s.state = 'current'),
                      min(s.position) filter (where s.state = 'pending'),
                      max(s.position))
      from public.assessment_step s
      where s.assessment_id = a.id and s.signer_emp_id = public.current_emp_id()
    ),
    public.current_step_position(a)
  ))
$$;
comment on function public.assessment_due_date(public.assessment) is
  '呼叫者在這張自評表上看的截止日（Q195）：輪到我的那一關的；還沒輪到是下一個輪到我的；都簽過了是我最後一關的。'
  '不在流程上的人（檢視廠區、廠區管理員）看自評表目前那一關的。';

revoke execute on function public.step_due_date(public.assessment, integer) from public, anon;
revoke execute on function public.assessment_due_date(public.assessment) from public, anon;
grant execute on function public.step_due_date(public.assessment, integer) to authenticated;
grant execute on function public.assessment_due_date(public.assessment) to authenticated;

-- 3. 發起：收兩個截止日，其餘同 20261231000000 ----------------------------------------------------------------------

drop function public.tpl_launch_cycle(integer, date, jsonb, text[], boolean);
create function public.tpl_launch_cycle(
  p_year integer, p_plant_due_date date, p_due_date date, p_combos jsonb default null, p_departed text[] default '{}', p_checked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '120s'
as $$
declare
  v_selected jsonb;
  v_invalid  jsonb;
  v_launched jsonb;
  v_missing  jsonb;
  v_left     jsonb;
  v_cycle    uuid;
  v_plant_due date;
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

  select id, plant_due_date, due_date into v_cycle, v_plant_due, v_due from public.annual_cycle where year = p_year;
  v_top_up := v_cycle is not null;
  if not v_top_up then
    -- 兩個截止日都要有（Q195）；資料表的預設（沒給廠區截止日就和稽核截止日同一天）只給題庫那一邊，不能在這裡悄悄用上。
    if p_plant_due_date is null or p_due_date is null or p_plant_due_date > p_due_date then
      raise exception '廠區截止日與稽核截止日都要填，稽核截止日不能早於廠區截止日' using errcode = '22023';
    end if;
    insert into public.annual_cycle (year, plant_due_date, due_date)
    values (p_year, p_plant_due_date, p_due_date)
    returning id, plant_due_date, due_date into v_cycle, v_plant_due, v_due;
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
    'ok', true, 'cycle_id', v_cycle, 'top_up', v_top_up, 'plant_due_date', v_plant_due, 'due_date', v_due, 'assessments', v_count,
    'checked', coalesce(p_checked, false)
  );
end
$$;
comment on function public.tpl_launch_cycle(integer, date, date, jsonb, text[], boolean) is
  '自評表發起（Q165、Q195）：照這個年度的範本選用，把勾選的自評範本 × 廠區發成自評表（p_combos 不給＝選了範本、還沒發過的全部）。'
  '內容是那份範本當下生效的版本、自評單位照廠區指定（tpl_form_units），凍結進自評表；流程上的人照抄到關卡（Q147）；'
  '每張寫一筆 tpl_launch 鎖住那一格的選用。第一次發起要給廠區截止日與稽核截止日；年度已有年度作業時是補發，沿用它的兩個截止日。'
  '任何一項不合整批拒絕，回傳 ok=false 與原因（invalid_combo、no_combos、already_launched、missing_route、departed_signers），'
  '不建立任何東西。';
revoke execute on function public.tpl_launch_cycle(integer, date, date, jsonb, text[], boolean) from public, anon;
grant execute on function public.tpl_launch_cycle(integer, date, date, jsonb, text[], boolean) to authenticated;

-- 4. 我的待辦：截止日改看自己那一關的，其餘同 20261221000000 ---------------------------------------------------------

create or replace function public.my_unopened_upcoming_assessments()
returns table (
  assessment_id uuid,
  year integer,
  due_date date,
  template_code text,
  template_name text,
  factory_code text,
  plant_name text,
  status public.assessment_status,
  stage public.assessment_stage
)
language sql
stable
security definer
rows 10
set search_path = public
as $$
  select a.id, c.year, public.assessment_due_date(a), a.template_code, a.template_name, p.factory_code, p.name, a.status,
         public.assessment_stage(a)
  from public.assessment a
  join public.annual_cycle c on c.id = a.cycle_id
  join public.plant p on p.id = a.plant_id
  -- 「還沒輪到」＝我的關卡是 pending，與 my_step_summary 的 my_step_ahead 同一個判斷
  where a.status = 'in_progress'
    and a.id in (select s.assessment_id from public.assessment_step s
                 where s.signer_emp_id = (select public.current_emp_id()) and s.state = 'pending')
    and a.id not in (select public.my_visible_assessment_ids())
$$;

create or replace view public.my_assessment
with (security_invoker = true) as
select
  m.assessment_id,
  m.year,
  m.due_date,
  m.template_code,
  m.template_name,
  m.factory_code,
  m.plant_name,
  m.status,
  m.current_step_position,
  m.current_step_name,
  (m.my_step_position is not null) as my_turn,
  m.stage,
  public.taipei_days_until(m.due_date) as due_in_days,
  case
    when cardinality(m.my_units) > 0 then 'fill'
    when m.my_step_position is not null then 'sign'
    when m.status = 'in_progress' and m.my_step_ahead then 'upcoming'
    else 'done'
  end::public.my_assessment_part as my_part,
  m.my_answered,
  m.my_question_count,
  m.my_started,
  m.my_step_position,
  m.my_step_name,
  public.stays_on_home(m.status, m.year) as on_home,
  true as can_open
from public.my_route_assessment_ids() mine (assessment_id)
cross join lateral (
  select
    a.id              as assessment_id,
    c.year,
    public.assessment_due_date(a) as due_date,
    a.template_code,
    a.template_name,
    p.factory_code,
    p.name            as plant_name,
    a.status,
    cur.position      as current_step_position,
    cur.name          as current_step_name,
    public.assessment_stage(a) as stage,
    -- 答題的規則只在 my_editable_units：有值就是輪到我答這些自評單位。
    public.my_editable_units(a) as my_units,
    my.my_step_position,
    my.my_step_name,
    my.my_step_ahead,
    progress.my_answered,
    progress.my_question_count,
    progress.my_started
  from public.assessment a
  join public.annual_cycle c on c.id = a.cycle_id
  join public.plant p on p.id = a.plant_id
  -- lateral：依 (assessment_id, position) 讀那一關，RLS 只檢查這一列。
  cross join lateral (
    select s.position, s.name from public.assessment_step s
    where s.assessment_id = a.id and s.position = public.current_step_position(a)
  ) cur
  cross join lateral public.my_step_summary(a) my
  -- 只有輪到我答題的才數題目（其他列是空值，不是 0）。
  cross join lateral public.my_answer_progress(a) progress
  where a.id = mine.assessment_id
  offset 0
) m
union all
-- 看不到內容的「尚未輪到我」（抬頭由 my_unopened_upcoming_assessments 讀，與上面同一個讀法）：不是我的回合、
-- 沒有目前關卡與我的填寫進度；簽核中所以一定留在首頁。
select
  u.assessment_id,
  u.year,
  u.due_date,
  u.template_code,
  u.template_name,
  u.factory_code,
  u.plant_name,
  u.status,
  null::integer,
  null::text,
  false,
  u.stage,
  public.taipei_days_until(u.due_date),
  'upcoming'::public.my_assessment_part,
  null::integer,
  null::integer,
  null::boolean,
  null::integer,
  null::text,
  public.stays_on_home(u.status, u.year),
  false
from public.my_unopened_upcoming_assessments() u;

-- 5. 進度追蹤：截止日與逾期改看自評表停在的那一關的；最後多兩欄，年度的兩個截止日（Excel 用）。其餘同 20261230000000。

create or replace view public.tracking_assessment
with (security_invoker = true) as
with me as materialized (
  select public.can_read_all() as all_plants, public.my_tracking_plant_ids() as plant_ids
)
select
  a.id                        as assessment_id,
  c.year,
  d.due_date,
  co.id                       as company_id,
  co.name                     as company_name,
  p.id                        as plant_id,
  p.factory_code,
  p.name                      as plant_name,
  coalesce(a.tpl_template_id, a.template_id) as template_id,
  a.template_code,
  a.template_name,
  a.status,
  s.position                  as current_step_position,
  (select count(*)::int from public.assessment_step n where n.assessment_id = a.id) as step_count,
  s.name                      as current_step_name,
  s.signer_emp_id             as current_signer_emp_id,
  n.name                      as current_signer_name,
  s.entered_step_at,
  case when a.status = 'in_progress'
    then (now() at time zone 'Asia/Taipei')::date - (s.entered_step_at at time zone 'Asia/Taipei')::date
  end                         as days_at_step,
  case when a.status = 'closed' then s.entered_step_at end as closed_at,
  public.assessment_stage(a)  as stage,
  public.taipei_days_until(d.due_date) as due_in_days,
  b.branch_count,
  b.branches_done,
  s.branch_unit_name          as current_step_branch_unit,
  c.plant_due_date,
  c.due_date                  as audit_due_date
from public.assessment a
join public.annual_cycle c on c.id = a.cycle_id
join public.plant p on p.id = a.plant_id
join public.company co on co.id = p.company_id
cross join me
cross join lateral (
  select count(*)::int as branch_count, count(*) filter (where u.done)::int as branches_done
  from (
    select bool_and(u.state = 'done') as done
    from public.assessment_step u
    where u.assessment_id = a.id and u.branch_unit_name is not null
    group by u.branch_unit_name
  ) u
) b
cross join lateral (
  -- 匯流前：每條沒完成的分流目前的關卡（待分派的分流是它的第一關），取最久沒動的那條（同樣久取關卡順序在前的）。
  -- 其餘：最前面一個輪到的關卡。
  select st.position, st.name, st.signer_emp_id, st.branch_unit_name, act.at as entered_step_at
  from public.assessment_step st
  cross join lateral (
    select coalesce(max(g.signed_at), a.created_at) as at
    from public.assessment_signoff g
    where g.assessment_id = a.id
      and (
        st.branch_unit_name is null
        or exists (
          select 1 from public.assessment_step bs
          where bs.assessment_id = a.id and bs.branch_unit_name = st.branch_unit_name
            and bs.position in (g.step_position, g.return_to_position)
        )
      )
  ) act
  -- 最前面一個輪到的關卡一定在候選裡，所以每張表都有一列；匯流前它本身也是某條分流的關卡。
  where st.assessment_id = a.id
    and (
      st.position = public.current_step_position(a)
      or (
        a.status = 'in_progress' and b.branches_done < b.branch_count and st.branch_unit_name is not null
        and (
          st.state = 'current'
          or (
            st.state = 'pending'
            and not exists (
              select 1 from public.assessment_step e
              where e.assessment_id = a.id and e.branch_unit_name = st.branch_unit_name and e.position < st.position
            )
            and exists (
              select 1 from public.assessment_step v
              where v.assessment_id = a.id and v.branch_unit_name = st.branch_unit_name and v.signer_emp_id is null
            )
          )
        )
      )
    )
  order by act.at, st.position
  limit 1
) s
-- offset 0：只算一次，截止日與還有幾天共用。
cross join lateral (select public.step_due_date(a, s.position) as due_date offset 0) d
left join public.tracking_signer_names() n on n.emp_id = s.signer_emp_id
where me.all_plants or a.plant_id = any (me.plant_ids);

-- 6. 截止日提醒：看收件人那一關的截止日，兩段各自在前 5 天提醒 ------------------------------------------------------

create or replace function public.mail_waiting(o public.mail_outbox)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    -- 自評表的關卡：還輪到這個人；截止日提醒另外要還沒過那一關的截止日（過了就不寄、也不用重寄）。
    when o.step_id is not null then public.mail_still_waiting(o.step_id, o.recipient_emp_id) and (
      o.kind <> 'deadline' or exists (
        select 1 from public.assessment a join public.assessment_step s on s.id = o.step_id
        where a.id = o.assessment_id and (now() at time zone 'Asia/Taipei')::date <= public.step_due_date(a, s.position)
      )
    )
    -- 自評彙整：簽核中等董事長；被退回等最近一次發出的人。
    when o.summary_id is not null then exists (
      select 1 from public.plant_summary s
      where s.id = o.summary_id and (
        (s.status = 'signing' and s.chair_emp_id = o.recipient_emp_id)
        or (s.status = 'returned' and o.recipient_emp_id = (
          select g.signer_emp_id from public.plant_summary_signoff g
          where g.summary_id = s.id and g.action = 'issue' order by g.serial_no desc limit 1
        ))
      )
    )
    -- 範本版本：待核定等稽核主管；被退回（最後一筆歷程是退回）等最近一次送核定的人。
    when o.tpl_version_id is not null then exists (
      select 1 from public.tpl_version v
      where v.id = o.tpl_version_id and (
        (v.status = 'pending' and o.recipient_emp_id is distinct from v.submitted_by and exists (
          select 1 from public.employee_ref e where e.emp_id = o.recipient_emp_id and e.audit_role = 'audit_admin'
        ))
        or (v.status = 'editing'
          and (select ev.kind from public.tpl_event ev
               where ev.template_id = v.template_id and ev.version_no = v.no order by ev.id desc limit 1) = 'rejected'
          and o.recipient_emp_id = (
            select ev."by" from public.tpl_event ev
            where ev.template_id = v.template_id and ev.version_no = v.no and ev.kind = 'submitted' order by ev.id desc limit 1
          ))
      )
    )
    else false
  end
$$;

create or replace function public.mail_enqueue_deadlines(p_days integer default 5)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_count integer;
begin
  if not exists (select 1 from public.mail_auth) then
    return 0;
  end if;
  insert into public.mail_outbox (kind, assessment_id, step_id, recipient_emp_id, arrived_at)
  select 'deadline', w.assessment_id, w.step_id, w.signer_emp_id, (w.due_date - p_days)::timestamp at time zone 'Asia/Taipei'
  from (
    select a.id as assessment_id, s.id as step_id, s.signer_emp_id, public.step_due_date(a, s.position) as due_date
    from public.assessment a
    join public.annual_cycle c on c.id = a.cycle_id
    join public.assessment_step s on s.assessment_id = a.id
    where a.status = 'in_progress' and s.state = 'current' and s.signer_emp_id is not null
      -- 寄信程式每分鐘叫一次：兩個截止日的提醒期間都不在今天的年度先略過，不必逐關算。
      and (v_today between c.plant_due_date - p_days and c.plant_due_date or v_today between c.due_date - p_days and c.due_date)
    offset 0
  ) w
  where v_today between w.due_date - p_days and w.due_date
    -- 提醒日當天或之後才輪到的人剛收到輪到／退回的信，不再寄。
    and not exists (
      select 1 from public.mail_outbox o
      where o.step_id = w.step_id and o.recipient_emp_id = w.signer_emp_id and o.kind in ('turn', 'returned')
        and (o.arrived_at at time zone 'Asia/Taipei')::date >= w.due_date - p_days
    )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
comment on function public.mail_enqueue_deadlines(integer) is
  '補排截止日提醒：那一關的截止日（廠區或稽核，step_due_date）前 p_days（預設 5）天起到截止日，還輪到、尚未處理的簽核人各一封，'
  '每一關每個人每個截止日只排一次；提醒日當天或之後才輪到的不排。Q176、Q195。';

-- 信裡的截止日也是收件人那一關的；其餘同 20270107000000。
create or replace function public.mail_claim(p_limit integer default 25, p_hold interval default interval '10 minutes', p_all boolean default false)
returns table (
  id uuid,
  kind public.mail_kind,
  recipient_emp_id text,
  recipient_name text,
  attempts integer,
  still_waiting boolean,
  assessment_id uuid,
  year integer,
  due_date date,
  factory_code text,
  plant_name text,
  template_code text,
  template_name text,
  step_name text,
  return_comment text,
  arrived_at timestamp with time zone,
  flow text,
  all_plants boolean,
  conclusion text,
  tpl_template_id uuid,
  version_no integer,
  category_component text,
  category_cycle text,
  actor_name text,
  after_return boolean
)
language sql
security definer
set search_path = public
as $$
  with picked as (
    select o.id
    from public.mail_outbox o
    where o.status = 'pending' and (o.claimed_at is null or o.claimed_at <= now() - p_hold)
      and (p_all or (o.kind <> 'deadline' and o.summary_id is null and o.tpl_version_id is null))
    order by o.kind = 'test' desc, o.created_at, o.id
    limit greatest(p_limit, 0)
    for update skip locked
  ),
  claimed as (
    update public.mail_outbox o set claimed_at = now()
    from picked where o.id = picked.id
    returning o.id
  )
  select o.id, o.kind, o.recipient_emp_id, e.name, o.attempts,
         o.kind = 'test' or public.mail_waiting(o),
         o.assessment_id, coalesce(c.year, sc.year), public.step_due_date(a, s.position), coalesce(p.factory_code, sp.factory_code), coalesce(p.name, sp.name),
         coalesce(a.template_code, t.code), coalesce(a.template_name, t.name), s.name, o.return_comment, o.arrived_at,
         case when o.summary_id is not null then 'summary' when o.tpl_version_id is not null then 'template' else 'assessment' end,
         ps.id is not null and ps.plant_id is null, ps.conclusion, t.id, v.no, cat.component::text, cat.cycle, actor.name,
         -- 催辦信催的那一次抵達是不是被退回（信裡的「退回人」用）。
         o.kind = 'returned' or (o.kind = 'reminder' and exists (
           select 1 from public.mail_outbox k
           where k.kind = 'returned' and k.recipient_emp_id = o.recipient_emp_id and k.arrived_at = o.arrived_at
             and (k.step_id = o.step_id or k.summary_id = o.summary_id or k.tpl_version_id = o.tpl_version_id)
         ))
  from claimed
  join public.mail_outbox o on o.id = claimed.id
  left join public.employee_ref e on e.emp_id = o.recipient_emp_id
  left join public.employee_ref actor on actor.emp_id = o.actor_emp_id
  left join public.assessment a on a.id = o.assessment_id
  left join public.annual_cycle c on c.id = a.cycle_id
  left join public.plant p on p.id = a.plant_id
  left join public.assessment_step s on s.id = o.step_id
  left join public.plant_summary ps on ps.id = o.summary_id
  left join public.annual_cycle sc on sc.id = ps.cycle_id
  left join public.plant sp on sp.id = ps.plant_id
  left join public.tpl_version v on v.id = o.tpl_version_id
  left join public.tpl_template t on t.id = v.template_id
  left join public.tpl_category cat on cat.id = t.category_id
  order by o.created_at, o.id
$$;
