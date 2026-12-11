-- 自評彙整（Q174）：全廠區的「集團整體自評結論」改成不勾選，由稽核主管直接寫說明（2026-12-11 使用者指定）。
-- 廠區的彙整照舊：選「尚屬滿意／除下列事項外，尚屬滿意」，說明可寫可不寫（除下列事項外必填）。

alter table public.plant_summary alter column conclusion drop not null;
-- 改版前發出的全廠區（如果有）：勾選過的結論不再顯示。
update public.plant_summary set conclusion = null where plant_id is null and conclusion is not null;
alter table public.plant_summary add constraint plant_summary_plant_has_conclusion
  check (plant_id is null or conclusion is not null);
comment on column public.plant_summary.conclusion is
  '稽核主管發出時選的整體結論；全廠區（plant_id null）不選，結論寫在發出那一筆簽核紀錄的說明。';

create or replace function public.summary_issue(p_year integer, p_factory_code text, p_comment text default null, p_conclusion text default null)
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
  if v_all then
    -- 集團整體自評結論不勾選，由稽核主管直接寫說明。
    if v_comment is null then
      raise exception '要寫集團整體自評結論' using errcode = 'P0001', hint = 'statement_required';
    end if;
  else
    if p_conclusion is null or p_conclusion not in ('satisfied', 'satisfied_except') then
      raise exception '要選整體結論' using errcode = 'P0001', hint = 'conclusion_required';
    end if;
    if p_conclusion = 'satisfied_except' and v_comment is null then
      raise exception '「除下列事項外」要寫說明' using errcode = 'P0001', hint = 'exceptions_required';
    end if;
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
          case when v_all then null else p_conclusion end,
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
  '說明就是意見）。廠區代碼 ALL＝全廠區：不選結論，集團整體自評結論由稽核主管直接寫在說明（必填），每個廠區的彙整都要已經發出。存內容快照。'
  '只給稽核主管與系統維護員。Q174。';
