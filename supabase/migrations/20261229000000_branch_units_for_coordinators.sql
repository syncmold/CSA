-- 簽核設定取代簽核流程管理與指派簽核人（Q164）：廠區管理員在簽核設定看自己廠區的流程，分流卡片要照題庫用到的
-- 自評單位排。branch_units 原本以呼叫者身分算（20261111000000：當時只有看得到設定的人讀得到流程），廠區管理員讀不到
-- 題庫內容（章節、控制要點），「題庫用到的單位」會是空的，每條分流都被當成「題庫沒用到」。改成和 launch_check
-- （20261215000000）一樣以擁有者身分算，只回給本來就讀得到這條流程的人（看得到設定的人、這一廠的廠區管理員），
-- 其他人拿到空陣列。內容與排序不變；以擁有者身分算，所以題庫照資料表上這條流程的 template_id 讀，不信呼叫端傳進來的列。

create or replace function public.branch_units(r public.approval_route)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with route as (
    select ar.id, ar.template_id from public.approval_route ar
    where ar.id = r.id
      and ((select public.can_read_settings()) or ar.id = any ((select public.my_coordinated_route_ids())::uuid[]))
  ),
  used as (
    select o.assessing_unit_id as unit_id, o.first_seen from route, public.template_unit_order(route.template_id) o
  ),
  extra as (
    select branch_unit_id as unit_id, min(position) as pos
    from public.route_step
    where route_id = (select id from route) and branch_unit_id is not null
      and branch_unit_id not in (select unit_id from used)
    group by branch_unit_id
  ),
  listed as (
    select unit_id, true as in_template, 0 as grp, first_seen, null::integer as pos from used
    union all
    select unit_id, false, 1, null, pos from extra
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('id', u.id, 'name', u.name, 'in_template', l.in_template)
    order by l.grp, l.first_seen, l.pos nulls last, u.name), '[]'::jsonb)
  from listed l
  join public.assessing_unit u on u.id = l.unit_id
$$;
comment on function public.branch_units(public.approval_route) is
  '流程的分流卡片：[{id,name,in_template}]，題庫的單位依紙本順序在前；PostgREST 計算欄位。以擁有者身分算，只回給看得到設定的人與這一廠的廠區管理員（Q164）。';
revoke execute on function public.branch_units(public.approval_route) from public, anon;
grant execute on function public.branch_units(public.approval_route) to authenticated;
