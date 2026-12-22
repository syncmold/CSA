-- 單題「不適用」不用再填滿意度與內控設計（Q189，修訂 Q157 (3) 的「單題勾不適用照舊要選滿意度」）。
--
--   規則   執行情形／評估結果選「不適用」就算這題答完，滿意度與內控設計（控制活動類）不填。「無此情形」照舊都要填：
--          控制存在，只是今年沒發生。
--   寫入   選了「不適用」的答案，寫入時一律把這兩欄清成空值，還開著的舊分頁送來舊的值也一樣。
--   檢查   只改 answer_is_complete：首頁的已答 a／b 題、送出與主管核准的「未作答」都讀它。這兩欄既然是空的，
--          「需要加強／不滿意／無內控規範要寫改善措施」自然不會用在「不適用」的題上。

create or replace function public.answer_is_complete(
  p_layout        public.template_layout,
  p_design        public.design_status,
  p_execution     public.execution_status,
  p_satisfaction  public.satisfaction_level
)
returns boolean
language sql
immutable
as $$
  select p_execution is not null
     and (p_execution = 'not_applicable'
          or (p_satisfaction is not null and (p_layout <> 'control_activity' or p_design is not null)))
$$;
comment on function public.answer_is_complete(public.template_layout, public.design_status, public.execution_status, public.satisfaction_level) is
  '一題（控制要點 × 自評單位）算不算答完：執行情形選「不適用」就算（Q189）；其他要執行情形與滿意度都有，控制活動類還要有內控設計。送出的「未作答」與首頁的已答題數共用。';

create function public.clear_not_applicable_answer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.execution = 'not_applicable' then
    new.design := null;
    new.satisfaction := null;
  end if;
  return new;
end
$$;
comment on function public.clear_not_applicable_answer() is '選「不適用」的答案不留滿意度與內控設計（Q189）。';
revoke execute on function public.clear_not_applicable_answer() from public, anon, authenticated;

create trigger assessment_answer_clear_not_applicable
  before insert or update on public.assessment_answer
  for each row execute function public.clear_not_applicable_answer();

-- 還沒結案的自評表裡，已經選「不適用」又選了滿意度或內控設計的題：清掉這兩欄，不然畫面反灰、送出卻可能還要改善措施。
-- 不是誰改了答案，所以不動最後修改人，也不記進答案修改紀錄（停用觸發程序）。已結案的照簽核當時的內容保留。
alter table public.assessment_answer disable trigger user;
update public.assessment_answer ans
   set design = null, satisfaction = null
  from public.assessment a
 where a.id = ans.assessment_id
   and a.status <> 'closed'
   and ans.execution = 'not_applicable'
   and (ans.design is not null or ans.satisfaction is not null);
alter table public.assessment_answer enable trigger user;
