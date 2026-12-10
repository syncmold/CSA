-- Email 通知的監控與新增的通知（Q176，接續 Q168、Q173）。
--
--   新增的通知  自評彙整（Q174）：稽核主管發出 → 董事長收到「待簽核」；董事長退回 → 發出的人收到「退回」（附原因）。
--               自評範本（Q158）：送核定 → 稽核主管收到「待核定」；退回 → 送核定的人收到「退回」（附原因）。
--               兩種都和自評表一樣停留滿 5 天催一次；自己送給自己的不寄。
--               截止日提醒：自評表截止日前 5 天起，還輪到、尚未處理的簽核人各收一封，每一關每個人只寄這一次；
--               提醒日當天或之後才輪到的人不寄（他剛收到輪到／退回的信）。過了截止日不寄。
--   一封信的對象  mail_outbox 一列對一個對象：自評表的關卡（assessment_id＋step_id）、自評彙整（summary_id）或範本版本
--               （tpl_version_id）；測試信沒有對象。mail_waiting 說那個對象現在還在不在等這個收件人。
--   監控        寄信程式每次執行完記下時間與停下來的原因（mail_health，mail_ran）；系統維護員在「Email 通知」頁看
--               寄信程式有沒有在跑、授權是否有效、用戶端密碼到期日、失敗件數（mail_health_state），寄送紀錄（mail_log），
--               失敗的信重寄（mail_resend）。這些只回給系統維護員；表本身只給 service_role。
--   換版        舊版寄信程式（資料庫已更新、寄信程式還沒更新的那一小段時間）呼叫 mail_claim 不帶 p_all，只拿得到它看得懂的
--               信（自評表的輪到、退回、催辦與測試信）；新版帶 p_all = true。

alter table public.mail_outbox
  add column summary_id      uuid references public.plant_summary (id) on delete cascade,
  add column tpl_version_id  uuid references public.tpl_version (id) on delete cascade,
  -- 造成這封信的人（發出、退回、送核定的人），信裡寫他的姓名；自評表的信不記。
  add column actor_emp_id    text;

-- 原本的兩條「測試信才沒有關卡／自評表」換成「每封信剛好一個對象」。
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.mail_outbox'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%step_id IS NULL%' or pg_get_constraintdef(oid) like '%assessment_id IS NULL%')
  loop
    execute format('alter table public.mail_outbox drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.mail_outbox
  add constraint mail_outbox_subject check (
    (assessment_id is null) = (step_id is null)
    and num_nonnulls(step_id, summary_id, tpl_version_id) = case when kind = 'test' then 0 else 1 end
  ),
  add constraint mail_outbox_deadline_step check (kind <> 'deadline' or step_id is not null);
comment on table public.mail_outbox is
  '通知信的待寄清單兼寄送紀錄（Q168、Q176）：一封一列，只記工號不記 Email；對象是自評表的關卡、自評彙整或範本版本其中一個。';

-- 一次抵達只排一封輪到／退回信、一封催辦信；截止日提醒每一關每個人一封。
drop index public.mail_outbox_once;
create unique index mail_outbox_once on public.mail_outbox (step_id, recipient_emp_id, arrived_at, (kind = 'reminder'), (kind = 'deadline'))
  where step_id is not null;
create unique index mail_outbox_summary_once on public.mail_outbox (summary_id, recipient_emp_id, arrived_at, (kind = 'reminder'))
  where summary_id is not null;
create unique index mail_outbox_tpl_once on public.mail_outbox (tpl_version_id, recipient_emp_id, arrived_at, (kind = 'reminder'))
  where tpl_version_id is not null;
create index mail_outbox_created on public.mail_outbox (created_at desc);

-- 那個對象現在還在不在等這個收件人 -----------------------------------------------------------------------------------

create function public.mail_waiting(o public.mail_outbox)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    -- 自評表的關卡：還輪到這個人；截止日提醒另外要還沒過截止日（過了就不寄、也不用重寄）。
    when o.step_id is not null then public.mail_still_waiting(o.step_id, o.recipient_emp_id) and (
      o.kind <> 'deadline' or exists (
        select 1 from public.assessment a join public.annual_cycle c on c.id = a.cycle_id
        where a.id = o.assessment_id and (now() at time zone 'Asia/Taipei')::date <= c.due_date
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
comment on function public.mail_waiting(public.mail_outbox) is
  '這封信的對象（關卡、自評彙整、範本版本）現在是不是還在等這個收件人（截止日提醒：而且還沒過截止日）；寄出前、排催辦與重寄共用。'
  '測試信一律 false。Q176。';
revoke execute on function public.mail_waiting(public.mail_outbox) from public, anon, authenticated;
grant execute on function public.mail_waiting(public.mail_outbox) to service_role;

-- 這封信講的那一次抵達之後，同一個對象是不是又有新的輪到／退回（那就以新的為準：舊的不催、失敗了也不用重寄）。
create function public.mail_superseded(o public.mail_outbox)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.mail_outbox later
    where later.kind in ('turn', 'returned') and later.arrived_at > o.arrived_at
      and (later.step_id = o.step_id or later.summary_id = o.summary_id or later.tpl_version_id = o.tpl_version_id)
  )
$$;
comment on function public.mail_superseded(public.mail_outbox) is
  '這封信講的那一次抵達之後，同一個對象又有新的輪到／退回信：催辦只催最近一次，失敗的信也只有最近一次的才要人處理。Q176。';
revoke execute on function public.mail_superseded(public.mail_outbox) from public, anon, authenticated;
grant execute on function public.mail_superseded(public.mail_outbox) to service_role;

-- 寄失敗、而且還要人處理的信：對方還在等，之後也沒有新的信取代它。失敗件數、能不能重寄都看它。
create function public.mail_needs_resend(o public.mail_outbox)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select o.status = 'failed' and public.mail_waiting(o) and not public.mail_superseded(o)
$$;
comment on function public.mail_needs_resend(public.mail_outbox) is
  '這封信寄失敗、對方還在等、之後也沒有新的信取代它：算進失敗件數、可以重寄。Q176。';
revoke execute on function public.mail_needs_resend(public.mail_outbox) from public, anon, authenticated;
grant execute on function public.mail_needs_resend(public.mail_outbox) to service_role;

-- 排信：自評彙整 ----------------------------------------------------------------------------------------------------

create function public.mail_enqueue_on_summary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_to text;
begin
  if new.action = 'approve' or not exists (select 1 from public.mail_auth) then
    return new; -- 核准不通知；還沒上線不排（Q168 (6)）
  end if;
  if new.action = 'issue' then
    select s.chair_emp_id into v_to from public.plant_summary s where s.id = new.summary_id;
  else
    -- 這一筆退回之前，最近一次發出的人。
    select g.signer_emp_id into v_to from public.plant_summary_signoff g
    where g.summary_id = new.summary_id and g.action = 'issue' and g.serial_no < new.serial_no
    order by g.serial_no desc limit 1;
  end if;
  -- 自己發給自己、自己退給自己的不寄；管理員帳號不是員工（OMS 查不到它的 Email），也不寄。
  if v_to is null or v_to = new.signer_emp_id or not exists (select 1 from public.employee_ref e where e.emp_id = v_to) then
    return new;
  end if;
  insert into public.mail_outbox (kind, summary_id, recipient_emp_id, actor_emp_id, return_comment)
  values (
    case when new.action = 'issue' then 'turn' else 'returned' end::public.mail_kind,
    new.summary_id, v_to, new.signer_emp_id, case when new.action = 'return' then new.comment end
  )
  on conflict do nothing;
  return new;
end
$$;
comment on function public.mail_enqueue_on_summary() is
  '觸發器：自評彙整發出就排一封待簽核的信給董事長，被退回就排一封退回信（附原因）給發出的人；授權之前不排。Q176。';
revoke execute on function public.mail_enqueue_on_summary() from public, anon, authenticated;

create trigger plant_summary_signoff_mail
  after insert on public.plant_summary_signoff
  for each row execute function public.mail_enqueue_on_summary();

-- 排信：範本核定 ----------------------------------------------------------------------------------------------------

create function public.mail_enqueue_on_tpl_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_version uuid;
  v_to      text;
begin
  if new.kind not in ('submitted', 'rejected') or not exists (select 1 from public.mail_auth) then
    return new;
  end if;
  select v.id into v_version from public.tpl_version v where v.template_id = new.template_id and v.no = new.version_no;
  if v_version is null then
    return new;
  end if;
  if new.kind = 'submitted' then
    -- 給還在名單上的稽核主管；送核定的人自己就是稽核主管時不寄。
    insert into public.mail_outbox (kind, tpl_version_id, recipient_emp_id, actor_emp_id)
    select 'turn', v_version, e.emp_id, new."by"
    from public.employee_ref e
    where e.audit_role = 'audit_admin' and e.emp_id is distinct from new."by"
      and exists (select 1 from public.access_allowlist l where l.emp_id = e.emp_id)
    on conflict do nothing;
    return new;
  end if;
  -- 這一筆退回之前，最近一次送核定的人（管理員帳號不是員工，不寄）。
  select ev."by" into v_to from public.tpl_event ev
  where ev.template_id = new.template_id and ev.version_no = new.version_no and ev.kind = 'submitted' and ev.id < new.id
  order by ev.id desc limit 1;
  if v_to is null or v_to is not distinct from new."by" or not exists (select 1 from public.employee_ref e where e.emp_id = v_to) then
    return new;
  end if;
  insert into public.mail_outbox (kind, tpl_version_id, recipient_emp_id, actor_emp_id, return_comment)
  values ('returned', v_version, v_to, new."by", new.reason)
  on conflict do nothing;
  return new;
end
$$;
comment on function public.mail_enqueue_on_tpl_event() is
  '觸發器：範本版本送核定就排一封待核定的信給稽核主管，被退回就排一封退回信（附原因）給送核定的人；授權之前不排。Q176。';
revoke execute on function public.mail_enqueue_on_tpl_event() from public, anon, authenticated;

create trigger tpl_event_mail
  after insert on public.tpl_event
  for each row execute function public.mail_enqueue_on_tpl_event();

-- 截止日提醒 --------------------------------------------------------------------------------------------------------

create function public.mail_enqueue_deadlines(p_days integer default 5)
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
  select 'deadline', a.id, s.id, s.signer_emp_id, (c.due_date - p_days)::timestamp at time zone 'Asia/Taipei'
  from public.assessment a
  join public.annual_cycle c on c.id = a.cycle_id
  join public.assessment_step s on s.assessment_id = a.id
  where a.status = 'in_progress' and s.state = 'current' and s.signer_emp_id is not null
    and v_today between c.due_date - p_days and c.due_date
    -- 提醒日當天或之後才輪到的人剛收到輪到／退回的信，不再寄。
    and not exists (
      select 1 from public.mail_outbox o
      where o.step_id = s.id and o.recipient_emp_id = s.signer_emp_id and o.kind in ('turn', 'returned')
        and (o.arrived_at at time zone 'Asia/Taipei')::date >= c.due_date - p_days
    )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
comment on function public.mail_enqueue_deadlines(integer) is
  '補排截止日提醒：截止日前 p_days（預設 5）天起到截止日，還輪到、尚未處理的簽核人各一封，每一關每個人只排一次；'
  '提醒日當天或之後才輪到的不排。Q176。';
revoke execute on function public.mail_enqueue_deadlines(integer) from public, anon, authenticated;
grant execute on function public.mail_enqueue_deadlines(integer) to service_role;

-- 催辦改成三種對象共用，並順便補排截止日提醒（寄信程式每次執行只叫這一個；set_mail_switch 打開前也叫它，讓關閉期間
-- 該寄的一併記成不寄）。
create or replace function public.mail_enqueue_reminders(p_days integer default 5)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.mail_outbox (kind, assessment_id, step_id, summary_id, tpl_version_id, recipient_emp_id, arrived_at, actor_emp_id)
  select 'reminder', o.assessment_id, o.step_id, o.summary_id, o.tpl_version_id, o.recipient_emp_id, o.arrived_at, o.actor_emp_id
  from public.mail_outbox o
  where o.kind in ('turn', 'returned')
    and (now() at time zone 'Asia/Taipei')::date - (o.arrived_at at time zone 'Asia/Taipei')::date >= p_days
    and public.mail_waiting(o)
    and not public.mail_superseded(o)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count + public.mail_enqueue_deadlines();
end
$$;
comment on function public.mail_enqueue_reminders(integer) is
  '補排催辦信與截止日提醒。催辦：同一次抵達的停留天數（台北時間的日曆天數）滿 p_days（預設 5 天）、對象還在等同一個人，就排一封；'
  '每次抵達只催一次，自評表、自評彙整、範本核定共用。截止日提醒見 mail_enqueue_deadlines。Q168、Q176。';

-- 認領：多回傳是哪一種對象與它的內容 ---------------------------------------------------------------------------------

drop function public.mail_claim(integer, interval);
create function public.mail_claim(p_limit integer default 25, p_hold interval default interval '10 minutes', p_all boolean default false)
returns table (
  id                  uuid,
  kind                public.mail_kind,
  recipient_emp_id    text,
  recipient_name      text,
  attempts            integer,
  still_waiting       boolean,
  assessment_id       uuid,
  year                integer,
  due_date            date,
  factory_code        text,
  plant_name          text,
  template_code       text,
  template_name       text,
  step_name           text,
  return_comment      text,
  arrived_at          timestamptz,
  flow                text,
  all_plants          boolean,
  conclusion          text,
  tpl_template_id     uuid,
  version_no          integer,
  category_component  text,
  category_cycle      text,
  actor_name          text,
  after_return        boolean
)
language sql
volatile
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
         o.assessment_id, coalesce(c.year, sc.year), c.due_date, coalesce(p.factory_code, sp.factory_code), coalesce(p.name, sp.name),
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
comment on function public.mail_claim(integer, interval, boolean) is
  '寄信程式認領待寄的信（測試信先，其他最舊的先，最多 p_limit 封；p_hold 內認領過的不給）與內文要的資料；flow 是對象的種類'
  '（assessment／summary／template），still_waiting 是 false 的不寄。p_all 不是 true 時只給舊版寄信程式看得懂的'
  '（自評表的輪到、退回、催辦與測試信）。Q168、Q176。';
revoke execute on function public.mail_claim(integer, interval, boolean) from public, anon, authenticated;
grant execute on function public.mail_claim(integer, interval, boolean) to service_role;

-- 監控 --------------------------------------------------------------------------------------------------------------

create table public.mail_health (
  id                 integer primary key default 1 check (id = 1),
  -- 寄信程式最後一次執行完的時間，與那一次停下來的原因（沒有就是 null）。
  ran_at             timestamptz,
  problem            text,
  -- 用戶端密碼的到期日：部署指令的 mail 步驟從設定檔抄過來。
  secret_expires_on  date
);
comment on table public.mail_health is 'Email 通知的監控（Q176）：寄信程式最後一次執行、用戶端密碼到期日。只給 service_role。';
alter table public.mail_health enable row level security;
revoke all on table public.mail_health from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_health to service_role;

create function public.mail_ran(p_problem text default null)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.mail_health (id, ran_at, problem) values (1, now(), p_problem)
  on conflict (id) do update set ran_at = excluded.ran_at, problem = excluded.problem
$$;
comment on function public.mail_ran(text) is '寄信程式每次執行完叫一次：記下時間與停下來的原因。Q176。';
revoke execute on function public.mail_ran(text) from public, anon, authenticated;
grant execute on function public.mail_ran(text) to service_role;

-- 給「Email 通知」頁與側欄的提醒；不是系統維護員就沒有列。
create function public.mail_health_state()
returns table (
  launched           boolean,
  auth_ok            boolean,
  auth_failed_at     timestamptz,
  ran_at             timestamptz,
  stalled            boolean,
  secret_expires_on  date,
  secret_days_left   integer,
  failed             integer,
  pending            integer
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id is not null,
         a.id is not null and (a.last_error_at is null or a.last_error_at <= coalesce(a.refreshed_at, '-infinity')),
         case when a.last_error_at > coalesce(a.refreshed_at, '-infinity') then a.last_error_at end,
         h.ran_at,
         a.id is not null and (h.ran_at is null or h.ran_at < now() - interval '10 minutes'),
         h.secret_expires_on,
         h.secret_expires_on - (now() at time zone 'Asia/Taipei')::date,
         (select count(*)::integer from public.mail_outbox o where o.status = 'failed' and public.mail_needs_resend(o)),
         (select count(*)::integer from public.mail_outbox o where o.status = 'pending')
  from (select 1) one
  left join public.mail_auth a on true
  left join public.mail_health h on true
  where public.is_system_maintainer()
$$;
comment on function public.mail_health_state() is
  'Email 通知的狀態：上線了沒、授權是否有效、寄信程式最後執行與是否停擺（超過 10 分鐘沒執行）、用戶端密碼到期日、'
  '還要人處理的失敗件數（mail_needs_resend）與待寄件數；只回給系統維護員。Q176。';
revoke execute on function public.mail_health_state() from public, anon;
grant execute on function public.mail_health_state() to authenticated;

-- 寄送紀錄：一次回一包（不受 API 的列數上限影響），最新的在前。原因只回代碼，不回郵件伺服器的原文。
create function public.mail_log(p_days integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.at desc, r.id), '[]'::jsonb)
  from (
    select o.id, o.created_at as at, o.kind,
           case when o.summary_id is not null then 'summary' when o.tpl_version_id is not null then 'template'
                when o.step_id is not null then 'assessment' else 'test' end as flow,
           o.recipient_emp_id, e.name as recipient_name,
           coalesce(c.year, sc.year) as year, coalesce(p.factory_code, sp.factory_code) as factory_code, coalesce(p.name, sp.name) as plant_name,
           ps.id is not null and ps.plant_id is null as all_plants,
           coalesce(a.template_code, t.code) as template_code, coalesce(a.template_name, t.name) as template_name, v.no as version_no,
           s.name as step_name, o.status,
           case
             when o.status = 'failed' and o.last_error in ('no_email', 'no_test_address', 'unknown_kind') then o.last_error
             when o.status = 'failed' then 'rejected'
             when o.status = 'skipped' and o.last_error = 'switched_off' then 'switched_off'
             when o.status = 'skipped' then 'handled'
             when o.status = 'pending' and o.attempts > 0 then 'retrying'
           end as reason,
           public.mail_needs_resend(o) as can_resend
    from public.mail_outbox o
    left join public.employee_ref e on e.emp_id = o.recipient_emp_id
    left join public.assessment a on a.id = o.assessment_id
    left join public.annual_cycle c on c.id = a.cycle_id
    left join public.plant p on p.id = a.plant_id
    left join public.assessment_step s on s.id = o.step_id
    left join public.plant_summary ps on ps.id = o.summary_id
    left join public.annual_cycle sc on sc.id = ps.cycle_id
    left join public.plant sp on sp.id = ps.plant_id
    left join public.tpl_version v on v.id = o.tpl_version_id
    left join public.tpl_template t on t.id = v.template_id
    where public.is_system_maintainer()
      and (p_days is null or o.created_at >= now() - make_interval(days => p_days))
  ) r
$$;
comment on function public.mail_log(integer) is
  '寄送紀錄（最近 p_days 天，null＝全部），最新的在前：種類、對象、收件人（工號與姓名，沒有 Email）、狀態、原因代碼、'
  '能不能重寄；只回給系統維護員，其他人拿到空的。Q176。';
revoke execute on function public.mail_log(integer) from public, anon;
grant execute on function public.mail_log(integer) to authenticated;

create function public.mail_resend(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_system_maintainer() then
    raise exception '只有系統維護員能重寄通知信' using errcode = '42501', hint = 'maintainer_only';
  end if;
  if not public.mail_is_on() then
    raise exception '自動寄信關閉中，不能重寄' using errcode = 'P0001', hint = 'switched_off';
  end if;
  update public.mail_outbox o
  set status = 'pending', attempts = 0, last_error = null, claimed_at = null
  where o.id = p_id and public.mail_needs_resend(o);
  if not found then
    raise exception '這封信不能重寄：不是寄失敗的信，或對方已經不用處理了' using errcode = 'P0001', hint = 'not_resendable';
  end if;
end
$$;
comment on function public.mail_resend(uuid) is
  '把一封寄失敗、還要人處理的信（mail_needs_resend）放回待寄，寄信程式下一次執行時再寄；只有系統維護員能做，自動寄信關閉中不行。Q176。';
revoke execute on function public.mail_resend(uuid) from public, anon;
grant execute on function public.mail_resend(uuid) to authenticated;

comment on type public.mail_kind is '通知信的種類：輪到（待簽核、待核定）／被退回／停留滿 5 天的催辦／測試信／截止日提醒。';
