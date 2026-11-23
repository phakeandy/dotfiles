-- pi 的 Ctrl-G 会把 prompt 写成 /tmp/pi-editor-XXXX/prompt.md 再 spawn $EDITOR。
-- 这类文件的扩展名是 .md，但它是「prompt 编辑器」而不是普通 markdown：
-- 有自己的键位（<leader>d 写回并交还给 pi），所以给它一个独立 filetype。
--
-- 用户自定义 pattern 的优先级高于扩展名：这里命中之后就不会再被 %.md 抢成
-- markdown。（filetype.lua 的顺序是 精确文件名 → pattern → 扩展名。）
-- buffer 级别的逻辑放 after/ftplugin/piprompt.lua，flatten 那层不再管键位。
vim.filetype.add({
  pattern = {
    -- 含 '/' 的 pattern 匹配完整路径；vim.filetype.add 会自己加上 ^...$，
    -- 所以这里不要写 $（会变成本义字符）。
    ['/tmp/pi%-editor%-[^/]+/prompt%.md'] = 'piprompt',
  },
})
