return {
  'NeogitOrg/neogit',
  cmd = 'Neogit',
  keys = {
    { '<leader>g', '<cmd>Neogit<cr>', desc = 'Neogit status' },
  },
  dependencies = {
    'ibhagwan/fzf-lua',
  },
  opts = {
    graph_style = 'ascii',
    integrations = { fzf_lua = true, diffview = true },
  },
}
