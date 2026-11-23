return {
  'nvim-lualine/lualine.nvim',
  event = 'VeryLazy',
  enabled = false,
  dependencies = { 'nvim-mini/mini.icons' },
  opts = {
    tabline = {
      lualine_a = {},
      -- lualine_b = { 'branch' },
      lualine_b = {},
      lualine_c = { 'filename' },
      lualine_x = {},
      lualine_y = {},
      lualine_z = {},
    },
    -- ban statusline
    sections = {},
    inactive_sections = {},
  },
}
