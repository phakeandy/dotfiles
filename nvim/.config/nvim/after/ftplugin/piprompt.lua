-- pi 的临时 prompt 文件（见 ftdetect/piprompt.lua）。高亮走 syntax/piprompt.vim。
vim.bo.commentstring = '<!-- %s -->'
-- markdown 的行内 text object 跟着走（它们挂在 FileType markdown 上）
require('config.mdtextobj').setup_buffer(0)

-- 写完就交给 pi：pi 阻塞在 $EDITOR 上，读到文件内容后会把整个临时目录删掉，
-- 所以必须写一次然后 wipe，不能只是 :q。
vim.keymap.set('n', '<leader>d', function()
  if not pcall(vim.cmd, 'write') then return end
  vim.cmd('bwipeout')
end, { buffer = true, desc = '写回 prompt 并交还给 pi' })
