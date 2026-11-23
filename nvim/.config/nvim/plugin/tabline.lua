---@param n number
local function goto_tab(n) end

-- <leader>1 … <leader>9：按 tabline 上显示的数字跳过去。
-- 只占 leader 后面的数字，`3j` 这种 count 完全不受影响。
for i = 1, 9 do
  vim.keymap.set('n', '<leader>' .. i, function()
    if i <= vim.fn.tabpagenr('$') then vim.cmd('tabnext ' .. i) end
  end, { desc = 'Go to tab ' .. i })
end
