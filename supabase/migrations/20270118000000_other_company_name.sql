-- 「其他廠區」改名「其他公司」（Q196，2026-12-24 使用者決定；接續 Q139、Q175）：CSA 自己的廠區 OTHER 收的是 OMS 沒有的
-- 境外子公司，叫「廠區」不對。
--   代碼   OTHER 不變、照舊不給人看（範本適用廠區、OMS 比對、指派表匯入都拿它對照）。
--   名稱   廠區名稱與公司名稱（PDF 抬頭）都改；已發出的自評表讀當下的名稱，匯出的 PDF 跟著改。
--   譯文   越南文、泰文介面以中文名稱為鍵查譯文（Q186），補上新名稱的。舊名稱的留著：已發出的全廠區彙整凍結的是當時的
--          名稱（Q174），還要拿它查譯文。

update public.plant set name = '其他公司'
 where factory_code = 'OTHER' and name = '其他廠區';

update public.company c set name = '其他公司'
 where c.name = '其他廠區'
   and not exists (select 1 from public.company o where o.name = '其他公司');

insert into public.content_translation (lang, source, text) values
  ('vi', '其他公司', 'Các công ty khác'),
  ('th', '其他公司', 'บริษัทอื่น')
on conflict (lang, source) do nothing;

comment on table public.plant_year_note is
  '廠區某一年度的備註（其他公司：這一年是哪些境外公司做自評）；沒有備註就沒有這一列。只經函式讀寫。';
