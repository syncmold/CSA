-- 使用紀錄（Q163、Q178，#249）：登入（成功與失敗）、進入的頁面、畫面上的錯誤，以及每 5 分鐘一次的在線報到。
-- 給「系統監控」頁的「使用紀錄」頁籤看流量、錯誤與可疑活動；只有系統維護員拿得到，資料表只給 service_role。
-- 登入由換證服務寫入（service_role）；頁面、錯誤與報到由前端呼叫 usage_track，工號取自 token、IP 取自請求標頭。
-- 保留 180 天：每次記登入時順手清掉更舊的，不另設排程（本機沒有 pg_cron 也一樣）。
-- 寄信失敗、寄信程式停擺不記在這裡，那些在 mail_outbox、mail_health（Q176）。

create table public.usage_event (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  -- login：換到 CSA 憑證；login_failed：換證被擋或失敗；page：進入一頁；error：畫面上的錯誤。
  kind         text not null check (kind in ('login', 'login_failed', 'page', 'error')),
  -- 失敗的登入可能不知道是誰（OMS 憑證無效）。
  emp_id       text,
  -- 路由樣式（/assessments/:id），不含查詢字串；登入沒有。
  page         text,
  -- 登入失敗：換證回的代碼（not_authorized…）；錯誤：種類（crash、chunk、export、資料庫的 SQLSTATE 或 PGRST 代碼）。
  code         text,
  message      text,
  -- 續期（分頁開著，每小時換一次憑證）也走換證；登入紀錄預設不列成功的續期。
  renewal      boolean not null default false,
  ip           text,
  user_agent   text,
  -- 前端版本（部署的 commit）；登入沒有。
  app_version  text
);
comment on table public.usage_event is '使用紀錄的事件：登入、進入頁面、畫面上的錯誤（Q163）。保留 180 天。只給 service_role，畫面走 usage_* 函式。';
create index usage_event_at on public.usage_event (at);
create index usage_event_kind_at on public.usage_event (kind, at);
create index usage_event_emp_at on public.usage_event (emp_id, at);
alter table public.usage_event enable row level security;
revoke all on table public.usage_event from public, anon, authenticated;
grant select, insert, update, delete on table public.usage_event to service_role;

create table public.usage_presence (
  -- 5 分鐘一格的起點。
  bucket  timestamptz not null,
  emp_id  text not null,
  primary key (bucket, emp_id)
);
comment on table public.usage_presence is '在線報到（Q163）：誰在哪個 5 分鐘時段開著 CSA（分頁在前景），同一時段一人一列。保留 180 天。只給 service_role。';
alter table public.usage_presence enable row level security;
revoke all on table public.usage_presence from public, anon, authenticated;
grant select, insert, update, delete on table public.usage_presence to service_role;

-- 門檻集中在這裡（Q163 (4)，暫定）。
create function public.usage_rule(p_name text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case p_name
    when 'keep_days' then 180
    -- 同一 IP 在 ip_fail_minutes 分鐘內登入失敗 ip_fail_count 次以上：嚴重。
    when 'ip_fail_count' then 10
    when 'ip_fail_minutes' then 10
    -- 沒被放行的同一工號一天內嘗試登入這麼多次以上：注意。
    when 'refused_count' then 5
    -- 同一人在 denied_minutes 分鐘內被資料庫拒絕寫入 denied_count 次以上：注意。
    when 'denied_count' then 10
    when 'denied_minutes' then 5
    -- 非上班時段：台北時間 night_from 點到 night_to 點之前登入：資訊。
    when 'night_from' then 22
    when 'night_to' then 6
    -- 最近 60 分鐘的錯誤達到這個數字算「錯誤暴增」。
    when 'surge_count' then 20
    -- 同一人 10 分鐘內最多收這麼多筆事件，超過的丟掉（防灌爆）。
    when 'flood_count' then 200
    -- 同一 IP 10 分鐘內的登入失敗最多記這麼多筆（換證不必登入就能打，防灌爆；到這裡早就標成嚴重了）。
    when 'login_flood_count' then 100
  end
$$;
comment on function public.usage_rule(text) is '使用紀錄的門檻（保留天數、可疑活動四條規則、錯誤暴增、防灌爆），都是暫定值。Q163。';
revoke execute on function public.usage_rule(text) from public, anon, authenticated;
grant execute on function public.usage_rule(text) to service_role;

create function public.usage_bucket(p_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  select date_bin(interval '5 minutes', p_at, timestamptz '2000-01-01 00:00:00+00')
$$;
revoke execute on function public.usage_bucket(timestamptz) from public, anon, authenticated;
grant execute on function public.usage_bucket(timestamptz) to service_role;

-- 請求的標頭（PostgREST 放在 request.headers）；沒有就是 null。
create function public.usage_request_header(p_name text)
returns text
language sql
stable
set search_path = public
as $$
  select nullif(left(trim(nullif(current_setting('request.headers', true), '')::json ->> p_name), 300), '')
$$;
revoke execute on function public.usage_request_header(text) from public, anon, authenticated;
grant execute on function public.usage_request_header(text) to service_role;

-- 請求的來源 IP。x-forwarded-for 的第一段是呼叫端自己能填的，所以先看閘道自己寫的標頭（cf-connecting-ip、x-real-ip），
-- 都沒有（本機）才退回 x-forwarded-for。換證服務（exchange/web.ts）照同樣的順序。
create function public.usage_request_ip()
returns text
language sql
stable
set search_path = public
as $$
  select nullif(left(trim(coalesce(
    public.usage_request_header('cf-connecting-ip'),
    public.usage_request_header('x-real-ip'),
    split_part(public.usage_request_header('x-forwarded-for'), ',', 1))), 60), '')
$$;
revoke execute on function public.usage_request_ip() from public, anon, authenticated;
grant execute on function public.usage_request_ip() to service_role;

-- 換證服務每次換證記一筆；順手清掉超過保留天數的紀錄。
create function public.usage_record_login(
  p_ok boolean, p_reason text default null, p_emp_id text default null, p_renewal boolean default false,
  p_ip text default null, p_user_agent text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  keep interval := make_interval(days => public.usage_rule('keep_days'));
  from_ip text := nullif(left(trim(split_part(p_ip, ',', 1)), 60), '');
begin
  -- 換證不必登入就能打：同一來源的失敗記到上限就不再記，資料表不會被灌爆。
  if not p_ok and (
    select count(*) from public.usage_event e
    where e.kind = 'login_failed' and e.ip is not distinct from from_ip and e.at > now() - interval '10 minutes'
  ) >= public.usage_rule('login_flood_count') then
    return;
  end if;
  insert into public.usage_event (kind, emp_id, code, renewal, ip, user_agent)
  values (
    case when p_ok then 'login' else 'login_failed' end,
    nullif(left(trim(p_emp_id), 40), ''),
    case when p_ok then null else nullif(left(trim(p_reason), 40), '') end,
    coalesce(p_renewal, false),
    from_ip,
    nullif(left(trim(p_user_agent), 300), '')
  );
  delete from public.usage_event where at < now() - keep;
  delete from public.usage_presence where bucket < now() - keep;
end
$$;
comment on function public.usage_record_login(boolean, text, text, boolean, text, text) is
  '換證服務記一次登入（成功或失敗，失敗帶換證的代碼；同一 IP 的失敗 10 分鐘內最多記 100 筆），並清掉超過 180 天的使用紀錄；只給 service_role。Q163。';
revoke execute on function public.usage_record_login(boolean, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.usage_record_login(boolean, text, text, boolean, text, text) to service_role;

-- 前端記一筆：page（進入一頁）、error（畫面上的錯誤）、beat（只報到）。三種都算一次在線報到。
-- 工號取自 token，IP 與瀏覽器取自請求標頭；不認得的種類、沒登入、灌太多都安靜地不記，絕不讓使用者的操作失敗。
create function public.usage_track(
  p_kind text, p_page text default null, p_code text default null, p_message text default null, p_app_version text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me text := public.current_emp_id();
begin
  if me is null or p_kind is null or p_kind not in ('page', 'error', 'beat') then
    return;
  end if;
  insert into public.usage_presence (bucket, emp_id) values (public.usage_bucket(now()), me) on conflict do nothing;
  if p_kind = 'beat' then
    return;
  end if;
  if (select count(*) from public.usage_event e where e.emp_id = me and e.at > now() - interval '10 minutes') >= public.usage_rule('flood_count') then
    return;
  end if;
  insert into public.usage_event (kind, emp_id, page, code, message, ip, user_agent, app_version)
  values (
    p_kind, me,
    nullif(left(trim(p_page), 120), ''),
    case when p_kind = 'error' then coalesce(nullif(left(trim(p_code), 40), ''), 'crash') end,
    case when p_kind = 'error' then nullif(left(trim(p_message), 300), '') end,
    public.usage_request_ip(),
    public.usage_request_header('user-agent'),
    nullif(left(trim(p_app_version), 40), '')
  );
end
$$;
comment on function public.usage_track(text, text, text, text, text) is
  '前端記一筆使用紀錄（進入頁面、畫面上的錯誤、在線報到）：工號取自登入憑證、IP 與瀏覽器取自請求；記不了就安靜略過。Q163。';
revoke execute on function public.usage_track(text, text, text, text, text) from public, anon;
grant execute on function public.usage_track(text, text, text, text, text) to authenticated;

-- 規則 1 的來源：哪個 IP 在哪一天（台北時間）曾在短時間內大量登入失敗。OMS 連不上、換證自己出錯不算：那是我們這邊的問題，
-- 同一個辦公室出口 IP 的人一起失敗不是攻擊。
create function public.usage_hot_ips(p_since timestamptz)
returns table (ip text, day date)
language sql
stable
security definer
set search_path = public
as $$
  select distinct f.ip, (f.at at time zone 'Asia/Taipei')::date
  from (
    select e.ip, e.at,
           count(*) over (partition by e.ip order by e.at
                          range between make_interval(mins => public.usage_rule('ip_fail_minutes')) preceding and current row) as recent
    from public.usage_event e
    where e.kind = 'login_failed' and e.ip is not null and e.at >= p_since
      and e.code is distinct from 'oms_unavailable' and e.code is distinct from 'exchange_failed'
  ) f
  where f.recent >= public.usage_rule('ip_fail_count')
$$;
revoke execute on function public.usage_hot_ips(timestamptz) from public, anon, authenticated;
grant execute on function public.usage_hot_ips(timestamptz) to service_role;

-- 可疑活動（最近 7 天），嚴重的在前。只在 usage_overview 裡用。
create function public.usage_suspicious()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with since as (select now() - interval '7 days' as at),
  hits as (
    -- 1. 同一 IP 短時間內大量登入失敗
    select 1 as rank, 'critical' as level, 'ip_failures' as rule, h.ip as ip, null::text as emp_id,
           count(*)::integer as n, count(distinct e.emp_id)::integer as people, min(e.at) as first_at, max(e.at) as last_at
    from public.usage_hot_ips((select at from since)) h
    join public.usage_event e on e.kind = 'login_failed' and e.ip = h.ip and (e.at at time zone 'Asia/Taipei')::date = h.day
      and e.code is distinct from 'oms_unavailable' and e.code is distinct from 'exchange_failed'
    group by h.ip, h.day
    union all
    -- 2. 沒被放行的人反覆嘗試登入
    select 2, 'warning', 'refused', (array_agg(e.ip order by e.at desc))[1], e.emp_id, count(*)::integer, 1, min(e.at), max(e.at)
    from public.usage_event e
    where e.kind = 'login_failed' and e.code in ('not_authorized', 'csa_not_enabled') and e.emp_id is not null and e.at >= (select at from since)
    group by e.emp_id, (e.at at time zone 'Asia/Taipei')::date
    having count(*) >= public.usage_rule('refused_count')
    union all
    -- 3. 同一人短時間內大量被資料庫拒絕：那一天被拒絕的全部算進去
    select 2, 'warning', 'denied', (array_agg(d.ip order by d.at desc))[1], d.emp_id, count(*)::integer, 1, min(d.at), max(d.at)
    from (
      select e.emp_id, e.ip, e.at, (e.at at time zone 'Asia/Taipei')::date as day,
             count(*) over (partition by e.emp_id order by e.at
                            range between make_interval(mins => public.usage_rule('denied_minutes')) preceding and current row) as recent
      from public.usage_event e
      where e.kind = 'error' and e.code = '42501' and e.emp_id is not null and e.at >= (select at from since)
    ) d
    group by d.emp_id, d.day
    having max(d.recent) >= public.usage_rule('denied_count')
    union all
    -- 4. 非上班時段登入（不含續期）
    select 3, 'info', 'night', e.ip, e.emp_id, 1, 1, e.at, e.at
    from public.usage_event e
    where e.kind = 'login' and not e.renewal and e.at >= (select at from since)
      and (extract(hour from e.at at time zone 'Asia/Taipei') >= public.usage_rule('night_from')
           or extract(hour from e.at at time zone 'Asia/Taipei') < public.usage_rule('night_to'))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'level', h.level, 'rule', h.rule, 'ip', h.ip, 'emp_id', h.emp_id, 'name', r.name,
           'n', h.n, 'people', h.people, 'first_at', h.first_at, 'last_at', h.last_at
         ) order by h.rank, h.last_at desc), '[]'::jsonb)
  from (select * from hits order by rank, last_at desc limit 200) h
  left join public.employee_ref r on r.emp_id = h.emp_id
$$;
revoke execute on function public.usage_suspicious() from public, anon, authenticated;
grant execute on function public.usage_suspicious() to service_role;

-- 「使用紀錄」頁籤的一整包：五個數字、近 30 天每日人數與錯誤、各頁統計、今天的錯誤（合併）、可疑活動、今天的登入。
-- 「今天」「每日」都照台北時間；不是系統維護員拿到 null。
create function public.usage_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  today      date := (now() at time zone 'Asia/Taipei')::date;
  day_start  timestamptz := (today::timestamp at time zone 'Asia/Taipei');
  since      timestamptz := ((today - 29)::timestamp at time zone 'Asia/Taipei');
  result     jsonb;
begin
  if not public.is_system_maintainer() then
    return null;
  end if;
  select jsonb_build_object(
    'now', now(),
    'today', today,
    'online_now', (
      select count(distinct p.emp_id) from public.usage_presence p
      where p.bucket >= public.usage_bucket(now()) - interval '5 minutes'),
    'peak_today', (
      select jsonb_build_object('n', t.n, 'at', t.bucket)
      from (select p.bucket, count(*)::integer as n from public.usage_presence p where p.bucket >= day_start
            group by p.bucket order by 2 desc, 1 limit 1) t),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'users', coalesce(u.n, 0), 'errors', coalesce(e.n, 0)) order by d.day), '[]'::jsonb)
      from (select generate_series(today - 29, today, interval '1 day')::date as day) d
      left join (select (p.bucket at time zone 'Asia/Taipei')::date as day, count(distinct p.emp_id)::integer as n
                 from public.usage_presence p where p.bucket >= since group by 1) u using (day)
      left join (select (x.at at time zone 'Asia/Taipei')::date as day, count(*)::integer as n
                 from public.usage_event x where x.kind = 'error' and x.at >= since group by 1) e using (day)),
    'pages', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.views desc, g.page), '[]'::jsonb)
      from (select x.page,
                   count(*) filter (where x.kind = 'page')::integer as views,
                   count(distinct x.emp_id) filter (where x.kind = 'page')::integer as users,
                   count(*) filter (where x.kind = 'error')::integer as errors
            from public.usage_event x
            where x.kind in ('page', 'error') and x.page is not null and x.at >= since
            group by x.page) g),
    'error_people_today', (
      select count(distinct x.emp_id) from public.usage_event x where x.kind = 'error' and x.at >= day_start),
    'errors_today', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.last_at desc), '[]'::jsonb)
      from (select x.code, x.message, x.page, count(*)::integer as n, count(distinct x.emp_id)::integer as people, max(x.at) as last_at,
                   (array_agg(x.app_version order by x.at desc))[1] as app_version,
                   (select coalesce(jsonb_agg(jsonb_build_object('at', i.at, 'emp_id', i.emp_id, 'name', r.name, 'user_agent', i.user_agent) order by i.at desc), '[]'::jsonb)
                    from (select y.at, y.emp_id, y.user_agent from public.usage_event y
                          where y.kind = 'error' and y.at >= day_start and y.code is not distinct from x.code
                            and y.message is not distinct from x.message and y.page is not distinct from x.page
                          order by y.at desc limit 20) i
                    left join public.employee_ref r on r.emp_id = i.emp_id) as instances
            from public.usage_event x
            where x.kind = 'error' and x.at >= day_start
            group by x.code, x.message, x.page) g),
    'login_failed_today', (
      select count(*) from public.usage_event x where x.kind = 'login_failed' and x.at >= day_start),
    'login_failed_top_ip', (
      select coalesce(max(t.n), 0)
      from (select count(*)::integer as n from public.usage_event x
            where x.kind = 'login_failed' and x.ip is not null and x.at >= day_start group by x.ip) t),
    'logins_total_today', (
      select count(*) from public.usage_event x
      where x.at >= day_start and (x.kind = 'login_failed' or (x.kind = 'login' and not x.renewal))),
    'logins_today', (
      select coalesce(jsonb_agg(to_jsonb(l) order by l.at desc), '[]'::jsonb)
      from (select x.at, x.emp_id, r.name, x.kind = 'login' as ok, x.code as reason, x.renewal, x.ip, x.user_agent
            from public.usage_event x
            left join public.employee_ref r on r.emp_id = x.emp_id
            where x.at >= day_start and (x.kind = 'login_failed' or (x.kind = 'login' and not x.renewal))
            order by x.at desc limit 500) l),
    'suspicious', public.usage_suspicious()
  ) into result;
  return result;
end
$$;
comment on function public.usage_overview() is
  '「使用紀錄」頁籤的資料：目前在線、今天尖峰、近 30 天每日使用人數與錯誤次數、各頁統計、今天的錯誤（依種類＋訊息＋頁面合併）、'
  '可疑活動（最近 7 天）、今天的登入紀錄；日期照台北時間。只回給系統維護員，其他人拿到 null。Q163。';
revoke execute on function public.usage_overview() from public, anon;
grant execute on function public.usage_overview() to authenticated;

-- 某一天（台北時間）每 5 分鐘的同時在線人數；沒有人的時段不回。
create function public.usage_concurrency(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', t.bucket, 'n', t.n) order by t.bucket), '[]'::jsonb)
  from (select p.bucket, count(*)::integer as n
        from public.usage_presence p
        where public.is_system_maintainer()
          and p.bucket >= (p_day::timestamp at time zone 'Asia/Taipei')
          and p.bucket < ((p_day + 1)::timestamp at time zone 'Asia/Taipei')
        group by p.bucket) t
$$;
comment on function public.usage_concurrency(date) is '某一天（台北時間）每 5 分鐘時段的同時在線人數；只回給系統維護員，其他人拿到空的。Q163。';
revoke execute on function public.usage_concurrency(date) from public, anon;
grant execute on function public.usage_concurrency(date) to authenticated;

-- 給側欄與「系統監控」最上面的提醒：最近 24 小時嚴重的可疑活動幾件、最近 60 分鐘是不是錯誤暴增。不是系統維護員就沒有列。
create function public.usage_alerts()
returns table (critical integer, error_surge boolean, errors_last_hour integer)
language sql
stable
security definer
set search_path = public
as $$
  select (select count(distinct h.ip)::integer from public.usage_hot_ips(now() - interval '24 hours') h),
         e.n >= public.usage_rule('surge_count'),
         e.n
  from (select count(*)::integer as n from public.usage_event x where x.kind = 'error' and x.at > now() - interval '60 minutes') e
  where public.is_system_maintainer()
$$;
comment on function public.usage_alerts() is
  '使用紀錄要提醒的事：最近 24 小時嚴重的可疑活動（同一 IP 大量登入失敗）件數、最近 60 分鐘是否錯誤暴增；只回給系統維護員。Q178 (3)。';
revoke execute on function public.usage_alerts() from public, anon;
grant execute on function public.usage_alerts() to authenticated;
