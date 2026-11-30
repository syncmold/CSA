-- 整組不適用（工單 #244；Q157）。用語依 GLOSSARY.md 的「整組不適用」。
--
--   存法     自評表的一張卡片（第 1 層章節；第一個章節不論層級都是卡片，同 src/domain/outline.ts）× 自評單位一筆：
--            not_applicable 是有沒有勾、note 是不適用說明。取消勾選只把 not_applicable 改成 false，說明留著，再勾回來
--            還在；各題的答案從來不改寫，取消後原樣回來。
--   範圍     勾了的卡片裡（含第 2、3 層分段），那個自評單位的控制要點都算已答，送出與主管核准都略過它們的逐題規則；
--            規則只在 is_section_not_applicable 一處，answer_violations（送出與核准共用）與 my_answer_progress（首頁的
--            已答 a／b 題）都讀它。勾了沒填說明是送出／核准的違規 {kind:'section', rule:'note_required'}。
--   寫入     和那個單位的答案同一套：can_write_answer（答題關的可編輯範圍，加上 Q155 的主管修改），經 save_assessment_answers
--            的新參數 p_section_na 寫，結案後拒絕。
--   紀錄     Q155 的答案修改紀錄也記整組不適用：control_point_id 空值、section_id 是那張卡片，field 是 not_applicable
--            （'true'／'false'）或 note。同樣只在那個單位的自行檢查人員第一次送出之後記。

-- 資料表 -------------------------------------------------------------------------------------------------

create table public.assessment_section_na (
  section_id           uuid not null references public.assessment_section (id) on delete cascade,
  assessing_unit_name  text not null,
  -- 與 section_id 重複，是為了讓 RLS 與 PostgREST 從自評表嵌入時不必 join 章節（同 assessment_control_point）。
  assessment_id        uuid not null references public.assessment (id) on delete cascade,
  not_applicable       boolean not null default false,
  note                 text,
  updated_by           text,
  updated_at           timestamptz not null default now(),
  primary key (section_id, assessing_unit_name)
);
create index assessment_section_na_assessment_idx on public.assessment_section_na (assessment_id);
comment on table public.assessment_section_na is
  '整組不適用（Q157）：自評表一張卡片（第 1 層章節）× 自評單位；勾了那個單位在這張卡片裡的控制要點都記為不適用，只填一段說明。';

-- 一張卡片的開頭：第 1 層章節，或自評表的第一個章節（畫面一律把它當卡片開頭，src/domain/outline.ts）。
create function public.is_card_head(p_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select s.level = 1 or not exists (
      select 1 from public.assessment_section e where e.assessment_id = s.assessment_id and e.position < s.position)
    from public.assessment_section s
    where s.id = p_section_id
  ), false)
$$;
comment on function public.is_card_head(uuid) is '這個自評表章節是不是一張卡片的開頭（第 1 層，或第一個章節）。';
revoke execute on function public.is_card_head(uuid) from public, anon, authenticated;

-- 只能掛在同一張自評表的卡片開頭，而且卡片裡（含分段）要有這個自評單位的控制要點：沒有題目的單位勾了，送出時會要它
-- 補一段畫面上沒有地方填的說明。
create function public.check_section_na()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_card_head(new.section_id) or not exists (
    select 1
    from public.assessment_section h
    join public.assessment_section s on s.assessment_id = h.assessment_id and s.position >= h.position
    join public.assessment_control_point cp on cp.section_id = s.id
    join public.assessment_control_point_unit u
      on u.control_point_id = cp.id and u.assessing_unit_name = new.assessing_unit_name
    where h.id = new.section_id and h.assessment_id = new.assessment_id
      and not exists (
        select 1 from public.assessment_section m
        where m.assessment_id = h.assessment_id and m.level = 1 and m.position > h.position and m.position <= s.position)
  ) then
    raise exception '整組不適用只能勾在自評表的卡片（第 1 層章節）上，卡片裡要有這個自評單位的控制要點' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke execute on function public.check_section_na() from public, anon, authenticated;

-- 這一題的這個自評單位，是不是落在它勾了整組不適用的卡片裡：從題目所在的章節往前找到卡片開頭（中間沒有別的第 1 層章節）。
create function public.is_section_not_applicable(p_control_point_id uuid, p_unit_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.assessment_control_point cp
    join public.assessment_section s on s.id = cp.section_id
    join public.assessment_section_na n
      on n.assessment_id = cp.assessment_id and n.assessing_unit_name = p_unit_name and n.not_applicable
    join public.assessment_section h on h.id = n.section_id
    where cp.id = p_control_point_id
      and h.position <= s.position
      and not exists (
        select 1 from public.assessment_section m
        where m.assessment_id = cp.assessment_id and m.level = 1 and m.position > h.position and m.position <= s.position)
  )
$$;
comment on function public.is_section_not_applicable(uuid, text) is
  '整組不適用的唯一定義（Q157）：這個自評單位勾了這一題所在卡片的整組不適用。勾了就算已答，逐題規則略過。';
revoke execute on function public.is_section_not_applicable(uuid, text) from public, anon, authenticated;

create trigger assessment_section_na_check
  before insert or update on public.assessment_section_na
  for each row execute function public.check_section_na();
create trigger assessment_section_na_stamp
  before insert or update on public.assessment_section_na
  for each row execute function public.stamp_writer();
create trigger assessment_section_na_guard
  before insert or update or delete on public.assessment_section_na
  for each row execute function public.guard_assessment_write();

alter table public.assessment_section_na enable row level security;
-- 看得到那個單位答案的人才看得到（和答案同一個可見集合，20261115000000）；寫入和答案相同（20261223000000）。
create policy assessment_section_na_select_visible on public.assessment_section_na
  for select to authenticated using (
    assessment_id in (select public.my_all_answers_assessment_ids())
    or (assessment_id, assessing_unit_name) in (select u.assessment_id, u.assessing_unit_name from public.my_visible_answer_units() u)
  );
create policy assessment_section_na_insert_editable on public.assessment_section_na
  for insert to authenticated with check (public.can_write_answer(assessment_id, assessing_unit_name));
create policy assessment_section_na_update_editable on public.assessment_section_na
  for update to authenticated
  using (public.can_write_answer(assessment_id, assessing_unit_name))
  with check (public.can_write_answer(assessment_id, assessing_unit_name));
revoke all on public.assessment_section_na from anon, authenticated;
grant select, insert, update on public.assessment_section_na to authenticated;

-- 寫入守門：同 20261223000000，整組不適用和答案一樣看 can_write_answer。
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
    if tg_table_name in ('assessment_answer', 'assessment_section_na') then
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

-- 暫存 ----------------------------------------------------------------------------------------------------

-- 多一個參數 p_section_na：[{section_id, assessing_unit_name, not_applicable, note}]。舊的三個參數照舊有預設值，部署時還
-- 開著的舊分頁照樣能暫存。其餘同 20261025000000。
drop function public.save_assessment_answers(uuid, jsonb, jsonb);
create function public.save_assessment_answers(
  p_assessment_id  uuid,
  p_answers        jsonb default '[]',
  p_conclusions    jsonb default '[]',
  p_section_na     jsonb default '[]'
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_answers      integer;
  v_conclusions  integer;
  v_section_na   integer;
begin
  insert into public.assessment_answer (control_point_id, assessing_unit_name, assessment_id, design, execution, satisfaction, improvement)
  select x.control_point_id, x.assessing_unit_name, p_assessment_id, x.design, x.execution, x.satisfaction, x.improvement
  from jsonb_to_recordset(coalesce(p_answers, '[]')) as x(
    control_point_id uuid,
    assessing_unit_name text,
    design public.design_status,
    execution public.execution_status,
    satisfaction public.satisfaction_level,
    improvement text
  )
  on conflict (control_point_id, assessing_unit_name) do update
    set design = excluded.design,
        execution = excluded.execution,
        satisfaction = excluded.satisfaction,
        improvement = excluded.improvement;
  get diagnostics v_answers = row_count;

  insert into public.assessment_conclusion (assessment_id, assessing_unit_name, conclusion, exceptions)
  select p_assessment_id, x.assessing_unit_name, x.conclusion, x.exceptions
  from jsonb_to_recordset(coalesce(p_conclusions, '[]')) as x(
    assessing_unit_name text,
    conclusion public.conclusion_kind,
    exceptions text
  )
  on conflict (assessment_id, assessing_unit_name) do update
    set conclusion = excluded.conclusion,
        exceptions = excluded.exceptions;
  get diagnostics v_conclusions = row_count;

  insert into public.assessment_section_na (section_id, assessing_unit_name, assessment_id, not_applicable, note)
  select x.section_id, x.assessing_unit_name, p_assessment_id, coalesce(x.not_applicable, false), x.note
  from jsonb_to_recordset(coalesce(p_section_na, '[]')) as x(
    section_id uuid,
    assessing_unit_name text,
    not_applicable boolean,
    note text
  )
  on conflict (section_id, assessing_unit_name) do update
    set not_applicable = excluded.not_applicable,
        note = excluded.note;
  get diagnostics v_section_na = row_count;

  return jsonb_build_object('ok', true, 'answers', v_answers, 'conclusions', v_conclusions, 'section_na', v_section_na);
end
$$;
revoke execute on function public.save_assessment_answers(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_assessment_answers(uuid, jsonb, jsonb, jsonb) to authenticated;

-- 送出與核准的檢查 ------------------------------------------------------------------------------------------

-- 同 20261223000000，整組不適用的題略過逐題規則；勾了沒填說明的卡片排在它那一章的題目前面。
create or replace function public.answer_violations(p_assessment_id uuid, p_unit_name text)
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
      and not public.is_section_not_applicable(u.control_point_id, u.assessing_unit_name)
  ),
  violations as (
    select sec.position as section_position, 0 as position, 0 as rule_order,
           jsonb_build_object('kind', 'section', 'section_id', n.section_id, 'section_position', sec.position,
                              'assessing_unit_name', n.assessing_unit_name, 'rule', 'note_required') as v
    from public.assessment_section_na n
    join public.assessment_section sec on sec.id = n.section_id
    where n.assessment_id = p_assessment_id and n.assessing_unit_name = p_unit_name
      and n.not_applicable and nullif(btrim(n.note), '') is null
    union all
    select section_position, position, 1,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'unanswered')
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
  '內部用：一個自評單位的違規清單（未作答、該填說明沒填、整組不適用沒填說明），依紙本順序；沒有違規是空值。送出與主管核准共用。';

-- 首頁的已答 a／b 題：同 20261115000000，整組不適用的題算已答。
create or replace function public.my_answer_progress(
  a                     public.assessment,
  out my_answered       integer,
  out my_question_count integer,
  out my_started        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with mine as materialized (select public.my_editable_units(a) as units)
  select
    case when cardinality(mine.units) > 0 then p.answered end,
    case when cardinality(mine.units) > 0 then p.total end,
    case when cardinality(mine.units) > 0 then p.started end
  from mine
  cross join lateral (
    select
      count(*)::int as total,
      count(*) filter (
        where public.answer_is_complete(a.template_layout, ans.design, ans.execution, ans.satisfaction)
           or public.is_section_not_applicable(u.control_point_id, u.assessing_unit_name)
      )::int as answered,
      count(*) filter (
        where ans.design is not null or ans.execution is not null or ans.satisfaction is not null
           or nullif(btrim(ans.improvement), '') is not null
      ) > 0
      or exists (
        select 1 from public.assessment_conclusion c
        where c.assessment_id = a.id and c.assessing_unit_name = any(mine.units)
      )
      or exists (
        select 1 from public.assessment_section_na n
        where n.assessment_id = a.id and n.assessing_unit_name = any(mine.units)
      ) as started
    from public.assessment_control_point_unit u
    left join public.assessment_answer ans
      on ans.control_point_id = u.control_point_id and ans.assessing_unit_name = u.assessing_unit_name
    where u.assessment_id = a.id and u.assessing_unit_name = any(mine.units)
  ) p
$$;

-- 答案修改紀錄 ---------------------------------------------------------------------------------------------

-- 整組不適用的紀錄不屬於某一題：control_point_id 空值、section_id 是那張卡片（複合外鍵有空值就不檢查，所以不必改）。
alter table public.assessment_answer_change
  alter column control_point_id drop not null,
  add column section_id uuid references public.assessment_section (id) on delete cascade,
  drop constraint assessment_answer_change_field_check,
  add constraint assessment_answer_change_field_check check (
    (control_point_id is not null and section_id is null and field in ('design', 'execution', 'satisfaction', 'improvement'))
    or (control_point_id is null and section_id is not null and field in ('not_applicable', 'note'))
  );
comment on column public.assessment_answer_change.section_id is
  '整組不適用的紀錄（Q157）：那張卡片的第 1 層章節；答案的紀錄是空值。';

-- 同 log_answer_change（20261223000000），只是比對的是整組不適用的勾選與說明。
create function public.log_section_na_change()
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
    assessment_id, section_id, assessing_unit_name, field, old_value, new_value,
    changed_by_emp_id, changed_by_name, step_id, step_position, step_name, branch_unit_name
  )
  select new.assessment_id, new.section_id, new.assessing_unit_name, c.field, c.old_value, c.new_value,
         v_emp, (select name from public.employee_ref where emp_id = v_emp),
         v_step.id, v_step.position, v_step.name, v_step.branch_unit_name
  from (values
    -- 第一次寫入時「修改前」是沒勾（false），不是空白。
    ('not_applicable', case when tg_op = 'UPDATE' then old.not_applicable else false end::text, new.not_applicable::text),
    ('note', case when tg_op = 'UPDATE' then nullif(btrim(old.note), '') end, nullif(btrim(new.note), ''))
  ) as c(field, old_value, new_value)
  where c.old_value is distinct from c.new_value;

  return null;
end
$$;
comment on function public.log_section_na_change() is
  '整組不適用寫入後記下送出後的修改（Q157）：勾選與說明的修改前後、修改人、當時輪到的關卡、時間。';
revoke execute on function public.log_section_na_change() from public, anon, authenticated;

create trigger assessment_section_na_log_change
  after insert or update on public.assessment_section_na
  for each row execute function public.log_section_na_change();
