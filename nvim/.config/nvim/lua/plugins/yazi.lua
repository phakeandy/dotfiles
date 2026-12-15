return {
  'mikavilpas/yazi.nvim',
  version = '*',
  -- enabled = false,
  dependencies = { 'nvim-lua/plenary.nvim' },
  keys = {
    { '<leader>e', '<cmd>Yazi<cr>', mode = { 'n', 'v' }, desc = 'Yazi at current file' },
    { '<leader>E', '<cmd>Yazi cwd<cr>', desc = 'Yazi in working directory' },
  },
  config = function(_, opts)
    require('yazi').setup(opts)

    -- better-escape 在 terminal 模式全局映射了 jk → <C-\><C-n>，而 yazi 里 j/k 就是上下移动：
    -- 快速连按两下就把人踢出终端模式，浮动窗当场僵住。
    -- yazi 的缓冲区 filetype 固定是 yazi（见 yazi.nvim/lua/yazi/window.lua），
    -- 在这里给 j/k 各挂一个原样透传的缓冲区映射 —— 缓冲区映射优先于全局映射，
    -- 于是这两个键在 yazi 里回到字面含义，其它终端（:terminal pi、shell）里 jk 退出照旧。
    vim.api.nvim_create_autocmd('FileType', {
      pattern = 'yazi',
      callback = function(ev)
        for _, key in ipairs({ 'j', 'k' }) do
          vim.keymap.set('t', key, key, { buffer = ev.buf })
        end
      end,
    })
  end,
  opts = {
    open_for_directories = false,
    floating_window_scaling_factor = 1,
    yazi_floating_window_border = 'none',
    yazi_floating_window_zindex = 200,
    keymaps = { show_help = '<f1>' },
    integrations = {
      grep_in_directory = 'fzf-lua',
      grep_in_selected_files = 'fzf-lua',
    },
  },
}
