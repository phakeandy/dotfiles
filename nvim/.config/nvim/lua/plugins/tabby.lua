local keys = {
  -- { '<C-w>c', '<cmd>tabnew<cr>', desc = 'New tab' },
  {
    '<leader>c',
    function()
      vim.cmd('tabnew')
      vim.cmd('terminal')
      vim.cmd('startinsert')
    end,
    desc = 'New tab',
  },
  -- 这两个看上去用处不是很大
  { '<leader>tj', '<cmd>Tabby jump_to_tab<cr>', desc = 'Jump to tab' },
  { '<leader>tp', '<cmd>Tabby pick_window<cr>', desc = 'Pick window' },
  {
    '<C-w>,',
    function()
      local name = vim.fn.input('Tab name: ')
      if name == '' then return end
      -- 走 feature API 而不是 :Tabby rename_tab，后者按空格切参数，
      -- 名字里带空格会被截断。
      require('tabby.feature.tab_name').set(0, name)
    end,
    desc = 'Rename tab',
  },
  -- GUI 手感：Ctrl+Tab 切工作区。Neovim 本身没有这两个默认键位。
  { '<C-Tab>', '<cmd>tabnext<cr>', mode = 'n', desc = 'Next tab' },
  { '<C-S-Tab>', '<cmd>tabprevious<cr>', mode = 'n', desc = 'Previous tab' },
  { '<C-Tab>', '<C-o><cmd>tabnext<cr>', mode = 'i', desc = 'Next tab' },
  { '<C-S-Tab>', '<C-o><cmd>tabprevious<cr>', mode = 'i', desc = 'Previous tab' },
}

return {
  'nanozuki/tabby.nvim',
  lazy = false,
  enabled = false,
  dependencies = { 'nvim-mini/mini.icons' },
  init = function()
    -- 1 = 只有一个 tab 时不画 tabline
    vim.o.showtabline = 1
  end,
  ---@type TabbyConfig
  opts = {
    preset = 'active_wins_at_tail',
    option = {
      nerdfont = true,
      theme = {
        fill = 'TabLineFill',
        head = 'TabLine',
        current_tab = 'TabLineSel',
        tab = 'TabLine',
        win = 'TabLine',
        tail = 'TabLine',
      },
    },
  },
  keys = keys,
}
