-- 主管修改與答案修改紀錄（工單 #242；Q155，修訂 Q13）。用語依 GLOSSARY.md 的「可編輯範圍」「答案修改紀錄」。
--
--   誰能改   分流裡自行檢查人員之後的關卡（部門主管，以及稽核部替這個單位多加的那一關）輪到時，可以改本分流那個自評
--            單位的答案與改善措施／補充說明；整體結論不能改。規則只在 step_revisable_unit 一處：my_revisable_units、
--            my_current_steps（畫面）、can_write_answer（答案的 RLS 與寫入守門）、核准的檢查都讀它。這種關卡仍是
--            「只核准的關卡」：沒有可編輯範圍、不算答題關，填寫中／簽核中、送出、退回的規則都不變。
--   檢查     核准主管修改的關卡前，用和送出相同的控制要點規則檢查那個單位（answer_violations，送出也改用它），
--            不通過回 incomplete 與違規清單，不核准。
--   紀錄     該單位的自行檢查人員第一次送出之後，答案的每一次修改由觸發器逐欄記進 assessment_answer_change：修改前、
--            修改後、修改人（工號與當下姓名）、修改人當時輪到的關卡（順序、名稱、分流的快照）、時間。送出前的暫存不記。
--            沒有任何人有寫入授權（只有觸發器寫），結案後答案不能再改，紀錄也就不會再增加。讀取比照答案：看得到
--            那個單位答案的人才看得到它的紀錄。

-- 誰能改 ------------------------------------------------------------------------------------------------

-- 這一關能修改哪個自評單位的答案（主管修改）：分流裡、沒有可編輯範圍、而且同分流前面有這個單位的答題關。
create function public.step_revisable_unit(p_step public.assessment_step)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p_step.branch_unit_name
  where p_step.editable_unit_name is null
    and p_step.branch_unit_name is not null
    and exists (
      select 1 from public.assessment_step answered
      where answered.assessment_id = p_step.assessment_id
        and answered.editable_unit_name = p_step.branch_unit_name
        and answered.position < p_step.position
    )
$$;
comment on function public.step_revisable_unit(public.assessment_step) is
  '主管修改的唯一定義（Q155）：分流裡自行檢查人員之後的關卡可以改那個單位的答案與說明；其他關卡是空值。';
revoke execute on function public.step_revisable_unit(public.assessment_step) from public, anon, authenticated;

create function public.my_revisable_units(a public.assessment)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(u.unit order by s.position), '{}')
  from public.assessment_step s
  cross join lateral (select public.step_revisable_unit(s) as unit) u
  where s.assessment_id = a.id
    and a.status = 'in_progress'
    and s.state = 'current'
    and s.signer_emp_id = public.current_emp_id()
    and u.unit is not null
$$;
comment on function public.my_revisable_units(public.assessment) is
  '呼叫者現在能修改答案（不含整體結論）的自評單位：輪到的主管修改關卡的單位（Q155）；否則空陣列。';

create function public.can_write_answer(p_assessment_id uuid, p_unit_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p_unit_name = any(public.my_editable_units(a)) or p_unit_name = any(public.my_revisable_units(a))
    from public.assessment a
    where a.id = p_assessment_id
  ), false)
$$;
comment on function public.can_write_answer(uuid, text) is
  '呼叫者現在能不能寫這個自評單位的答案：答題關的可編輯範圍，或主管修改的單位（Q155）。整體結論仍只看 can_edit_unit。';

drop policy assessment_answer_insert_editable on public.assessment_answer;
drop policy assessment_answer_update_editable on public.assessment_answer;
create policy assessment_answer_insert_editable on public.assessment_answer
  for insert to authenticated with check (public.can_write_answer(assessment_id, assessing_unit_name));
create policy assessment_answer_update_editable on public.assessment_answer
  for update to authenticated
  using (public.can_write_answer(assessment_id, assessing_unit_name))
  with check (public.can_write_answer(assessment_id, assessing_unit_name));

-- 寫入守門：同 20261025000000，答案改看 can_write_answer，整體結論照舊看 can_edit_unit。
create or replace function public.guard_assessment_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r          record;
  v_status   public.assessment_status;
  v_allowed  boolean;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  r := case when tg_op = 'DELETE' then old else new end;

  select status into v_status from public.assessment where id = r.assessment_id for share;
  if v_status = 'closed' then
    raise exception '自評表已結案，不能再修改' using errcode = '42501';
  end if;

  if tg_op <> 'DELETE' and public.current_emp_id() is not null then
    if tg_table_name = 'assessment_answer' then
      v_allowed := public.can_write_answer(r.assessment_id, r.assessing_unit_name);
    elsif tg_table_name = 'assessment_conclusion' then
      v_allowed := public.can_edit_unit(r.assessment_id, r.assessing_unit_name);
    else
      v_allowed := true;
    end if;
    if not v_allowed then
      raise exception '這一關現在不能修改這個自評單位' using errcode = '42501';
    end if;
  end if;

  return r;
end
$$;

-- 畫面讀的「輪到我的關卡」多帶 revisable_unit_name；其餘同 20261109000000。
create or replace function public.my_current_steps(a public.assessment)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'position', s.position,
           'name', s.name,
           'branch_unit_name', s.branch_unit_name,
           'editable_unit_name', s.editable_unit_name,
           'revisable_unit_name', public.step_revisable_unit(s),
           'return_targets', to_jsonb(public.return_targets(s)),
           'closes', not exists (
             select 1 from public.assessment_step o
             where o.assessment_id = s.assessment_id and o.id <> s.id and o.state <> 'done')
         ) order by s.position), '[]'::jsonb)
  from public.assessment_step s
  where s.assessment_id = a.id
    and a.status = 'in_progress'
    and s.state = 'current'
    and s.signer_emp_id = public.current_emp_id()
$$;
comment on function public.my_current_steps(public.assessment) is
  '呼叫者現在輪到的關卡：[{position, name, branch_unit_name, editable_unit_name, revisable_unit_name, return_targets, closes}]，依關卡順序。';

-- 控制要點的必填檢查（送出與主管核准共用） -------------------------------------------------------------

-- 一個自評單位的控制要點違規，依紙本順序（章、題、規則）；沒有違規是空值。規則同 20261218000000 的送出。
create function public.answer_violations(p_assessment_id uuid, p_unit_name text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with points as (
    select cp.id, sec.position as section_position, cp.position, cp.is_reverse,
           ans.design, ans.execution, ans.satisfaction, nullif(btrim(ans.improvement), '') as improvement
    from public.assessment_control_point_unit u
    join public.assessment_control_point cp on cp.id = u.control_point_id
    join public.assessment_section sec on sec.id = cp.section_id
    left join public.assessment_answer ans
      on ans.control_point_id = u.control_point_id and ans.assessing_unit_name = u.assessing_unit_name
    where u.assessment_id = p_assessment_id and u.assessing_unit_name = p_unit_name
  ),
  violations as (
    select section_position, position, 1 as rule_order,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'unanswered') as v
    from points
    where not public.answer_is_complete((select template_layout from public.assessment where id = p_assessment_id),
                                        design, execution, satisfaction)
    union all
    select section_position, position, 2,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'improvement_required')
    from points
    -- 反向題（Q148）：執行情形答「是」才要填，答「否」不用；其餘照舊。
    where (execution = (case when is_reverse then 'yes' else 'no' end)::public.execution_status
           or design = 'no_rule' or satisfaction in ('needs_improvement', 'dissatisfied'))
      and improvement is null
  )
  select jsonb_agg(v order by section_position, position, rule_order) from violations
$$;
comment on function public.answer_violations(uuid, text) is
  '內部用：一個自評單位的控制要點違規清單（未作答、該填說明沒填），依紙本順序；沒有違規是空值。送出與主管核准共用。';
revoke execute on function public.answer_violations(uuid, text) from public, anon, authenticated;

-- 送出：控制要點改用 answer_violations，整體結論照舊排在最後。回傳與錯誤同 20261218000000。
create or replace function public.submit_assessment_step(p_assessment_id uuid, p_step_position integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s             public.assessment_step;
  v_violations  jsonb;
  v_conclusion  jsonb;
begin
  s := public.lock_my_current_step(p_assessment_id, p_step_position, true);
  if s.editable_unit_name is null then
    return jsonb_build_object('ok', false, 'error', 'not_self_check_step');
  end if;
  if not exists (
    select 1 from public.assessment_step n
    where n.assessment_id = s.assessment_id
      and (n.branch_unit_name is null or (n.branch_unit_name = s.branch_unit_name and n.position > s.position))
  ) then
    return jsonb_build_object('ok', false, 'error', 'no_next_step');
  end if;

  v_violations := coalesce(public.answer_violations(s.assessment_id, s.editable_unit_name), '[]'::jsonb);
  select jsonb_build_object('kind', 'conclusion', 'assessing_unit_name', s.editable_unit_name, 'rule',
           case when c.conclusion is null then 'unanswered' else 'explanation_required' end)
    into v_conclusion
  from (select 1) one
  left join public.assessment_conclusion c
    on c.assessment_id = s.assessment_id and c.assessing_unit_name = s.editable_unit_name
  where c.conclusion is null
     or (c.conclusion = 'satisfied_except' and nullif(btrim(c.exceptions), '') is null);
  if v_conclusion is not null then
    v_violations := v_violations || jsonb_build_array(v_conclusion);
  end if;

  if jsonb_array_length(v_violations) > 0 then
    return jsonb_build_object('ok', false, 'error', 'incomplete', 'violations', v_violations);
  end if;

  perform public.record_signoff(s, 'submit');
  perform public.refresh_assessment_steps(s.assessment_id);
  return jsonb_build_object('ok', true, 'current_step_position', public.next_current_position(s));
end
$$;

-- 核准：主管修改的關卡先檢查那個單位的控制要點（Q155 (2)），不通過回 {ok:false, error:'incomplete', violations}。
-- 其餘同 20261109000000。
create or replace function public.approve_assessment_step(p_assessment_id uuid, p_comment text default null, p_step_position integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s             public.assessment_step;
  v_unit        text;
  v_violations  jsonb;
begin
  s := public.lock_my_current_step(p_assessment_id, p_step_position, false);
  if s.editable_unit_name is not null then
    return jsonb_build_object('ok', false, 'error', 'self_check_step');
  end if;
  v_unit := public.step_revisable_unit(s);
  if v_unit is not null then
    v_violations := public.answer_violations(s.assessment_id, v_unit);
    if v_violations is not null then
      return jsonb_build_object('ok', false, 'error', 'incomplete', 'violations', v_violations);
    end if;
  end if;

  perform public.record_signoff(s, 'approve', p_comment);
  if public.refresh_assessment_steps(s.assessment_id) = 'closed' then
    return jsonb_build_object('ok', true, 'closed', true, 'current_step_position', s.position);
  end if;
  return jsonb_build_object('ok', true, 'closed', false, 'current_step_position', public.next_current_position(s));
end
$$;
comment on function public.approve_assessment_step(uuid, text, integer) is
  '核准（主管與稽核關卡）：主管修改的關卡先檢查那個單位的控制要點；寫簽核紀錄，推進本分流或匯流後的下一關；最後一關核准即結案。';

-- 答案修改紀錄 ---------------------------------------------------------------------------------------------

create table public.assessment_answer_change (
  id                   bigint generated always as identity primary key,
  assessment_id        uuid not null,
  control_point_id     uuid not null,
  assessing_unit_name  text not null,
  -- 改了答案的哪一欄；值存資料庫的列舉值（has_rule、yes、satisfied…），畫面與 PDF 各自翻成文字。
  field                text not null check (field in ('design', 'execution', 'satisfaction', 'improvement')),
  old_value            text,
  new_value            text,
  changed_by_emp_id    text,
  changed_by_name      text,
  -- 修改人當時輪到的關卡：step_id 讓簽核歷程把修改對到同一關接下來的那筆簽核（加簽改了順序也對得上，同簽核紀錄），
  -- 其餘是快照。不是透過畫面寫入（沒有輪到的關卡）時都是空值。
  step_id              uuid references public.assessment_step (id) on delete set null,
  step_position        integer,
  step_name            text,
  branch_unit_name     text,
  changed_at           timestamptz not null default now(),
  foreign key (assessment_id, control_point_id, assessing_unit_name)
    references public.assessment_control_point_unit (assessment_id, control_point_id, assessing_unit_name) on delete cascade
);
create index assessment_answer_change_assessment_idx on public.assessment_answer_change (assessment_id, changed_at, id);
comment on table public.assessment_answer_change is
  '答案修改紀錄（Q155）：自行檢查人員第一次送出後，答案每一欄的每一次修改；只由觸發器寫入，沒有人能改或刪。';

alter table public.assessment_answer_change enable row level security;
-- 看得到那個單位答案的人才看得到它的紀錄：和答案的讀取 policy 同一個可見集合（20261115000000）。
create policy assessment_answer_change_select_visible on public.assessment_answer_change
  for select to authenticated using (
    assessment_id in (select public.my_all_answers_assessment_ids())
    or (assessment_id, assessing_unit_name) in (select u.assessment_id, u.assessing_unit_name from public.my_visible_answer_units() u)
  );
revoke all on public.assessment_answer_change from anon, authenticated;
grant select on public.assessment_answer_change to authenticated;

-- 逐欄比對，有變才記；改善措施／補充說明前後空白與空字串視為沒填。該單位的答題關還沒有任何送出紀錄（含被作廢的）
-- 就是送出前的暫存，不記。
create function public.log_answer_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp   text := public.current_emp_id();
  v_step  public.assessment_step;
begin
  if not exists (
    select 1
    from public.assessment_signoff g
    join public.assessment_step st on st.id = g.step_id
    where g.assessment_id = new.assessment_id
      and g.action = 'submit'
      and st.editable_unit_name = new.assessing_unit_name
  ) then
    return null;
  end if;

  select * into v_step
  from public.assessment_step s
  where s.assessment_id = new.assessment_id
    and s.state = 'current'
    and s.signer_emp_id = v_emp
    and s.branch_unit_name = new.assessing_unit_name
  order by s.position
  limit 1;

  insert into public.assessment_answer_change (
    assessment_id, control_point_id, assessing_unit_name, field, old_value, new_value,
    changed_by_emp_id, changed_by_name, step_id, step_position, step_name, branch_unit_name
  )
  select new.assessment_id, new.control_point_id, new.assessing_unit_name, c.field, c.old_value, c.new_value,
         v_emp, (select name from public.employee_ref where emp_id = v_emp),
         v_step.id, v_step.position, v_step.name, v_step.branch_unit_name
  from (values
    ('design',       case when tg_op = 'UPDATE' then old.design::text end,       new.design::text),
    ('execution',    case when tg_op = 'UPDATE' then old.execution::text end,    new.execution::text),
    ('satisfaction', case when tg_op = 'UPDATE' then old.satisfaction::text end, new.satisfaction::text),
    ('improvement',  case when tg_op = 'UPDATE' then nullif(btrim(old.improvement), '') end, nullif(btrim(new.improvement), ''))
  ) as c(field, old_value, new_value)
  where c.old_value is distinct from c.new_value;

  return null;
end
$$;
comment on function public.log_answer_change() is
  '答案寫入後記下送出後的每一欄修改（Q155）：修改前後、修改人、當時輪到的關卡、時間。';
revoke execute on function public.log_answer_change() from public, anon, authenticated;

create trigger assessment_answer_log_change
  after insert or update on public.assessment_answer
  for each row execute function public.log_answer_change();
