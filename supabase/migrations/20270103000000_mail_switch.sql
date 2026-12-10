-- 自動寄信的開關（Q173，接續 Q168）：系統維護員在「Email 通知」頁關掉後，輪到、退回、催辦的通知信都不寄，簽核照常；
-- 測試階段不想一直寄信時用。和部署設定的寄信模式（off／redirect／live）無關：那個決定寄給誰，這個決定寄不寄。
--
--   關閉期間  照樣排進 mail_outbox，但一排進去就是「不寄」（skipped，last_error = switched_off），重新開啟後不補寄；
--             關閉那一刻還在待寄的也一樣。留著列是為了催辦：重新開啟後才滿 5 天的關卡照樣催（mail_enqueue_reminders 看的是
--             輪到／退回信的抵達時間，不看寄了沒有）；關閉期間就滿 5 天的，催辦信也已經記成不寄，不會一打開就寄出一堆。
--   測試信    部署指令的 mail-test 不受影響：它是用來確認寄信設定的。
--   權限      開關只有系統維護員能讀、能改（is_system_maintainer，含管理員帳號），走這裡的兩個函式；表本身誰都讀不到。

create table public.mail_switch (
  id                 integer primary key default 1 check (id = 1),
  enabled            boolean not null,
  changed_by_emp_id  text not null,
  changed_at         timestamptz not null default now()
);
comment on table public.mail_switch is '自動寄信的開關與最後一次是誰改的（Q173）。沒有列＝從沒改過＝開啟。';

alter table public.mail_switch enable row level security;
revoke all on table public.mail_switch from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_switch to service_role;

create function public.mail_is_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select enabled from public.mail_switch), true)
$$;
comment on function public.mail_is_on() is '自動寄信開著嗎？沒改過就是開著。Q173。';
revoke execute on function public.mail_is_on() from public, anon, authenticated;

-- 關閉時排進來的信（輪到、退回、催辦）直接記成不寄。
create function public.mail_skip_when_off()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'test' and new.status = 'pending' and not public.mail_is_on() then
    new.status := 'skipped';
    new.last_error := 'switched_off';
  end if;
  return new;
end
$$;
comment on function public.mail_skip_when_off() is '觸發器：自動寄信關著時，排進來的信直接記成不寄，重新開啟後不補寄。Q173。';
revoke execute on function public.mail_skip_when_off() from public, anon, authenticated;

create trigger mail_outbox_switch
  before insert on public.mail_outbox
  for each row execute function public.mail_skip_when_off();

-- 給「Email 通知」頁與側欄的「已關閉」；不是系統維護員就沒有列。
create function public.mail_switch_state()
returns table (enabled boolean, changed_by_emp_id text, changed_by_name text, changed_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select public.mail_is_on(), m.changed_by_emp_id, e.name, m.changed_at
  from (select 1) one
  left join public.mail_switch m on true
  left join public.employee_ref e on e.emp_id = m.changed_by_emp_id
  where public.is_system_maintainer()
$$;
comment on function public.mail_switch_state() is '自動寄信開著嗎、最後一次誰在什麼時候改的（沒改過是 null）；只回給系統維護員。Q173。';
revoke execute on function public.mail_switch_state() from public, anon;
grant execute on function public.mail_switch_state() to authenticated;

create function public.set_mail_switch(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_system_maintainer() then
    raise exception '只有系統維護員能開關自動寄信' using errcode = '42501', hint = 'maintainer_only';
  end if;
  if p_enabled is null then
    raise exception '要指定開啟或關閉' using errcode = '22004';
  end if;
  -- 等還沒 commit 的發起與簽核排完信再往下，免得它們的信沒被下面記成不寄、關掉後才寄出去；之後的等這裡做完，看到新的開關。
  -- 兩個人同時按也在這裡排隊，後到的看前一個的結果。
  lock table public.mail_outbox in share row exclusive mode;
  if p_enabled = public.mail_is_on() then
    return; -- 已經是這樣，不改「最後變更」
  end if;
  if p_enabled then
    -- 關閉期間已經滿 5 天的催辦，趁還關著記成不寄（寄信程式沒在跑時才會有剩）。
    perform public.mail_enqueue_reminders();
  else
    update public.mail_outbox set status = 'skipped', last_error = 'switched_off'
    where status = 'pending' and kind <> 'test';
  end if;
  insert into public.mail_switch (id, enabled, changed_by_emp_id)
  values (1, p_enabled, public.current_emp_id())
  on conflict (id) do update
    set enabled = excluded.enabled, changed_by_emp_id = excluded.changed_by_emp_id, changed_at = now();
end
$$;
comment on function public.set_mail_switch(boolean) is '開啟或關閉自動寄信，只有系統維護員能做；關閉時還在待寄的信一併記成不寄。Q173。';
revoke execute on function public.set_mail_switch(boolean) from public, anon;
grant execute on function public.set_mail_switch(boolean) to authenticated;

comment on type public.mail_status is '寄送狀態：待寄／已送出（郵件伺服器收下）／失敗（重試也不行）／不寄（寄出前那一關已不在等這個人，或自動寄信關著）。';
