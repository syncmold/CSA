-- 自評彙整（Q174）：每個年度、每個廠區一份，列出該廠當年每張自評表各自評單位的整體結論；該廠當年的自評表全部結案後，
-- 稽核主管（或系統維護員）發出給指定的董事長簽核，董事長核准或退回。
--
--   結論     稽核主管發出一個廠區的彙整時要選這個廠區的整體結論（尚屬滿意／除下列事項外，尚屬滿意；後者要寫說明，
--            說明就是發出時的意見）。
--   全廠區   每個年度另有一份「全廠區」彙整（plant_id 是 null，對外的廠區代碼是 ALL）：內容是每個廠區一列，稽核主管
--            發出那個廠區的彙整時選的整體結論與說明，不列個別自評表。所有廠區的自評表全部結案、而且每個廠區的彙整都
--            已經發出（選過結論；不必等董事長核准）才能發出；發出時稽核主管另選一個集團整體結論；自己發出、自己簽核。
--            全廠區發出時存的是當下各廠的結論：之後某個廠區被董事長退回、改了結論重新發出，已發出的全廠區不會跟著變。
--   內容     發出前（與被退回後）每次讀取都照自評表現況算；發出時把內容存成快照（plant_summary.content），之後補發的
--            自評表不會改到已經送給董事長的那一份。被退回後重新發出會重存快照。
--   董事長   全系統指定一位（summary_setting），由稽核主管變更；要先在放行名單上（Q150）。發出時把人記在那一份上，
--            之後變更指定的人不影響已發出的。
--   簽核     兩關：稽核主管發出（可附意見）→ 董事長核准或退回（退回必填原因）。簽核紀錄（plant_summary_signoff）只增不改，
--            有自己的簽核記錄編號（方案A，OPEN-1 暫行：簽核以系統紀錄為憑）。
--   權限     三張表都不開放直接讀寫，只經過這裡的函式：稽核主管與系統維護員（is_audit_admin）看全部、發出、指定董事長；
--            董事長只看得到發給他的那幾份（不含還沒發出的預覽），也只有他能核准或退回。

create type public.summary_status as enum ('signing', 'returned', 'approved');
comment on type public.summary_status is '自評彙整的狀態：董事長簽核中／董事長退回／董事長已簽核。還沒發出的沒有資料列。';

create type public.summary_action as enum ('issue', 'approve', 'return');
comment on type public.summary_action is '自評彙整的簽核動作：稽核主管發出／董事長核准／董事長退回。';

create table public.summary_setting (
  id            integer primary key default 1 check (id = 1),
  chair_emp_id  text not null,
  updated_by    text,
  updated_at    timestamptz not null default now()
);
comment on table public.summary_setting is '自評彙整的設定（Q174）：一列，簽核自評彙整的董事長（工號）。';

create table public.plant_summary (
  id            uuid primary key default gen_random_uuid(),
  cycle_id      uuid not null references public.annual_cycle (id) on delete cascade,
  -- null＝全廠區那一份。
  plant_id      uuid references public.plant (id),
  status        public.summary_status not null default 'signing',
  -- 發出當下指定的董事長與姓名快照。
  chair_emp_id  text not null,
  chair_name    text,
  -- 稽核主管發出時選的整體結論：這個廠區的；全廠區那一份是集團整體的。
  conclusion    text not null check (conclusion in ('satisfied', 'satisfied_except')),
  -- 發出當下的內容快照。廠區：[{assessment_id, code, name, layout, closed_at, units:[{unit, conclusion, exceptions}]}]；
  -- 全廠區：[{factory_code, plant_name, status, conclusion, exceptions}]
  content       jsonb not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique nulls not distinct (cycle_id, plant_id)
);
create index plant_summary_chair_idx on public.plant_summary (chair_emp_id);
comment on table public.plant_summary is '自評彙整（Q174）：一個年度一個廠區一份，另有一份全廠區（plant_id null）；發出後才有資料列。';

create table public.plant_summary_signoff (
  id             uuid primary key default gen_random_uuid(),
  -- 簽核記錄編號（印在 PDF 上）；和自評表的簽核記錄編號是各自的號碼。
  serial_no      bigint generated always as identity unique,
  summary_id     uuid not null references public.plant_summary (id) on delete cascade,
  action         public.summary_action not null,
  signer_emp_id  text not null,
  signer_name    text,
  comment        text,
  signed_at      timestamptz not null default now(),
  check (action <> 'return' or nullif(btrim(comment), '') is not null)
);
create index plant_summary_signoff_summary_idx on public.plant_summary_signoff (summary_id, serial_no);
comment on table public.plant_summary_signoff is '自評彙整的簽核紀錄：每一次發出、核准、退回，只增不改。';

-- 'ALL' 是全廠區那一份對外的廠區代碼，不能有廠區用它。
alter table public.plant add constraint plant_factory_code_not_all check (factory_code <> 'ALL');

alter table public.summary_setting enable row level security;
alter table public.plant_summary enable row level security;
alter table public.plant_summary_signoff enable row level security;
revoke all on table public.summary_setting, public.plant_summary, public.plant_summary_signoff from public, anon, authenticated;
grant select, insert, update, delete on table public.summary_setting, public.plant_summary, public.plant_summary_signoff to service_role;

-- 內容（照現況算）---------------------------------------------------------------------------------------------------

create function public.summary_content(p_cycle_id uuid, p_plant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'assessment_id', a.id,
    'code', a.template_code,
    'name', a.template_name,
    'layout', a.template_layout,
    'status', a.status,
    -- 結案日＝最後一筆簽核紀錄的時間，算法同自評表紀錄。
    'closed_at', case when a.status = 'closed' then (select max(g.signed_at) from public.assessment_signoff g where g.assessment_id = a.id) end,
    'units', coalesce((
      -- 自評單位照它在這張自評表上第一次出現的位置排（章、題、題內順序），和自評表頁面的整體結論同一個順序。
      select jsonb_agg(jsonb_build_object('unit', c.assessing_unit_name, 'conclusion', c.conclusion, 'exceptions', c.exceptions)
                       order by (
                         select min(sec.position::bigint * 1000000 + cp.position * 1000 + u.position)
                         from public.assessment_control_point_unit u
                         join public.assessment_control_point cp on cp.id = u.control_point_id
                         join public.assessment_section sec on sec.id = cp.section_id
                         where u.assessment_id = a.id and u.assessing_unit_name = c.assessing_unit_name
                       ) nulls last, c.assessing_unit_name)
      from public.assessment_conclusion c
      where c.assessment_id = a.id and c.conclusion is not null
    ), '[]'::jsonb)
  ) order by a.template_layout, a.template_code), '[]'::jsonb)
  from public.assessment a
  where a.cycle_id = p_cycle_id and a.plant_id = p_plant_id
$$;
comment on function public.summary_content(uuid, uuid) is
  '一個年度一個廠區的自評彙整內容，照自評表現況算：每張自評表與各自評單位的整體結論。只給其他彙整函式用。Q174。';
revoke execute on function public.summary_content(uuid, uuid) from public, anon, authenticated;

create function public.summary_all_content(p_cycle_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  -- 還沒發出、或被董事長退回還沒重新發出的廠區，結論與說明留空。
  select coalesce(jsonb_agg(jsonb_build_object(
    'factory_code', p.factory_code,
    'plant_name', p.name,
    'status', s.status,
    'conclusion', case when s.status in ('signing', 'approved') then s.conclusion end,
    'exceptions', case when s.status in ('signing', 'approved') then (
      select g.comment from public.plant_summary_signoff g
      where g.summary_id = s.id and g.action = 'issue' order by g.serial_no desc limit 1
    ) end
  ) order by p.sort_order nulls last, p.factory_code), '[]'::jsonb)
  from public.plant p
  left join public.plant_summary s on s.cycle_id = p_cycle_id and s.plant_id = p.id
  where exists (select 1 from public.assessment a where a.cycle_id = p_cycle_id and a.plant_id = p.id)
$$;
comment on function public.summary_all_content(uuid) is
  '全廠區自評彙整的內容，照現況算：當年有自評表的每個廠區一列，稽核主管發出該廠彙整時選的整體結論與說明。只給其他彙整函式用。Q174。';
revoke execute on function public.summary_all_content(uuid) from public, anon, authenticated;

create function public.summary_person(p_emp_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when p_emp_id is null then null else
    jsonb_build_object('emp_id', p_emp_id, 'name', (select e.name from public.employee_ref e where e.emp_id = p_emp_id))
  end
$$;
revoke execute on function public.summary_person(text) from public, anon, authenticated;

-- 董事長 ------------------------------------------------------------------------------------------------------------

create function public.summary_chair()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_audit_admin() then public.summary_person((select s.chair_emp_id from public.summary_setting s)) end
$$;
comment on function public.summary_chair() is '目前指定簽核自評彙整的董事長 {emp_id, name}；沒指定或呼叫者不是稽核主管／系統維護員回 null。Q174。';
revoke execute on function public.summary_chair() from public, anon;
grant execute on function public.summary_chair() to authenticated;

create function public.summary_set_chair(p_emp_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp text := upper(btrim(coalesce(p_emp_id, '')));
begin
  if not public.is_audit_admin() then
    raise exception '只有稽核主管或系統維護員可以指定董事長' using errcode = '42501';
  end if;
  if not exists (select 1 from public.access_allowlist l where l.emp_id = v_emp) then
    raise exception '這個人不在人員管理的名單上' using errcode = 'P0001', hint = 'chair_not_listed';
  end if;
  insert into public.summary_setting (id, chair_emp_id, updated_by, updated_at)
  values (1, v_emp, public.current_emp_id(), now())
  on conflict (id) do update set chair_emp_id = excluded.chair_emp_id, updated_by = excluded.updated_by, updated_at = now();
end
$$;
comment on function public.summary_set_chair(text) is
  '指定簽核自評彙整的董事長（要先在放行名單上，Q150）；只影響之後發出的，已發出的仍由原來的人簽。Q174。';
revoke execute on function public.summary_set_chair(text) from public, anon;
grant execute on function public.summary_set_chair(text) to authenticated;

-- 清單 --------------------------------------------------------------------------------------------------------------

create function public.summary_overview(p_year integer)
returns table (
  plant_id      uuid,
  factory_code  text,
  plant_name    text,
  sort_order    integer,
  total         integer,
  closed        integer,
  status        public.summary_status,
  issued_at     timestamptz,
  signed_at     timestamptz,
  waiting       integer
)
language sql
stable
security definer
set search_path = public
as $$
  select r.* from (
    select p.id, p.factory_code, p.name, p.sort_order,
           count(*)::integer, (count(*) filter (where a.status = 'closed'))::integer,
           s.status,
           (select max(g.signed_at) from public.plant_summary_signoff g where g.summary_id = s.id and g.action = 'issue'),
           case when s.status = 'approved' then
             (select max(g.signed_at) from public.plant_summary_signoff g where g.summary_id = s.id and g.action = 'approve')
           end,
           0
    from public.annual_cycle c
    join public.assessment a on a.cycle_id = c.id
    join public.plant p on p.id = a.plant_id
    left join public.plant_summary s on s.cycle_id = c.id and s.plant_id = p.id
    where c.year = p_year and public.is_audit_admin()
    group by p.id, s.id
    union all
    -- 全廠區：當年所有廠區的自評表算在一起，排最後。
    select null::uuid, 'ALL', '全廠區', null::integer,
           count(*)::integer, (count(*) filter (where a.status = 'closed'))::integer,
           s.status,
           (select max(g.signed_at) from public.plant_summary_signoff g where g.summary_id = s.id and g.action = 'issue'),
           case when s.status = 'approved' then
             (select max(g.signed_at) from public.plant_summary_signoff g where g.summary_id = s.id and g.action = 'approve')
           end,
           -- 還有幾個廠區的彙整沒發出（全廠區要等它們）。
           (select count(*)::integer from jsonb_array_elements(public.summary_all_content(c.id)) e where e ->> 'conclusion' is null)
    from public.annual_cycle c
    join public.assessment a on a.cycle_id = c.id
    left join public.plant_summary s on s.cycle_id = c.id and s.plant_id is null
    where c.year = p_year and public.is_audit_admin()
    group by c.id, s.id
  ) r (plant_id, factory_code, plant_name, sort_order, total, closed, status, issued_at, signed_at, waiting)
  order by (r.plant_id is null), r.sort_order nulls last, r.factory_code
$$;
comment on function public.summary_overview(integer) is
  '自評彙整清單：某年度有發出自評表的每個廠區一列，最後一列是全廠區（plant_id null、代碼 ALL；waiting＝還有幾個廠區的彙整沒發出），自評表結案幾張、彙整狀態（null＝還沒發出）、發出與董事長簽核時間。'
  '只給稽核主管與系統維護員，其他人拿到空清單。Q174。';
revoke execute on function public.summary_overview(integer) from public, anon;
grant execute on function public.summary_overview(integer) to authenticated;

-- 一份彙整 ----------------------------------------------------------------------------------------------------------

create function public.summary_get(p_year integer, p_factory_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cycle   public.annual_cycle;
  v_plant   public.plant;
  v_row     public.plant_summary;
  v_all     boolean := p_factory_code = 'ALL';
  v_admin   boolean := public.is_audit_admin();
  v_me      text := public.current_emp_id();
  v_live    jsonb;
  v_total   integer;
  v_closed  integer;
  v_chair   text;
  v_waiting integer := 0;
begin
  select * into v_cycle from public.annual_cycle where year = p_year;
  -- 全廠區沒有廠區列：v_plant 留空，底下用 v_plant.id（null）找那一份。
  if not v_all then
    select * into v_plant from public.plant where factory_code = p_factory_code;
  end if;
  if v_cycle.id is null or (not v_all and v_plant.id is null) or v_me is null then
    return null;
  end if;
  select * into v_row from public.plant_summary where cycle_id = v_cycle.id and plant_id is not distinct from v_plant.id;
  -- 董事長只看得到發給他的；還沒發出的預覽只給稽核主管與系統維護員。
  if not v_admin and (v_row.id is null or v_row.chair_emp_id <> v_me) then
    return null;
  end if;
  select count(*), count(*) filter (where a.status = 'closed') into v_total, v_closed
  from public.assessment a where a.cycle_id = v_cycle.id and (v_all or a.plant_id = v_plant.id);
  if v_total = 0 then
    return null;
  end if;
  -- 照現況的內容與現在指定的董事長只給稽核主管與系統維護員；被退回那一份的董事長看到的仍是當初發給他的快照。
  if v_admin and (v_row.id is null or v_row.status = 'returned') then
    v_live := case when v_all then public.summary_all_content(v_cycle.id) else public.summary_content(v_cycle.id, v_plant.id) end;
  end if;
  if v_all then
    -- 全廠區要等每個廠區的彙整都發出（選過結論）。
    select count(*) into v_waiting
    from jsonb_array_elements(public.summary_all_content(v_cycle.id)) e where e ->> 'conclusion' is null;
  end if;
  v_chair := case when v_admin and (v_row.id is null or v_row.status = 'returned')
                  then coalesce((select s.chair_emp_id from public.summary_setting s), v_row.chair_emp_id)
                  else v_row.chair_emp_id end;
  return jsonb_build_object(
    'year', v_cycle.year,
    'plant', case when v_all then jsonb_build_object('id', null, 'factory_code', 'ALL', 'name', '全廠區')
                  else jsonb_build_object('id', v_plant.id, 'factory_code', v_plant.factory_code, 'name', v_plant.name) end,
    -- 全廠區不屬於哪一個廠區的公司（PDF 抬頭的公司名稱是前端固定的，不讀這裡）。
    'company', coalesce((select jsonb_build_object('name', co.name, 'logo_path', co.logo_path) from public.company co where co.id = v_plant.company_id),
                        jsonb_build_object('name', '', 'logo_path', null)),
    'summary_id', v_row.id,
    'status', v_row.status,
    'total', v_total,
    'closed', v_closed,
    'chair', case when v_row.id is not null and (v_row.status <> 'returned' or not v_admin)
                  -- 發出當下還沒有姓名的（沒登入過），用現在的姓名。
                  then jsonb_build_object('emp_id', v_row.chair_emp_id, 'name',
                         coalesce(v_row.chair_name, (select e.name from public.employee_ref e where e.emp_id = v_row.chair_emp_id)))
                  else public.summary_person(v_chair) end,
    -- 稽核主管發出時選的整體結論；被退回、等重新發出的不算數。
    'conclusion', case when v_row.status in ('signing', 'approved') then v_row.conclusion end,
    'forms', case when v_all then '[]'::jsonb else coalesce(v_live, v_row.content) end,
    'plants', case when v_all then coalesce(v_live, v_row.content) else '[]'::jsonb end,
    'plants_waiting', v_waiting,
    'signoffs', coalesce((
      select jsonb_agg(jsonb_build_object('serial_no', g.serial_no, 'action', g.action, 'signer_emp_id', g.signer_emp_id,
                                          'signer_name', g.signer_name, 'comment', g.comment, 'signed_at', g.signed_at)
                       order by g.serial_no)
      from public.plant_summary_signoff g where g.summary_id = v_row.id
    ), '[]'::jsonb),
    'can_issue', v_admin and v_total = v_closed and v_waiting = 0 and v_chair is not null and (v_row.id is null or v_row.status = 'returned'),
    'can_sign', v_row.id is not null and v_row.status = 'signing' and v_row.chair_emp_id = v_me,
    'is_admin', v_admin
  );
end
$$;
comment on function public.summary_get(integer, text) is
  '一份自評彙整：內容（發出前與被退回後照現況、簽核中與已簽核是發出時的快照）、董事長、簽核紀錄、呼叫者能不能發出或簽核。'
  '稽核主管與系統維護員都讀得到；董事長只讀得到發給他的；其他人與不存在的回 null。Q174。';
revoke execute on function public.summary_get(integer, text) from public, anon;
grant execute on function public.summary_get(integer, text) to authenticated;

-- 發出 --------------------------------------------------------------------------------------------------------------

create function public.summary_issue(p_year integer, p_factory_code text, p_comment text default null, p_conclusion text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_all    boolean := p_factory_code = 'ALL';
  v_cycle  uuid;
  v_plant  uuid;
  v_me     text := public.current_emp_id();
  v_chair  text;
  v_id     uuid;
  v_comment text := nullif(btrim(p_comment), '');
begin
  if not public.is_audit_admin() then
    raise exception '只有稽核主管或系統維護員可以發出自評彙整' using errcode = '42501';
  end if;
  select id into v_cycle from public.annual_cycle where year = p_year;
  if not v_all then
    select id into v_plant from public.plant where factory_code = p_factory_code;
  end if;
  if v_cycle is null or (not v_all and v_plant is null) then
    raise exception '找不到這個年度或廠區' using errcode = 'P0001', hint = 'not_found';
  end if;
  -- 和簽核排隊：算「全部結案」與存快照之間，不讓這個廠區（全廠區是當年全部）已有的自評表再變動。
  perform 1 from public.assessment a where a.cycle_id = v_cycle and (v_all or a.plant_id = v_plant) for share;
  if not found or exists (
    select 1 from public.assessment a where a.cycle_id = v_cycle and (v_all or a.plant_id = v_plant) and a.status <> 'closed'
  ) then
    raise exception '還有自評表沒結案' using errcode = 'P0001', hint = 'not_all_closed';
  end if;
  if v_all then
    -- 每個廠區的彙整都要已經發出（選過結論）；排隊等正在發出或被退回的那幾份。
    perform 1 from public.plant_summary s where s.cycle_id = v_cycle and s.plant_id is not null for share;
    if exists (select 1 from jsonb_array_elements(public.summary_all_content(v_cycle)) e where e ->> 'conclusion' is null) then
      raise exception '還有廠區的自評彙整沒發出' using errcode = 'P0001', hint = 'plants_not_issued';
    end if;
  end if;
  -- 廠區的是這個廠區的整體結論，全廠區的是集團整體結論。
  if p_conclusion is null or p_conclusion not in ('satisfied', 'satisfied_except') then
    raise exception '要選整體結論' using errcode = 'P0001', hint = 'conclusion_required';
  end if;
  if p_conclusion = 'satisfied_except' and v_comment is null then
    raise exception '「除下列事項外」要寫說明' using errcode = 'P0001', hint = 'exceptions_required';
  end if;
  select s.chair_emp_id into v_chair from public.summary_setting s;
  if v_chair is null then
    raise exception '還沒指定董事長' using errcode = 'P0001', hint = 'no_chair';
  end if;
  if not exists (select 1 from public.access_allowlist l where l.emp_id = v_chair) then
    raise exception '指定的董事長已不在人員管理的名單上' using errcode = 'P0001', hint = 'chair_not_listed';
  end if;

  insert into public.plant_summary as s (cycle_id, plant_id, status, chair_emp_id, chair_name, conclusion, content)
  values (v_cycle, v_plant, 'signing', v_chair, (select e.name from public.employee_ref e where e.emp_id = v_chair),
          p_conclusion,
          case when v_all then public.summary_all_content(v_cycle) else public.summary_content(v_cycle, v_plant) end)
  on conflict (cycle_id, plant_id) do update
    set status = 'signing', chair_emp_id = excluded.chair_emp_id, chair_name = excluded.chair_name,
        conclusion = excluded.conclusion, content = excluded.content, updated_at = now()
    where s.status = 'returned'
  returning s.id into v_id;
  if v_id is null then
    raise exception '這份自評彙整已經發出' using errcode = 'P0001', hint = 'already_issued';
  end if;

  insert into public.plant_summary_signoff (summary_id, action, signer_emp_id, signer_name, comment)
  values (v_id, 'issue', v_me, (select e.name from public.employee_ref e where e.emp_id = v_me), v_comment);
  return v_id;
end
$$;
comment on function public.summary_issue(integer, text, text, text) is
  '發出自評彙整給指定的董事長：該廠當年的自評表要全部結案，還沒發出過或被退回；要選這個廠區的整體結論（除下列事項外要寫說明，'
  '說明就是意見）。廠區代碼 ALL＝全廠區：選的是集團整體結論，每個廠區的彙整都要已經發出。存內容快照。'
  '只給稽核主管與系統維護員。Q174。';
revoke execute on function public.summary_issue(integer, text, text, text) from public, anon;
grant execute on function public.summary_issue(integer, text, text, text) to authenticated;

-- 董事長簽核 --------------------------------------------------------------------------------------------------------

create function public.summary_sign(p_summary_id uuid, p_approve boolean, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me       text := public.current_emp_id();
  v_comment  text := nullif(btrim(p_comment), '');
begin
  if p_approve is null then
    raise exception '要說明是核准還是退回' using errcode = 'P0001', hint = 'invalid';
  end if;
  if not p_approve and v_comment is null then
    raise exception '退回要寫原因' using errcode = 'P0001', hint = 'comment_required';
  end if;
  update public.plant_summary s
  set status = case when p_approve then 'approved' else 'returned' end::public.summary_status, updated_at = now()
  where s.id = p_summary_id and s.status = 'signing' and s.chair_emp_id = v_me;
  if not found then
    raise exception '這份自評彙整不是等你簽核' using errcode = '42501';
  end if;
  insert into public.plant_summary_signoff (summary_id, action, signer_emp_id, signer_name, comment)
  values (p_summary_id, case when p_approve then 'approve' else 'return' end::public.summary_action, v_me,
          (select e.name from public.employee_ref e where e.emp_id = v_me), v_comment);
end
$$;
comment on function public.summary_sign(uuid, boolean, text) is
  '董事長核准或退回（退回必填原因）發給他、簽核中的自評彙整；其他人或其他狀態一律拒絕。Q174。';
revoke execute on function public.summary_sign(uuid, boolean, text) from public, anon;
grant execute on function public.summary_sign(uuid, boolean, text) to authenticated;

-- 我（董事長）的自評彙整 --------------------------------------------------------------------------------------------

create function public.summary_mine()
returns table (
  summary_id    uuid,
  year          integer,
  factory_code  text,
  plant_name    text,
  status        public.summary_status,
  issued_at     timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, c.year, coalesce(p.factory_code, 'ALL'), coalesce(p.name, '全廠區'), s.status,
         (select max(g.signed_at) from public.plant_summary_signoff g where g.summary_id = s.id and g.action = 'issue')
  from public.plant_summary s
  join public.annual_cycle c on c.id = s.cycle_id
  left join public.plant p on p.id = s.plant_id
  where s.chair_emp_id = public.current_emp_id()
  order by s.status, c.year desc, (s.plant_id is null), p.sort_order nulls last, p.factory_code
$$;
comment on function public.summary_mine() is '發給我簽核的自評彙整（簽核中的排最前，接著退回、已簽核），給首頁用。Q174。';
revoke execute on function public.summary_mine() from public, anon;
grant execute on function public.summary_mine() to authenticated;
