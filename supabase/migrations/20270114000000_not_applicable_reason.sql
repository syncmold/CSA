-- 單題「不適用」要寫說明（Q190）：要素類寫在補充說明，控制活動類寫在改善措施欄。
--
--   檢查   送出與主管核准（answer_violations，兩處共用）多一條 reason_required。暫存不檢查，已答題數也不變，和改善措施一樣。
--   空白   只有空白（含全形空白、換行）算沒寫，改善措施也一樣；原本只認半形空白，和畫面的判斷不一致。
--   不影響 整組不適用的題（說明寫在題組，Q157）、已結案的自評表。

create or replace function public.answer_violations(p_assessment_id uuid, p_unit_name text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with points as (
    select cp.id, sec.position as section_position, cp.position, cp.is_reverse,
           ans.design, ans.execution, ans.satisfaction, nullif(btrim(ans.improvement, E' \t\r\n\u00a0\u3000'), '') as improvement
    from public.assessment_control_point_unit u
    join public.assessment_control_point cp on cp.id = u.control_point_id
    join public.assessment_section sec on sec.id = cp.section_id
    left join public.assessment_answer ans
      on ans.control_point_id = u.control_point_id and ans.assessing_unit_name = u.assessing_unit_name
    where u.assessment_id = p_assessment_id and u.assessing_unit_name = p_unit_name
      and not public.is_section_not_applicable(u.control_point_id, u.assessing_unit_name)
  ),
  violations as (
    select sec.position as section_position, 0 as position, 0 as rule_order,
           jsonb_build_object('kind', 'section', 'section_id', n.section_id, 'section_position', sec.position,
                              'assessing_unit_name', n.assessing_unit_name, 'rule', 'note_required') as v
    from public.assessment_section_na n
    join public.assessment_section sec on sec.id = n.section_id
    where n.assessment_id = p_assessment_id and n.assessing_unit_name = p_unit_name
      and n.not_applicable and nullif(btrim(n.note), '') is null
    union all
    select section_position, position, 1,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'unanswered')
    from points
    where not public.answer_is_complete((select template_layout from public.assessment where id = p_assessment_id),
                                        design, execution, satisfaction)
    union all
    select section_position, position, 2,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'improvement_required')
    from points
    -- 反向題（Q148）：執行情形答「是」才要填，答「否」不用；其餘照舊。
    where (execution = (case when is_reverse then 'yes' else 'no' end)::public.execution_status
           or design = 'no_rule' or satisfaction in ('needs_improvement', 'dissatisfied'))
      and improvement is null
    union all
    -- 不適用要寫原因（Q190）。選了不適用的題沒有內控設計與滿意度（Q189），不會同時違反上一條。
    select section_position, position, 3,
           jsonb_build_object('kind', 'control_point', 'control_point_id', id, 'section_position', section_position,
                              'position', position, 'rule', 'reason_required')
    from points
    where execution = 'not_applicable' and improvement is null
  )
  select jsonb_agg(v order by section_position, position, rule_order) from violations
$$;
comment on function public.answer_violations(uuid, text) is
  '內部用：一個自評單位的違規清單（未作答、該填改善措施沒填、不適用沒寫說明、整組不適用沒填說明），依紙本順序；沒有違規是空值。送出與主管核准共用。';
