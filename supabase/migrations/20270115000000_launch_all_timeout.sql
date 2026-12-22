-- 一次發起全部（Q191；2026-12-22 上線前健檢）：發起頁預設全選（約 300 張），一個請求裡建完全部自評表。Supabase 給
-- authenticated 的 statement_timeout 是 8 秒，本機照這個上限測，發起 304 張在 8 秒時整批被中止。
-- 只放寬發起要用的兩支函式：PostgREST 會把函式上設的 statement_timeout 套到那一次請求，其他請求照舊 8 秒。
alter function public.tpl_launch_signers(jsonb) set statement_timeout = '120s';
alter function public.tpl_launch_cycle(integer, date, jsonb, text[], boolean) set statement_timeout = '120s';
