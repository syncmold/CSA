-- 部署測試（Q194）：部署指令每次部署都拿一個假的 OMS 憑證打換證，確認 OMS 連得到、會拒絕（每個允許的來源一次）。換證服務
-- 認得那個假憑證，記成 login_failed、代碼 deploy_probe。登入紀錄照列（畫面標「部署測試」），但不算登入失敗次數，也不進可疑活動。
-- 四支函式照 20270109000000 的內容，只多了 deploy_probe 的條件；權限不變。

create or replace function public.usage_record_login(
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
  -- 換證不必登入就能打：同一來源的失敗記到上限就不再記，資料表不會被灌爆。部署測試另外數：有人拿它的
  -- 假憑證灌滿上限，也擋不掉真正失敗的紀錄。
  if not p_ok and (
    select count(*) from public.usage_event e
    where e.kind = 'login_failed' and e.ip is not distinct from from_ip and e.at > now() - interval '10 minutes'
      and (e.code is not distinct from 'deploy_probe') = (p_reason is not distinct from 'deploy_probe')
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

-- 規則 1 的來源：部署測試不算登入失敗。
create or replace function public.usage_hot_ips(p_since timestamptz)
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
      and e.code is distinct from 'deploy_probe'
  ) f
  where f.recent >= public.usage_rule('ip_fail_count')
$$;

create or replace function public.usage_suspicious()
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
      and e.code is distinct from 'deploy_probe'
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

-- 今天登入失敗的次數與最多的 IP 不算部署測試；登入紀錄照列。
create or replace function public.usage_overview()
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
      select count(*) from public.usage_event x where x.kind = 'login_failed' and x.code is distinct from 'deploy_probe' and x.at >= day_start),
    'login_failed_top_ip', (
      select coalesce(max(t.n), 0)
      from (select count(*)::integer as n from public.usage_event x
            where x.kind = 'login_failed' and x.code is distinct from 'deploy_probe' and x.ip is not null and x.at >= day_start group by x.ip) t),
    'logins_total_today', (
      select count(*) from public.usage_event x
      where x.at >= day_start and (x.kind = 'login_failed' or (x.kind = 'login' and not x.renewal))),
    'logins_today', (
      select coalesce(jsonb_agg(to_jsonb(l) order by l.at desc), '[]'::jsonb)
      from (select x.at, x.emp_id, r.name, x.kind = 'login' as ok, x.code as reason, x.renewal, x.ip, x.user_agent
            from public.usage_event x
            left join public.employee_ref r on r.emp_id = x.emp_id
            where x.at >= day_start and (x.kind = 'login_failed' or (x.kind = 'login' and not x.renewal))
            -- 超過 500 筆時先捨部署測試：拿它的假憑證大量打，也擠不掉真正的登入與失敗。
            order by (x.code is not distinct from 'deploy_probe'), x.at desc limit 500) l),
    'suspicious', public.usage_suspicious()
  ) into result;
  return result;
end
$$;

-- 之前的部署測試補上標示：瀏覽器不會自稱 node，網站的登入都從瀏覽器來。
update public.usage_event
set code = 'deploy_probe'
where kind = 'login_failed' and code = 'oms_token_invalid' and emp_id is null and user_agent = 'node';
