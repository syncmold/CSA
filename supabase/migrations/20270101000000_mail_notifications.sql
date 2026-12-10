-- Email 通知（Q168，#254）：輪到某一關、被退回到某一關、同一次停留滿 5 天，用稽核部部門信箱寄信給那一關的簽核人。
--
--   排信     關卡的狀態只由 refresh_assessment_steps 寫入，所以觸發器只看 assessment_step：一關變成「輪到」（state 變成
--            current），或輪到中的那一關換了簽核人，就排一封。發起、送出、核准、退回、換人都經過這裡，不必改那些函式。
--            這一關最近一次被退回之後還沒有送出或核准過，就是退回信，附退回原因（退回到空缺的關卡、之後才補人，或退回後換人，
--            新的簽核人收到的也是退回信）；其他都是輪到簽核的信。一次「抵達」＝ (關卡, 簽核人, 抵達時間)，排過就不重排。
--   上線     寄信授權（mail_auth）第一次寫入之前不排信：功能「上線」＝部門帳號授權完成（Q168 (6)），之前在等的關卡不補寄、
--            不催辦。之後授權失效或模式改成 off 時照樣排，重新授權或打開後補寄（還在等的才寄）。
--   催辦     mail_enqueue_reminders 由寄信程式每次執行時呼叫：同一次抵達的停留天數（台北時間的日曆天數，同 GLOSSARY 的
--            停留天數）滿 5 天、那一關還在等同一個人，就補一封催辦信；每次抵達只催一次，被退回或換人是新的抵達，重新起算。
--   寄出前   寄信程式用 mail_claim 認領待寄的信（同時執行的另一次拿不到同一封），一併讀內文要的資料；still_waiting 是
--            false（那一關已處理、換人或自評表結案）就不寄。認領後沒寄完的（程式中斷）過一段時間可以再被認領。
--   授權     mail_auth 一列：部門帳號同意後拿到的長期通行證（Microsoft 的 refresh token），寄信程式每次換新的寫回來。
--   權限     兩張表與這裡的函式只給 service_role（寄信程式、部署指令）；anon 與 authenticated 讀不到也呼叫不了。
--            寄送紀錄只記工號，不記 Email（Email 寄信時才向 OMS 查，不存進 CSA，Q168 (3)）。

create type public.mail_kind as enum ('turn', 'returned', 'reminder', 'test');
comment on type public.mail_kind is '通知信的種類：輪到簽核／被退回／停留滿 5 天的催辦／測試信。';

create type public.mail_status as enum ('pending', 'sent', 'failed', 'skipped');
comment on type public.mail_status is '寄送狀態：待寄／已送出（郵件伺服器收下）／失敗（重試也不行）／不寄（寄出前那一關已不在等這個人）。';

create table public.mail_outbox (
  id                uuid primary key default gen_random_uuid(),
  kind              public.mail_kind not null,
  assessment_id     uuid references public.assessment (id) on delete cascade,
  step_id           uuid references public.assessment_step (id) on delete cascade,
  recipient_emp_id  text not null,
  -- 這一次抵達的時間：輪到、退回、換人的那一刻；催辦信照抄它所催的那一次。
  arrived_at        timestamptz not null default now(),
  -- 退回信的退回原因（快照）。
  return_comment    text,
  status            public.mail_status not null default 'pending',
  attempts          integer not null default 0,
  last_error        text,
  -- 寄信程式認領的時間（mail_claim）；寄完會改狀態，暫時失敗時清掉讓下次再認領。
  claimed_at        timestamptz,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  check ((kind = 'test') = (step_id is null)),
  check ((kind = 'test') = (assessment_id is null)),
  check (kind = 'returned' or return_comment is null)
);
comment on table public.mail_outbox is '通知信的待寄清單兼寄送紀錄（Q168）：一封一列，只記工號不記 Email。';

-- 一次抵達只排一封輪到／退回信、一封催辦信。
create unique index mail_outbox_once on public.mail_outbox (step_id, recipient_emp_id, arrived_at, (kind = 'reminder'))
  where kind <> 'test';
create index mail_outbox_pending on public.mail_outbox (created_at) where status = 'pending';

create table public.mail_auth (
  id             integer primary key default 1 check (id = 1),
  refresh_token  text not null,
  -- 授權時登入的帳號（部門信箱），給人確認寄件者。
  account        text,
  -- 最後一次成功換到存取權杖（每週至少一次，Q168 (2)）。
  refreshed_at   timestamptz,
  last_error     text,
  last_error_at  timestamptz,
  authorized_at  timestamptz not null default now()
);
comment on table public.mail_auth is '寄信授權（Q168）：部門帳號同意後的長期通行證；寄信程式每次換新的寫回。只給 service_role。';

alter table public.mail_outbox enable row level security;
alter table public.mail_auth enable row level security;
revoke all on table public.mail_outbox, public.mail_auth from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_outbox, public.mail_auth to service_role;

-- 排信 -------------------------------------------------------------------------------------------------------------

create function public.mail_enqueue_on_step()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return public.assessment_signoff;
begin
  if new.state <> 'current' or new.signer_emp_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.state = 'current' and old.signer_emp_id is not distinct from new.signer_emp_id then
    return new;
  end if;
  if not exists (select 1 from public.assessment a where a.id = new.assessment_id and a.status = 'in_progress') then
    return new;
  end if;
  if not exists (select 1 from public.mail_auth) then
    return new; -- 還沒上線（Q168 (6)）
  end if;

  -- 最近一次「退回到這一關」，而且之後這一關還沒有送出或核准過。
  select g.* into v_return
  from public.assessment_signoff g
  where g.assessment_id = new.assessment_id
    and g.action = 'return'
    and g.return_to_position = new.position
  order by g.serial_no desc
  limit 1;
  if v_return.id is not null and exists (
    select 1 from public.assessment_signoff later
    where later.step_id = new.id and later.action in ('submit', 'approve') and later.serial_no > v_return.serial_no
  ) then
    v_return := null;
  end if;

  insert into public.mail_outbox (kind, assessment_id, step_id, recipient_emp_id, return_comment)
  values (
    case when v_return.id is null then 'turn' else 'returned' end::public.mail_kind,
    new.assessment_id, new.id, new.signer_emp_id, v_return.comment
  )
  on conflict do nothing;
  return new;
end
$$;
comment on function public.mail_enqueue_on_step() is
  '觸發器：一關變成輪到，或輪到中的那一關換人，就排一封通知信（被退回後還沒重新送出的是退回信）；授權之前不排。Q168。';
revoke execute on function public.mail_enqueue_on_step() from public, anon, authenticated;

create trigger assessment_step_mail
  after insert or update of state, signer_emp_id on public.assessment_step
  for each row execute function public.mail_enqueue_on_step();

-- 那一關現在是不是還在等這個人（寄出前與排催辦時共用）。
create function public.mail_still_waiting(p_step_id uuid, p_emp_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.assessment_step s
    join public.assessment a on a.id = s.assessment_id
    where s.id = p_step_id and s.state = 'current' and s.signer_emp_id = p_emp_id and a.status = 'in_progress'
  )
$$;
comment on function public.mail_still_waiting(uuid, text) is '那一關現在是不是還輪到這個人（自評表簽核中）。寄出前與排催辦共用。Q168。';
revoke execute on function public.mail_still_waiting(uuid, text) from public, anon, authenticated;
grant execute on function public.mail_still_waiting(uuid, text) to service_role;

-- 催辦：每次抵達只補一封，且只催最近一次抵達（之後又輪到或換人，前一次就不催了）。
create function public.mail_enqueue_reminders(p_days integer default 5)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.mail_outbox (kind, assessment_id, step_id, recipient_emp_id, arrived_at)
  select 'reminder', o.assessment_id, o.step_id, o.recipient_emp_id, o.arrived_at
  from public.mail_outbox o
  where o.kind in ('turn', 'returned')
    and (now() at time zone 'Asia/Taipei')::date - (o.arrived_at at time zone 'Asia/Taipei')::date >= p_days
    and public.mail_still_waiting(o.step_id, o.recipient_emp_id)
    and not exists (
      select 1 from public.mail_outbox later
      where later.step_id = o.step_id and later.kind in ('turn', 'returned') and later.arrived_at > o.arrived_at
    )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
comment on function public.mail_enqueue_reminders(integer) is
  '補排催辦信：同一次抵達的停留天數（台北時間的日曆天數）滿 p_days（預設 5 天）、那一關還在等同一個人，就排一封；每次抵達只催一次。Q168。';
revoke execute on function public.mail_enqueue_reminders(integer) from public, anon, authenticated;
grant execute on function public.mail_enqueue_reminders(integer) to service_role;

-- 寄信程式認領待寄的信（測試信先，其他最舊的先），回傳內文要的資料。p_hold 內認領過的不再給（另一次執行正在寄）。
create function public.mail_claim(p_limit integer default 25, p_hold interval default interval '10 minutes')
returns table (
  id               uuid,
  kind             public.mail_kind,
  recipient_emp_id text,
  recipient_name   text,
  attempts         integer,
  still_waiting    boolean,
  assessment_id    uuid,
  year             integer,
  due_date         date,
  factory_code     text,
  plant_name       text,
  template_code    text,
  template_name    text,
  step_name        text,
  return_comment   text,
  arrived_at       timestamptz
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
    order by o.kind = 'test' desc, o.created_at, o.id
    limit greatest(p_limit, 0)
    for update skip locked
  ),
  claimed as (
    update public.mail_outbox o set claimed_at = now()
    from picked where o.id = picked.id
    returning o.*
  )
  select o.id, o.kind, o.recipient_emp_id, e.name, o.attempts,
         o.kind = 'test' or public.mail_still_waiting(o.step_id, o.recipient_emp_id),
         o.assessment_id, c.year, c.due_date, p.factory_code, p.name, a.template_code, a.template_name, s.name,
         o.return_comment, o.arrived_at
  from claimed o
  left join public.employee_ref e on e.emp_id = o.recipient_emp_id
  left join public.assessment a on a.id = o.assessment_id
  left join public.annual_cycle c on c.id = a.cycle_id
  left join public.plant p on p.id = a.plant_id
  left join public.assessment_step s on s.id = o.step_id
  order by o.created_at, o.id
$$;
comment on function public.mail_claim(integer, interval) is
  '寄信程式認領待寄的信（測試信先，其他最舊的先，最多 p_limit 封；p_hold 內認領過的不給）與內文要的資料；still_waiting 是 false 的不寄。Q168。';
revoke execute on function public.mail_claim(integer, interval) from public, anon, authenticated;
grant execute on function public.mail_claim(integer, interval) to service_role;
