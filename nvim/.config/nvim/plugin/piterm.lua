-- 切到跑 pi 的那个 :terminal 窗口时，直接进终端（insert）模式。
--
-- 判定靠缓冲区名：`:terminal pi` 的缓冲区名是
--   term://~/dotfiles//12345:pi
-- TermOpen 时认出来就打上 b:pi_term，之后切窗口只看这个标记。
-- 在普通 shell 终端里手敲 pi 起的进程认不出来，那种情况手动 `:let b:pi_term = 1`，
-- 或者干脆用 `:Pi`（下面是命令）来起。
local group = vim.api.nvim_create_augroup('PiTerm', { clear = true })

local function is_pi(buf)
  return vim.bo[buf].buftype == 'terminal' and vim.b[buf].pi_term == true
end

-- term://<cwd>//<pid>:<cmd> 里的 cmd 是不是 pi
local function looks_like_pi(buf)
  local cmd = vim.api.nvim_buf_get_name(buf):match('^term://.*//%d+:(.*)$')
  return cmd ~= nil and (cmd == 'pi' or cmd:match('^pi%s') ~= nil)
end

vim.api.nvim_create_autocmd('TermOpen', {
  group = group,
  callback = function(ev)
    if looks_like_pi(ev.buf) then vim.b[ev.buf].pi_term = true end
  end,
})

-- 窗口/缓冲区一进来就 startinsert；在终端缓冲区里它等价于进终端模式。
-- 用 mode() 挡一下，免得已经处在终端模式时重复触发把按键吃掉。
vim.api.nvim_create_autocmd({ 'BufEnter', 'WinEnter' }, {
  group = group,
  callback = function(ev)
    if is_pi(ev.buf) and vim.fn.mode() ~= 't' then vim.cmd.startinsert() end
  end,
})

-- 不想记 `:terminal pi` 的话用这个：:Pi 当前窗口，:Pi! 新 tab。
vim.api.nvim_create_user_command('Pi', function(opts)
  if opts.bang then vim.cmd('tabnew') end
  vim.cmd('terminal pi')
end, { bang = true, desc = '在终端里跑 pi' })
