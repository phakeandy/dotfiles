-- 在 :terminal 里再跑 nvim（`nvim file`、git commit 之类）时，把文件交回当前这个
-- Neovim 打开，而不是套出第二层 nvim。原理：flatten 用 $NVIM 找到 host 的 RPC
-- socket，guest 把文件参数发过去后自己退出（阻塞场景下则等 host 写完再退出）。
local term_buf -- pre_open 记下被文件顶掉的那个 buffer，正常情况下就是 :terminal 的终端

return {
  'willothy/flatten.nvim',
  lazy = false,
  priority = 1001,
  opts = {
    window = {
      -- 文件顶掉敲命令的那个终端窗口（当前默认值，写出来免得哪天被上游改掉）
      open = 'current',
      diff = 'tab_vsplit',
    },
    -- 不带参数的 `nvim` 照常嵌套：这时没有文件能交给 host，拦下来只会得到一个
    -- 立刻退出的 nvim。要强制 guest 等 host 关掉文件，用
    -- `nvim --cmd 'let g:flatten_wait=1' file`（见下面 should_block 的说明）。
    nest_if_no_args = true,
    -- 默认值，写出来当文档：编辑 git commit / git rebase 时 guest 会阻塞，
    -- 等 host 关掉那个文件，这样 `git commit` 不会在编辑前就返回。
    block_for = {
      gitcommit = true,
      gitrebase = true,
    },
    hooks = {
      -- pi 的 Ctrl-G 会把 prompt 写进 /tmp/pi-editor-XXXX/prompt.md，spawn $EDITOR
      -- 并阻塞到它退出（退出码 0）才读回内容，然后删掉整个临时目录。所以 guest 必须
      -- 等到 host 关掉那个 buffer：非阻塞时 guest 秒退 -> pi 读到旧内容并 rm -rf ->
      -- host 手里是个已删除的文件（E211: File ... no longer available）。
      -- 用 should_block 而不是 block_for，避免所有 markdown 文件都阻塞。
      -- （host 侧这个 buffer 的 ft 由 ftdetect/piprompt.lua 定为 piprompt，
      -- 键位/高亮在 after/ftplugin/piprompt.lua 和 syntax/piprompt.vim。）
      should_block = function(argv)
        for _, arg in ipairs(argv) do
          if arg:find('pi%-editor%-') then return true end
        end
        return false
      end,
      pre_open = function() term_buf = vim.api.nvim_get_current_buf() end,
      post_open = function(ctx)
        if not ctx.is_blocking or term_buf == nil or term_buf == ctx.bufnr then
          return
        end
        if
          not vim.api.nvim_buf_is_valid(term_buf)
          or vim.bo[term_buf].buftype ~= 'terminal'
        then
          return
        end

        -- 阻塞时终端里的 guest 还活着，等 host 写完文件才继续。如果整个 nvim 只有
        -- 这一个窗口，host 里的 :wq 会把最后一个窗口一起关掉 —— nvim 退出，连带着
        -- 终端里那个还没提交完的 git 也被杀掉。所以把阻塞文件挪到新 tab、把终端放回
        -- 原窗口：:wq 只关掉这个 tab，回到终端时 git 正好接着跑。
        -- if #vim.api.nvim_list_wins() > 1 or #vim.api.nvim_list_tabpages() > 1 then
        --   return
        -- end
        --
        -- local term_win = ctx.winnr
        -- if vim.api.nvim_win_get_buf(term_win) ~= ctx.bufnr then return end
        -- local old_tab = vim.api.nvim_get_current_tabpage()
        --
        -- vim.cmd.tabnew()
        -- local file_tab = vim.api.nvim_get_current_tabpage()
        -- vim.api.nvim_win_set_buf(vim.api.nvim_get_current_win(), ctx.bufnr)
        --
        -- vim.api.nvim_set_current_tabpage(old_tab)
        -- vim.api.nvim_win_set_buf(term_win, term_buf)
        -- vim.api.nvim_set_current_tabpage(file_tab)
      end,
    },
  },
}
