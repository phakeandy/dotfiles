local function explorer(layout)
  return function()
    local current = Snacks.picker.get({ source = 'explorer' })[1]
    if current then
      local same = current.opts.layout.preset == layout.preset
      current:close()
      if same then
        return
      end
    end
    Snacks.explorer({ layout = layout })
  end
end

return {
  'folke/snacks.nvim',
  priority = 1000,
  lazy = false,
  keys = {
    -- {
    --   '<leader>e',
    --   explorer({ preset = 'default' }),
    --   desc = 'Explorer (float)',
    -- },
    {
      '<C-M-b>',
      explorer({ preset = 'sidebar', layout = { position = 'right' } }),
      desc = 'Explorer (right)',
    },
  },
  ---@type snacks.Config
  opts = {
    words = {
      enabled = true,
      debounce = 200,
    },
  },
}
