-- <BS> 重放上一次"非编辑动作"（Nvim 0.13 的 CmdAtom 事件）。
-- 取自 justinmk/config，见 :help action-repeat。修改类动作仍由内置 . 重复。

if vim.fn.exists('##CmdAtom') ~= 1 then return end

local last ---@type vim.event.cmdatom.data?
local just_pressed = false -- 跳过 <BS> 自己触发的 atom

vim.api.nvim_create_autocmd('CmdAtom', {
  callback = function(ev)
    local a = ev.data
    if just_pressed then
      just_pressed = false
    elseif
      not a.changed
      and a.keys ~= ''
      and a.type ~= 'insert'
      and not (a.lhs or ''):match('^[hjkl:]$')
    then
      last = a
    end
  end,
})

local function repeat_last()
  just_pressed = true
  vim.schedule(function()
    if last then
      vim.api.nvim_feedkeys(last.keys or last.lhs, last.keys and 'n' or 'm', false)
    end
  end)
end

-- 老终端里 <BS> 就是 <C-h>，两个都映射。
-- vim.keymap.set('n', '<BS>', repeat_last)
-- vim.keymap.set('n', '<C-h>', repeat_last)
vim.keymap.set('n', ',', repeat_last)
