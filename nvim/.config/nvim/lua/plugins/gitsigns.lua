return {
  'lewis6991/gitsigns.nvim',
  event = { 'BufReadPre', 'BufNewFile' },
  keys = {
    {
      '<leader>gt',
      function() require('gitsigns').toggle_current_line_blame() end,
      desc = 'Toggle inline blame',
    },
  },
  opts = {
    signcolumn = false,
    signs_staged_enable = false,
    current_line_blame = true,
    current_line_blame_opts = {
      delay = 300,
      virt_text_pos = 'eol',
    },
    current_line_blame_formatter = '<author>, <author_time:%R> - <summary>',
    update_debounce = 200,
  },
}
