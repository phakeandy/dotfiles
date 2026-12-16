"   ,d + 空格/回车/Esc  →  2026-12-11
"   ,d + <C-]>           →  同一个日期，但不多插那个触发字符
iabbrev ,d <C-R>=strftime('%Y-%m-%d')<CR>
