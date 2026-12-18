-- 查到的人連主檔廠區一起記（Q182，#264）。
--
-- #218 的 record_people 只記姓名：權限管理「加入人員」查人時，後端先把這個人寫進員工參照（只有姓名），
-- add_access_members 接著遇到已經有的那一列只改角色，畫面送來的廠區就沒寫進去；指派表匯入也一樣。結果廠區只剩
-- 本人登入換證時才寫，名單上沒登入過的人廠區都是空的。OMS 的專用查詢通道本來就回在職者的主檔廠區，這裡一起記下。
--
-- 廠區以 OMS 為準：這次有帶就覆蓋（本人登入時 record_login 一樣以 OMS 的主檔廠區覆蓋），沒帶就留著原本的（同
-- record_login，20261216000000）。角色、檢視廠區、最後登入照舊不動；權限異動紀錄只看角色與檢視廠區，所以記廠區不會
-- 多一筆紀錄（Q98 (7)：姓名與廠區只是顯示用的快照，不算異動）。
--
-- add_access_members 另外加一道保險：已經有這一列、姓名或廠區還是空的時候，補上畫面送來的值（record_people 沒記成時，
-- 例如後端寫入失敗只留 log，也不會再回到加入後廠區是空的）。函式其餘照 20261203000001 原樣。

create or replace function public.record_people(p_people jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.employee_ref as e (emp_id, name, factory_code)
  select distinct on (btrim(p ->> 'emp_id')) btrim(p ->> 'emp_id'), btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'factory_code', '')), '')
    from jsonb_array_elements(p_people) p
   where btrim(coalesce(p ->> 'emp_id', '')) <> '' and btrim(coalesce(p ->> 'name', '')) <> ''
  on conflict (emp_id) do update
    set name = excluded.name,
        factory_code = coalesce(excluded.factory_code, e.factory_code)
   where e.name is distinct from excluded.name
      or (excluded.factory_code is not null and e.factory_code is distinct from excluded.factory_code)
$$;
comment on function public.record_people(jsonb) is
  '把向 OMS 查到的人的姓名與主檔廠區記進員工參照（#218、Q182）：[{emp_id, name, factory_code?}]；沒帶廠區就留著原本的。只給 CSA 後端（service_role）呼叫。';

create or replace function public.add_access_members(
  p_people jsonb,
  p_role public.audit_role,
  p_viewer_plant_ids uuid[],
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_person jsonb;
  v_emp_id text;
  v_added text[] := '{}';
  v_skipped text[] := '{}';
begin
  perform public.require_access_manager();
  -- 設成稽核主管時，先拿「接任稽核主管」的鎖再寫任何一列：判斷有沒有前任、降級前任都在鎖裡，同時有人降級別的稽核主管
  -- （guard_last_holder 拿同一把鎖）也只會排隊，不會漏記或互卡（deadlock）。
  if p_role = 'audit_admin' then
    perform pg_advisory_xact_lock(hashtext('csa.last_audit_admin'));
  end if;
  if jsonb_typeof(p_people) is distinct from 'array' then
    raise exception 'p_people 要是陣列' using errcode = '22023';
  end if;

  for v_person in select * from jsonb_array_elements(p_people)
  loop
    v_emp_id := upper(btrim(coalesce(v_person ->> 'emp_id', '')));
    if v_emp_id = '' then
      raise exception '工號不能空白' using errcode = '22023';
    end if;
    -- 同一批貼了兩次的工號只算一次。
    continue when v_emp_id = any(v_added) or v_emp_id = any(v_skipped);
    if exists (select 1 from public.access_allowlist where emp_id = v_emp_id) then
      v_skipped := v_skipped || v_emp_id;
      continue;
    end if;
    perform public.require_may_manage(v_emp_id, p_role);
    -- 稽核主管剛好一位：同一批不能加兩位。
    if p_role = 'audit_admin' and cardinality(v_added) > 0 then
      raise exception '稽核主管剛好一位，一次只能加入一位' using errcode = '22023', hint = 'single_audit_admin';
    end if;

    insert into public.employee_ref (emp_id, name, factory_code, audit_role, viewer_plant_ids)
    values (v_emp_id, nullif(btrim(v_person ->> 'name'), ''), nullif(btrim(v_person ->> 'factory_code'), ''),
            p_role, coalesce(p_viewer_plant_ids, '{}'))
    -- 已經有這一列（查人時 record_people 先記了、或以前來過）時，原本只改角色；姓名、廠區還是空的就補上畫面送來的 OMS 值
    -- （Q182：record_people 沒記成時的保險），已有的不動。
    on conflict (emp_id) do update set audit_role = excluded.audit_role, viewer_plant_ids = excluded.viewer_plant_ids,
      name = coalesce(public.employee_ref.name, excluded.name),
      factory_code = coalesce(public.employee_ref.factory_code, excluded.factory_code);

    insert into public.access_allowlist (emp_id, note, added_by)
    values (v_emp_id, nullif(btrim(p_note), ''), public.current_emp_id());
    v_added := v_added || v_emp_id;

    -- 先加進放行名單再降前任：「至少留一位」看得到新的稽核主管。
    if p_role = 'audit_admin' then
      perform public.hand_over_audit_admin(v_emp_id);
    end if;
  end loop;

  return jsonb_build_object('added', to_jsonb(v_added), 'skipped', to_jsonb(v_skipped));
end
$$;
comment on function public.add_access_members(jsonb, public.audit_role, uuid[], text) is
  '權限管理：把 OMS 名單上找到的人加入放行名單並設角色（Q98 (3)）；已在名單的略過。稽核主管只能加一般使用者、檢視者與稽核人員，'
  '系統維護員什麼角色都能加（Q122、#187）；加入稽核主管時前任自動降級（稽核主管剛好一位）。';
