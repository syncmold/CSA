-- 自評範本管理（Q154、Q158；用語依 GLOSSARY.md「自評範本管理」小節）：範本為主體、各廠區選用，範本有版本。
--
-- 過渡期新頁籤（Q158 (9)）：這組資料表和「題庫管理」的 questionnaire_template 等完全分開，現行頁籤、舊資料表與發起函式
-- 一概不動；網站和現行 CSA 共用同一個資料庫，所以這裡**沒有任何寫進自評表的函式**，發起只有預覽（tpl_launch_preview）。
-- 切換時（另定）才把發起、簽核流程、歷年自評表改讀這裡，屆時另寫 migration。
--
--   評估類別  tpl_category：五大組成要素，控制作業再分作業循環與各項制度、辦法；清單照題庫正規化系統的表單（28 類）。
--   自評範本  tpl_template：編號、名稱、評估類別。
--   範本版本  tpl_version：第 N 版與四種狀態 編修中 editing → 待核定 pending → 生效 effective → 停用 retired（Q158 (1)）。
--             同一份範本同時最多一個編修中或待核定、最多一個生效（部分唯一索引）。要素類整份一個自評單位 element_unit_id
--             （Q158 (6)，同 Q138 (2)）；控制作業的單位在控制要點上。
--   內容      tpl_section／tpl_control_point／tpl_control_point_unit：形狀同題庫的 template_section、control_point、
--             control_point_unit（章節層級 1–3 與代號、反向題），切換時整組不適用（Q157）的卡片才帶得過去。
--             章節與控制要點另有 key：複製成下一版時沿用，畫面用它比對兩版之間的新增／改字／改單位／刪除。
--   選用      tpl_selection：年度 × 廠區 × 評估類別 → 自評範本（Q158 (4)）。tpl_selection_year 記「這一年有自己的選用」；
--             沒有的年度沿用最近的前一個有選用的年度（tpl_selection_for），第一次修改時先整份複製過來再改。
--   歷程      tpl_event：新增、複製、送核定、核定、退回（含原因）、停用、刪除版本。
--   已發起    tpl_launch：某年度某廠區某評估類別已經用哪份範本的第幾版發出（Q158 (4)）。那一格的選用從此鎖住，
--             tpl_set_selection 拒絕。試用期間沒有任何函式寫它（發起只預覽）；切換時由發起函式寫入。
--
-- 權限（Q158 (2)(3)）：讀＝can_read_settings()（稽核主管、系統維護員、稽核人員）；寫一律走本檔的 security definer 函式，
-- 資料表不給直接寫入。改內容：稽核主管、系統維護員全部；稽核人員是「最新選用年度裡，選用廠區有他負責的廠區」或
-- 「那一年還沒有廠區選用」的範本。選用格子：稽核人員只改自己負責的廠區。核定、退回只有稽核主管與系統維護員。
-- 開發期間側欄只給系統維護員與稽核主管（前端，Q158 (9)）。

-- 狀態與評估類別 -------------------------------------------------------------------------------------------

create type public.tpl_version_status as enum ('editing', 'pending', 'effective', 'retired');
comment on type public.tpl_version_status is
  '範本版本狀態（Q158 (1)）：editing 編修中、pending 待核定、effective 生效、retired 停用。';

create table public.tpl_category (
  id         uuid primary key default gen_random_uuid(),
  component  public.control_component not null,
  cycle      text check (cycle is null or (cycle = btrim(cycle) and cycle <> '')),
  position   integer not null unique,
  check ((component = 'control_activities') = (cycle is not null))
);
create unique index tpl_category_element_uniq on public.tpl_category (component) where cycle is null;
create unique index tpl_category_cycle_uniq on public.tpl_category (cycle) where cycle is not null;
comment on table public.tpl_category is
  '評估類別（Q154 (3)）：內控制度的組成要素；控制作業再分作業循環（cycle）。是自評範本的分類屬性，同一評估類別一個廠區一年只選用一份範本。';

-- 題庫正規化系統的表單清單（使用者 2026-12-01）：四個要素一張一類；其他表單都是控制作業底下的一類，名稱照正規化系統。
-- 「研發循環（沖壓）」不另成一類，是研發循環底下的另一份範本；SAMOA 的兩張合併表單各自一類。順序照正規化系統的對照表。
insert into public.tpl_category (component, cycle, position) values
  ('control_environment', null, 10),
  ('risk_assessment', null, 20),
  ('control_activities', '銷售及收款循環、採購及付款循環', 100),
  ('control_activities', '銷售及收款循環', 101),
  ('control_activities', '採購及付款循環', 102),
  ('control_activities', '生產循環', 103),
  ('control_activities', '存貨循環', 104),
  ('control_activities', '研發循環', 105),
  ('control_activities', '固定資產循環', 106),
  ('control_activities', '融資循環', 107),
  ('control_activities', '投資循環、融資循環、內部管理控制制度', 108),
  ('control_activities', '投資循環', 109),
  ('control_activities', '薪工循環', 110),
  ('control_activities', '內部管理控制制度', 111),
  ('control_activities', '預算管理制度', 112),
  ('control_activities', '電腦化資訊系統處理循環', 113),
  ('control_activities', '公司與關係人交易作業辦法', 114),
  ('control_activities', '財務報表編制流程管理作業', 115),
  ('control_activities', '取得或處分資產處理辦法', 116),
  ('control_activities', '董事會議事運作之管理', 117),
  ('control_activities', '內部重大資訊暨防範內線交易管理辦法', 118),
  ('control_activities', '薪資報酬委員會運作管理辦法', 119),
  ('control_activities', '個人資料保護管理辦法', 120),
  ('control_activities', '審計委員會議事運作之管理', 121),
  ('control_activities', '公司誠信經營守則', 122),
  ('control_activities', '永續資訊管理作業', 123),
  ('information_communication', null, 900),
  ('monitoring', null, 910);

-- 範本與版本 -----------------------------------------------------------------------------------------------

create table public.tpl_template (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code = btrim(code) and code <> ''),
  name             text not null check (name = btrim(name) and name <> ''),
  category_id      uuid not null references public.tpl_category (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       text,
  updated_by_name  text
);
comment on table public.tpl_template is '自評範本（Q154）：某評估類別底下一份完整的題目定義；內容在它的版本裡。';
comment on column public.tpl_template.updated_at is '最後異動：範本本身或它任何一個版本的任何寫入（含送核定、核定、退回）。';

create table public.tpl_version (
  id                 uuid primary key default gen_random_uuid(),
  template_id        uuid not null references public.tpl_template (id) on delete cascade,
  no                 integer not null check (no > 0),
  status             public.tpl_version_status not null default 'editing',
  from_no            integer check (from_no is null or (from_no > 0 and from_no < no)),
  note               text not null default '',
  element_unit_id    uuid references public.assessing_unit (id),
  source_codes       text[] not null default '{}',
  created_at         timestamptz not null default now(),
  created_by         text,
  created_by_name    text,
  submitted_at       timestamptz,
  submitted_by       text,
  submitted_by_name  text,
  approved_at        timestamptz,
  approved_by        text,
  approved_by_name   text,
  retired_at         timestamptz,
  updated_at         timestamptz not null default now(),
  updated_by         text,
  updated_by_name    text,
  unique (template_id, no)
);
create unique index tpl_version_one_open on public.tpl_version (template_id) where status in ('editing', 'pending');
create unique index tpl_version_one_effective on public.tpl_version (template_id) where status = 'effective';
comment on table public.tpl_version is
  '範本版本（Q158 (1)）：第 1 版起往下長；編修中可改可刪，待核定與生效鎖住，下一版生效時前一版自動停用。';
comment on column public.tpl_version.from_no is '由第幾版複製而來；第 1 版為 null。';
comment on column public.tpl_version.note is '改版說明（Q158 (2) 必填，複製成下一版時填）；第 1 版可空。';
comment on column public.tpl_version.element_unit_id is
  '要素類整份範本的自評單位（Q158 (6)、Q138 (2)）；控制作業的範本為 null，單位在各控制要點上。';
comment on column public.tpl_version.source_codes is
  '第 1 版由哪幾份舊題庫合併而來（Q154 (4)，正規化系統的來源，例如 SY-03、KH-03）；導入時寫入，之後的版本是空的。';
comment on column public.tpl_version.submitted_by is '送核定的工號（管理員帳號為 admin）；*_by_name 是當下員工參照的姓名快照，同 tpl_event。';
comment on column public.tpl_version.updated_at is '這一版內容最後一次寫入；存檔時比對，畫面過期就拒絕（22023 stale）。';

create table public.tpl_section (
  id          uuid primary key default gen_random_uuid(),
  version_id  uuid not null references public.tpl_version (id) on delete cascade,
  key         uuid not null,
  position    integer not null check (position > 0),
  name        text not null default '',
  level       smallint not null default 1 check (level between 1 and 3),
  code        text check (code is null or (code = btrim(code) and code <> '')),
  unique (version_id, position),
  unique (version_id, key)
);
comment on table public.tpl_section is
  '範本版本的章節，形狀同題庫的 template_section（層級 1 開一張卡片，Q125、Q157）。key 複製時沿用，用來比對兩版差異。';

create table public.tpl_control_point (
  id          uuid primary key default gen_random_uuid(),
  section_id  uuid not null references public.tpl_section (id) on delete cascade,
  key         uuid not null,
  position    integer not null check (position > 0),
  text        text not null default '',
  code        text check (code is null or (code = btrim(code) and code <> '')),
  is_reverse  boolean not null default false,
  unique (section_id, position),
  unique (section_id, key)
);
comment on table public.tpl_control_point is
  '範本版本的控制要點，形狀同題庫的 control_point（含反向題 Q148）。key 複製時沿用。';

create table public.tpl_control_point_unit (
  control_point_id  uuid not null references public.tpl_control_point (id) on delete cascade,
  position          integer not null check (position > 0),
  assessing_unit_id uuid not null references public.assessing_unit (id),
  primary key (control_point_id, assessing_unit_id),
  unique (control_point_id, position)
);
comment on table public.tpl_control_point_unit is '控制作業範本的控制要點自評單位（至少一個，送核定時檢查，Q158 (6)）。';

-- 選用與歷程 -----------------------------------------------------------------------------------------------

create table public.tpl_selection_year (
  year  integer primary key check (year > 0)
);
comment on table public.tpl_selection_year is
  '這個年度有自己的範本選用（Q158 (4)）；沒有的年度沿用最近的前一個有選用的年度。';

create table public.tpl_selection (
  year             integer not null references public.tpl_selection_year (year) on delete cascade,
  plant_id         uuid not null references public.plant (id) on delete cascade,
  category_id      uuid not null references public.tpl_category (id),
  template_id      uuid references public.tpl_template (id) on delete cascade,
  not_applicable   boolean not null default false,
  updated_at       timestamptz not null default now(),
  updated_by       text,
  updated_by_name  text,
  primary key (year, plant_id, category_id),
  -- 一格只有三種：選了一份範本、本廠沒有這份自評項目、（沒有這一列）還沒選
  check (not_applicable = (template_id is null))
);
create index tpl_selection_template_idx on public.tpl_selection (template_id);
comment on column public.tpl_selection.not_applicable is
  '這個廠區沒有這份自評項目（使用者 2026-12-01）：不發、發起預覽不列、不算未選用；和範本選用一樣分年度、新年度帶入。';
comment on table public.tpl_selection is
  '範本選用（Q158 (4)）：某年度某廠區某評估類別用哪一份自評範本，或標成本廠沒有（not_applicable）。選的是範本不是版本，發起時用它當下的生效版本。'
  '刪掉一份範本（只有從沒生效過的才刪得掉）連帶清掉選它的格子。';

create table public.tpl_event (
  id           bigint generated always as identity primary key,
  template_id  uuid not null references public.tpl_template (id) on delete cascade,
  version_no   integer,
  kind         text not null check (kind in ('created', 'copied', 'submitted', 'approved', 'rejected', 'retired', 'deleted')),
  reason       text,
  at           timestamptz not null default now(),
  by           text,
  by_name      text
);
create index tpl_event_template_idx on public.tpl_event (template_id);

create table public.tpl_launch (
  year         integer not null check (year > 0),
  plant_id     uuid not null references public.plant (id) on delete cascade,
  category_id  uuid not null references public.tpl_category (id),
  template_id  uuid not null references public.tpl_template (id),
  version_no   integer not null check (version_no > 0),
  launched_at  timestamptz not null default now(),
  primary key (year, plant_id, category_id),
  -- 發出的一定是那份範本存在的一版
  foreign key (template_id, version_no) references public.tpl_version (template_id, no)
);
comment on table public.tpl_launch is
  '已發起（Q158 (4)）：某年度某廠區某評估類別用哪份範本的第幾版發出自評表；那一格的範本選用從此鎖住。'
  '試用期間沒有寫入它的函式（發起只預覽，Q158 (9)），切換時由發起函式寫入。範本被發起過就刪不掉（外鍵）。';
comment on table public.tpl_event is
  '版本歷程（Q158）：新增範本、複製成下一版、送核定、核定生效、退回（reason 為退回原因）、自動停用、刪除編修中的版本。';

-- 讀取權限 -------------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['tpl_category', 'tpl_template', 'tpl_version', 'tpl_section', 'tpl_control_point',
                           'tpl_control_point_unit', 'tpl_selection_year', 'tpl_selection', 'tpl_event', 'tpl_launch'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.can_read_settings()))', t || '_select', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- 判斷 -------------------------------------------------------------------------------------------------

create function public.tpl_my_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select e.name from public.employee_ref e where e.emp_id = public.current_emp_id()
$$;
comment on function public.tpl_my_name() is '呼叫者在員工參照的姓名，寫進修改人、送核定人、核定人的姓名快照；管理員帳號為 null。';
revoke execute on function public.tpl_my_name() from public, anon, authenticated;

create function public.tpl_latest_selection_year()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select max(year) from public.tpl_selection_year
$$;
comment on function public.tpl_latest_selection_year() is
  '最新一個有選用的年度；稽核人員能改哪些範本以這一年的選用為準（Q158 (3)：選用是往後的安排，最新的一年就是接下來要用的）。';
revoke execute on function public.tpl_latest_selection_year() from public, anon, authenticated;

create function public.tpl_editable_template_ids()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  with mine as (select unnest(public.my_staff_plant_ids()) as plant_id),
       chosen as (
         select s.template_id, s.plant_id from public.tpl_selection s
         where s.year = public.tpl_latest_selection_year())
  select coalesce(array_agg(t.id), '{}')
  from public.tpl_template t
  where exists (select 1 from mine)
    and (exists (select 1 from chosen c where c.template_id = t.id and c.plant_id in (select plant_id from mine))
         or not exists (select 1 from chosen c where c.template_id = t.id))
$$;
comment on function public.tpl_editable_template_ids() is
  '稽核人員能改內容的自評範本（Q158 (3)）：最新選用年度裡選用廠區有他負責的廠區，或那一年沒有廠區選用。稽核主管不看這裡。';
revoke execute on function public.tpl_editable_template_ids() from public, anon, authenticated;

create function public.tpl_can_edit(p_template_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_audit_admin() or coalesce(p_template_id = any(public.tpl_editable_template_ids()), false)
$$;
comment on function public.tpl_can_edit(uuid) is '呼叫者能改這份自評範本的內容（複製、修改、送核定、刪除編修中的版本）嗎（Q158 (3)）。';
revoke execute on function public.tpl_can_edit(uuid) from public, anon;
grant execute on function public.tpl_can_edit(uuid) to authenticated;

-- 計算欄位：畫面照它顯示或隱藏按鈕，規則只在 tpl_can_edit 一處。
create function public.editable(t public.tpl_template)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.tpl_can_edit(t.id)
$$;
comment on function public.editable(public.tpl_template) is '計算欄位：呼叫者能改這份自評範本的內容嗎（tpl_can_edit）。';
revoke execute on function public.editable(public.tpl_template) from public, anon;
grant execute on function public.editable(public.tpl_template) to authenticated;

create function public.tpl_can_select(p_plant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_audit_admin() or coalesce(p_plant_id = any(public.my_staff_plant_ids()), false)
$$;
comment on function public.tpl_can_select(uuid) is '呼叫者能改這個廠區的範本選用嗎：稽核主管、系統維護員全部，稽核人員自己負責的廠區（Q158 (3)）。';
revoke execute on function public.tpl_can_select(uuid) from public, anon;
grant execute on function public.tpl_can_select(uuid) to authenticated;

create function public.tpl_require_editor(p_template_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.tpl_can_edit(p_template_id) then
    raise exception '只有稽核主管、系統維護員，或選用廠區有自己負責廠區的稽核人員能修改這份自評範本'
      using errcode = '42501', hint = 'not_template_editor';
  end if;
end;
$$;
comment on function public.tpl_require_editor(uuid) is '不能改這份範本就丟 42501（hint not_template_editor）；寫入函式開頭呼叫。';
revoke execute on function public.tpl_require_editor(uuid) from public, anon, authenticated;

create function public.tpl_require_approver()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_audit_admin() then
    raise exception '只有稽核主管與系統維護員能核定或退回' using errcode = '42501', hint = 'not_approver';
  end if;
end;
$$;
comment on function public.tpl_require_approver() is '不是稽核主管或系統維護員就丟 42501（hint not_approver）；核定與退回開頭呼叫。';
revoke execute on function public.tpl_require_approver() from public, anon, authenticated;

create function public.tpl_units_per_point(p_template_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select c.component = 'control_activities'
  from public.tpl_template t join public.tpl_category c on c.id = t.category_id
  where t.id = p_template_id
$$;
comment on function public.tpl_units_per_point(uuid) is
  '這份範本的自評單位掛在控制要點上嗎：控制作業是，其他四個組成要素整份一個單位（Q158 (6)）。';
revoke execute on function public.tpl_units_per_point(uuid) from public, anon, authenticated;

-- 版本鎖住並取出；找不到回 P0002。
create function public.tpl_lock_version(p_version_id uuid)
returns public.tpl_version
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
begin
  select * into v from public.tpl_version where id = p_version_id for update;
  if not found then
    raise exception '找不到這個範本版本' using errcode = 'P0002';
  end if;
  return v;
end;
$$;
comment on function public.tpl_lock_version(uuid) is '鎖住並取出一個範本版本（for update），同一版的寫入一個一個來；找不到丟 P0002。';
revoke execute on function public.tpl_lock_version(uuid) from public, anon, authenticated;

create function public.tpl_log(p_template_id uuid, p_no integer, p_kind text, p_reason text default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.tpl_event (template_id, version_no, kind, reason, by, by_name)
  values (p_template_id, p_no, p_kind, p_reason, public.current_emp_id(), public.tpl_my_name());
  update public.tpl_template
     set updated_at = now(), updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = p_template_id;
$$;
comment on function public.tpl_log(uuid, integer, text, text) is '記一筆版本歷程（tpl_event），同時更新範本的最後異動。';
revoke execute on function public.tpl_log(uuid, integer, text, text) from public, anon, authenticated;

-- 新增範本、存內容 -----------------------------------------------------------------------------------------

create function public.tpl_create_template(p_category_id uuid, p_code text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t_id uuid;
begin
  if not (public.is_audit_admin() or cardinality(public.my_staff_plant_ids()) > 0) then
    raise exception '只有稽核主管、系統維護員與有負責廠區的稽核人員能新增自評範本' using errcode = '42501', hint = 'not_template_editor';
  end if;
  if p_category_id is null or not exists (select 1 from public.tpl_category where id = p_category_id) then
    raise exception '請選評估類別' using errcode = '23514', hint = 'category_required';
  end if;
  if exists (select 1 from public.tpl_template where code = btrim(p_code)) then
    raise exception '編號 % 已經有了', btrim(p_code) using errcode = '23505', hint = 'code_taken';
  end if;
  insert into public.tpl_template (code, name, category_id, updated_by, updated_by_name)
  values (btrim(p_code), btrim(p_name), p_category_id, public.current_emp_id(), public.tpl_my_name())
  returning id into t_id;
  insert into public.tpl_version (template_id, no, created_by, created_by_name, updated_by, updated_by_name)
  values (t_id, 1, public.current_emp_id(), public.tpl_my_name(), public.current_emp_id(), public.tpl_my_name());
  perform public.tpl_log(t_id, 1, 'created');
  return t_id;
end;
$$;
comment on function public.tpl_create_template(uuid, text, text) is
  '新增自評範本，同時建立第 1 版（編修中，內容空白）。評估類別必選（Q158 (6)）。';
revoke execute on function public.tpl_create_template(uuid, text, text) from public, anon;
grant execute on function public.tpl_create_template(uuid, text, text) to authenticated;

create function public.tpl_save_version(p_version_id uuid, p_expected timestamptz, p_element_unit_id uuid, p_sections jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
  is_cycle boolean;
  sec jsonb;
  cp jsonb;
  s_pos integer := 0;
  c_pos integer;
  u_pos integer;
  s_id uuid;
  c_id uuid;
  unit_id text;
  stamp timestamptz;
begin
  v := public.tpl_lock_version(p_version_id);
  perform public.tpl_require_editor(v.template_id);
  if v.status <> 'editing' then
    raise exception '只有編修中的版本能修改' using errcode = '23514', hint = 'not_editing';
  end if;
  if v.updated_at is distinct from p_expected then
    raise exception '這一版剛被別人改過，請重新整理' using errcode = '22023', hint = 'stale';
  end if;
  is_cycle := public.tpl_units_per_point(v.template_id);

  delete from public.tpl_section where version_id = v.id;
  for sec in select * from jsonb_array_elements(coalesce(p_sections, '[]'::jsonb)) loop
    s_pos := s_pos + 1;
    insert into public.tpl_section (version_id, key, position, name, level, code)
    values (v.id, coalesce((sec->>'key')::uuid, gen_random_uuid()), s_pos, coalesce(btrim(sec->>'name'), ''),
            coalesce((sec->>'level')::smallint, 1), nullif(btrim(coalesce(sec->>'code', '')), ''))
    returning id into s_id;
    c_pos := 0;
    for cp in select * from jsonb_array_elements(coalesce(sec->'points', '[]'::jsonb)) loop
      c_pos := c_pos + 1;
      insert into public.tpl_control_point (section_id, key, position, text, code, is_reverse)
      values (s_id, coalesce((cp->>'key')::uuid, gen_random_uuid()), c_pos, coalesce(cp->>'text', ''),
              nullif(btrim(coalesce(cp->>'code', '')), ''), coalesce((cp->>'is_reverse')::boolean, false))
      returning id into c_id;
      if is_cycle then
        u_pos := 0;
        -- 照畫面的順序，重複的只留第一個。
        for unit_id in select x.value from jsonb_array_elements_text(coalesce(cp->'unit_ids', '[]'::jsonb)) with ordinality x (value, ord)
                       group by x.value order by min(x.ord) loop
          u_pos := u_pos + 1;
          insert into public.tpl_control_point_unit (control_point_id, position, assessing_unit_id) values (c_id, u_pos, unit_id::uuid);
        end loop;
      end if;
    end loop;
  end loop;

  update public.tpl_version
     set element_unit_id = case when is_cycle then null else p_element_unit_id end,
         updated_at = clock_timestamp(), updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = v.id
  returning updated_at into stamp;
  update public.tpl_template
     set updated_at = stamp, updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = v.template_id;
  return stamp;
end;
$$;
comment on function public.tpl_save_version(uuid, timestamptz, uuid, jsonb) is
  '存一個編修中版本的整份內容：p_sections = [{key,name,level,code,points:[{key,text,code,is_reverse,unit_ids}]}]，'
  '依陣列順序編位置。p_expected 是畫面讀到的 updated_at，不同就拒絕（22023 stale）；回傳新的 updated_at。'
  '要素類存 p_element_unit_id、不存控制要點單位；控制作業相反（Q158 (6)）。';
revoke execute on function public.tpl_save_version(uuid, timestamptz, uuid, jsonb) from public, anon;
grant execute on function public.tpl_save_version(uuid, timestamptz, uuid, jsonb) to authenticated;

-- 版本的生命週期 -------------------------------------------------------------------------------------------

create function public.tpl_copy_version(p_version_id uuid, p_note text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  src public.tpl_version;
  new_id uuid;
  new_no integer;
  s record;
  s_new uuid;
  c record;
  c_new uuid;
begin
  src := public.tpl_lock_version(p_version_id);
  perform public.tpl_require_editor(src.template_id);
  -- 同一份範本的版本一個一個來：鎖範本列，兩個人同時複製只有一個成功。
  perform 1 from public.tpl_template where id = src.template_id for update;
  if src.status not in ('effective', 'retired') then
    raise exception '只有生效或停用的版本能複製成下一版' using errcode = '23514', hint = 'not_copyable';
  end if;
  if exists (select 1 from public.tpl_version where template_id = src.template_id and status in ('editing', 'pending')) then
    raise exception '這份範本已經有編修中或待核定的版本' using errcode = '23514', hint = 'open_version_exists';
  end if;
  if coalesce(btrim(p_note), '') = '' then
    raise exception '請填改版說明' using errcode = '23514', hint = 'note_required';
  end if;
  select max(no) + 1 into new_no from public.tpl_version where template_id = src.template_id;
  insert into public.tpl_version (template_id, no, from_no, note, element_unit_id, created_by, created_by_name, updated_by, updated_by_name)
  values (src.template_id, new_no, src.no, btrim(p_note), src.element_unit_id,
          public.current_emp_id(), public.tpl_my_name(), public.current_emp_id(), public.tpl_my_name())
  returning id into new_id;
  for s in select * from public.tpl_section where version_id = src.id order by position loop
    insert into public.tpl_section (version_id, key, position, name, level, code)
    values (new_id, s.key, s.position, s.name, s.level, s.code) returning id into s_new;
    for c in select * from public.tpl_control_point where section_id = s.id order by position loop
      insert into public.tpl_control_point (section_id, key, position, text, code, is_reverse)
      values (s_new, c.key, c.position, c.text, c.code, c.is_reverse) returning id into c_new;
      insert into public.tpl_control_point_unit (control_point_id, position, assessing_unit_id)
      select c_new, u.position, u.assessing_unit_id from public.tpl_control_point_unit u where u.control_point_id = c.id;
    end loop;
  end loop;
  perform public.tpl_log(src.template_id, new_no, 'copied', btrim(p_note));
  return new_no;
end;
$$;
comment on function public.tpl_copy_version(uuid, text) is
  '把生效或停用的版本複製成下一版（編修中），改版說明必填（Q158 (2)）；同一份範本已有編修中或待核定的版本就拒絕。';
revoke execute on function public.tpl_copy_version(uuid, text) from public, anon;
grant execute on function public.tpl_copy_version(uuid, text) to authenticated;

-- 送核定與核定前的檢查；有問題丟 23514，hint 是第一個問題的代號。
create function public.tpl_check_complete(p_version public.tpl_version)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  is_cycle boolean;
begin
  is_cycle := public.tpl_units_per_point(p_version.template_id);
  if not exists (select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id where s.version_id = p_version.id) then
    raise exception '至少要有一個控制要點' using errcode = '23514', hint = 'no_points';
  end if;
  if exists (select 1 from public.tpl_section s where s.version_id = p_version.id and btrim(s.name) = '') then
    raise exception '有章節沒有名稱' using errcode = '23514', hint = 'blank_section';
  end if;
  if exists (select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id
             where s.version_id = p_version.id and btrim(cp.text) = '') then
    raise exception '有控制要點是空白的' using errcode = '23514', hint = 'blank_point';
  end if;
  if is_cycle and exists (
       select 1 from public.tpl_control_point cp join public.tpl_section s on s.id = cp.section_id
       where s.version_id = p_version.id
         and not exists (select 1 from public.tpl_control_point_unit u where u.control_point_id = cp.id)) then
    raise exception '有控制要點還沒指定自評單位' using errcode = '23514', hint = 'unit_missing';
  end if;
  if not is_cycle and p_version.element_unit_id is null then
    raise exception '還沒指定這份範本由哪個自評單位作答' using errcode = '23514', hint = 'element_unit_missing';
  end if;
end;
$$;
comment on function public.tpl_check_complete(public.tpl_version) is
  '送核定與核定前的檢查（Q158 (2)）：至少一個控制要點、章節有名稱、控制要點不空白、自評單位都有指定；不合就丟 23514，hint 是問題代號。';
revoke execute on function public.tpl_check_complete(public.tpl_version) from public, anon, authenticated;

create function public.tpl_submit_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
begin
  v := public.tpl_lock_version(p_version_id);
  perform public.tpl_require_editor(v.template_id);
  if v.status <> 'editing' then
    raise exception '只有編修中的版本能送核定' using errcode = '23514', hint = 'not_editing';
  end if;
  perform public.tpl_check_complete(v);
  update public.tpl_version
     set status = 'pending', submitted_at = now(), submitted_by = public.current_emp_id(), submitted_by_name = public.tpl_my_name(),
         updated_at = clock_timestamp(), updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = v.id;
  perform public.tpl_log(v.template_id, v.no, 'submitted');
end;
$$;
comment on function public.tpl_submit_version(uuid) is
  '送核定：編修中 → 待核定，內容鎖住。稽核主管、系統維護員自己改的也要送（Q158 (2)）。先檢查內容完整（tpl_check_complete）。';
revoke execute on function public.tpl_submit_version(uuid) from public, anon;
grant execute on function public.tpl_submit_version(uuid) to authenticated;

create function public.tpl_approve_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
  old_no integer;
begin
  perform public.tpl_require_approver();
  v := public.tpl_lock_version(p_version_id);
  if v.status <> 'pending' then
    raise exception '只有待核定的版本能核定' using errcode = '23514', hint = 'not_pending';
  end if;
  perform public.tpl_check_complete(v);
  update public.tpl_version set status = 'retired', retired_at = now()
   where template_id = v.template_id and status = 'effective'
  returning no into old_no;
  update public.tpl_version
     set status = 'effective', approved_at = now(), approved_by = public.current_emp_id(), approved_by_name = public.tpl_my_name(),
         updated_at = clock_timestamp(), updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = v.id;
  perform public.tpl_log(v.template_id, v.no, 'approved');
  if old_no is not null then
    perform public.tpl_log(v.template_id, old_no, 'retired');
  end if;
end;
$$;
comment on function public.tpl_approve_version(uuid) is
  '核定生效：待核定 → 生效，原本生效的那一版自動停用（Q158 (1)）。只有稽核主管與系統維護員。';
revoke execute on function public.tpl_approve_version(uuid) from public, anon;
grant execute on function public.tpl_approve_version(uuid) to authenticated;

create function public.tpl_reject_version(p_version_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
begin
  perform public.tpl_require_approver();
  v := public.tpl_lock_version(p_version_id);
  if v.status <> 'pending' then
    raise exception '只有待核定的版本能退回' using errcode = '23514', hint = 'not_pending';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception '請寫退回原因' using errcode = '23514', hint = 'reason_required';
  end if;
  update public.tpl_version
     set status = 'editing', submitted_at = null, submitted_by = null, submitted_by_name = null,
         updated_at = clock_timestamp(), updated_by = public.current_emp_id(), updated_by_name = public.tpl_my_name()
   where id = v.id;
  perform public.tpl_log(v.template_id, v.no, 'rejected', btrim(p_reason));
end;
$$;
comment on function public.tpl_reject_version(uuid, text) is '退回：待核定 → 編修中，原因必填（Q158 (1)）。只有稽核主管與系統維護員。';
revoke execute on function public.tpl_reject_version(uuid, text) from public, anon;
grant execute on function public.tpl_reject_version(uuid, text) to authenticated;

create function public.tpl_delete_version(p_version_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.tpl_version;
begin
  v := public.tpl_lock_version(p_version_id);
  perform public.tpl_require_editor(v.template_id);
  if v.status <> 'editing' then
    raise exception '只有編修中的版本能刪除' using errcode = '23514', hint = 'not_editing';
  end if;
  if not exists (select 1 from public.tpl_version where template_id = v.template_id and id <> v.id) then
    delete from public.tpl_template where id = v.template_id;
    return true;
  end if;
  delete from public.tpl_version where id = v.id;
  perform public.tpl_log(v.template_id, v.no, 'deleted');
  return false;
end;
$$;
comment on function public.tpl_delete_version(uuid) is
  '刪除編修中的版本；它是這份範本唯一的版本（從沒生效過）就連範本一起刪，回傳 true。';
revoke execute on function public.tpl_delete_version(uuid) from public, anon;
grant execute on function public.tpl_delete_version(uuid) to authenticated;

-- 選用與發起預覽 -------------------------------------------------------------------------------------------

create function public.tpl_selection_for(p_year integer)
returns table (plant_id uuid, category_id uuid, template_id uuid, not_applicable boolean, source_year integer)
language sql
stable
set search_path = public
as $$
  select s.plant_id, s.category_id, s.template_id, s.not_applicable, s.year
  from public.tpl_selection s
  where s.year = (select max(y.year) from public.tpl_selection_year y where y.year <= p_year)
$$;
comment on function public.tpl_selection_for(integer) is
  '某年度實際的範本選用：這一年有自己的選用就是它，否則沿用最近的前一個有選用的年度（source_year 標出是哪一年）。';
revoke execute on function public.tpl_selection_for(integer) from public, anon;
grant execute on function public.tpl_selection_for(integer) to authenticated;

create function public.tpl_set_selection(p_year integer, p_plant_id uuid, p_category_id uuid, p_template_id uuid,
                                         p_not_applicable boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  src integer;
begin
  if not public.tpl_can_select(p_plant_id) then
    raise exception '只有稽核主管、系統維護員，或負責這個廠區的稽核人員能改它的範本選用' using errcode = '42501', hint = 'not_selector';
  end if;
  if p_year is null or p_year <= 0 then
    raise exception '年度不正確' using errcode = '22023';
  end if;
  if p_template_id is not null and coalesce(p_not_applicable, false) then
    raise exception '選了範本就不能同時標本廠沒有' using errcode = '22023';
  end if;
  if p_template_id is not null
     and not exists (select 1 from public.tpl_template where id = p_template_id and category_id = p_category_id) then
    raise exception '這份範本不屬於這個評估類別' using errcode = '23514', hint = 'wrong_category';
  end if;
  if exists (select 1 from public.tpl_launch where year = p_year and plant_id = p_plant_id and category_id = p_category_id) then
    raise exception '這個年度這個廠區的這張表已經發起，不能再換範本' using errcode = '23514', hint = 'launched';
  end if;
  -- 這一年第一次改：先把沿用的那一年整份複製過來，之後各年獨立（Q158 (4)）。同時開兩個分頁也只複製一次。
  lock table public.tpl_selection_year in share row exclusive mode;
  if not exists (select 1 from public.tpl_selection_year where year = p_year) then
    select max(year) into src from public.tpl_selection_year where year < p_year;
    insert into public.tpl_selection_year (year) values (p_year);
    if src is not null then
      insert into public.tpl_selection (year, plant_id, category_id, template_id, not_applicable, updated_at, updated_by, updated_by_name)
      select p_year, s.plant_id, s.category_id, s.template_id, s.not_applicable, s.updated_at, s.updated_by, s.updated_by_name
      from public.tpl_selection s where s.year = src;
    end if;
  end if;
  if p_template_id is null and not coalesce(p_not_applicable, false) then
    delete from public.tpl_selection where year = p_year and plant_id = p_plant_id and category_id = p_category_id;
  else
    insert into public.tpl_selection (year, plant_id, category_id, template_id, not_applicable, updated_by, updated_by_name)
    values (p_year, p_plant_id, p_category_id, p_template_id, p_template_id is null, public.current_emp_id(), public.tpl_my_name())
    on conflict (year, plant_id, category_id) do update
      set template_id = excluded.template_id, not_applicable = excluded.not_applicable,
          updated_at = now(), updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name;
  end if;
end;
$$;
comment on function public.tpl_set_selection(integer, uuid, uuid, uuid, boolean) is
  '改某年度某廠區某評估類別的範本選用：p_template_id 選一份範本；p_not_applicable 標本廠沒有這份自評項目；兩者都沒有就是未選用。'
  '已發起的格子（tpl_launch）不能改（Q158 (4)）。';
revoke execute on function public.tpl_set_selection(integer, uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.tpl_set_selection(integer, uuid, uuid, uuid, boolean) to authenticated;

create function public.tpl_launch_preview(p_year integer)
returns table (plant_id uuid, category_id uuid, template_id uuid, version_no integer, problem text)
language sql
stable
set search_path = public
as $$
  select p.id, c.id, coalesce(l.template_id, s.template_id), coalesce(l.version_no, v.no),
         case when l.year is not null then 'launched' when s.template_id is null then 'unset' when v.no is null then 'no_effective' end
  from public.plant p
  cross join public.tpl_category c
  left join public.tpl_launch l on l.year = p_year and l.plant_id = p.id and l.category_id = c.id
  left join public.tpl_selection_for(p_year) s on s.plant_id = p.id and s.category_id = c.id
  left join public.tpl_version v on v.template_id = s.template_id and v.status = 'effective'
  -- 本廠沒有這份自評項目的不列（使用者 2026-12-01）
  where l.year is not null or not coalesce(s.not_applicable, false)
$$;
comment on function public.tpl_launch_preview(integer) is
  '發起預覽（Q158 (9)）：每個廠區 × 評估類別會用哪份範本的第幾版，或為什麼不能發起（launched 這一年已發起、'
  'unset 未選用、no_effective 範本沒有生效版本）。標成本廠沒有的不列。'
  '只讀，不寫自評表；切換前新頁的發起只到這裡。';
revoke execute on function public.tpl_launch_preview(integer) from public, anon;
grant execute on function public.tpl_launch_preview(integer) to authenticated;
