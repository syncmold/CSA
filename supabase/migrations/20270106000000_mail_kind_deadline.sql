-- 通知信多一種：截止日提醒（Q176）。新的 enum 值要在自己的 migration 裡先加，下一個檔才能用它。
alter type public.mail_kind add value if not exists 'deadline';
