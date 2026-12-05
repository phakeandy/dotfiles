return {
  'ibhagwan/fzf-lua',
  dependencies = { 'nvim-mini/mini.icons' },
  lazy = false,
  keys = {
    { '<leader>f', '<cmd>FzfLua files<cr>', desc = 'Fzf Find files' },
    { '<leader>s', '<cmd>FzfLua builtin<cr>', desc = 'Fzf builtin' },
    -- { '<leader>sf', '<cmd>FzfLua git_files<cr>', desc = 'Fzf builtin' },
    { '<leader>,', '<cmd>FzfLua buffers<cr>', desc = 'Fzf Oldfiles' },
    { '<C-e>', '<cmd>FzfLua buffers<cr>', desc = 'Fzf buffers' },
    { '<leader>z', '<cmd>FzfLua resume<cr>', desc = 'Fzf resume' },
    { '<leader>,', '<cmd>History<cr>', desc = 'Fzf history' },
    -- { '<leader>sF', '<cmd>FzfLua git_files<cr>', desc = 'Find Git files' },
    -- { '<leader>r', '<cmd>Rg <cr>', desc = 'grep' },
    { '<leader>r', '<cmd>FzfLua live_grep<cr>', desc = 'Fzf live grep' },
    { '<leader>z', '<cmd>FzfLua zoxide<cr>', desc = 'Fzf zoxide' },
    -- { '<leader>,', '<cmd>FzfLua buffers<cr>', desc = 'Buffers' },
    { '<leader>/', '<cmd>FzfLua blines<cr>', desc = 'Fzf search open buffer lines' },
    { '<leader>c', '<cmd>FzfLua quickfix<cr>', desc = 'Fzf quickfix' },
  },
  config = function(_, opts)
    local fzf = require('fzf-lua')
    fzf.setup(opts)

    for _, name in ipairs({
      'files',
      'git_files',
      'live_grep',
      'blines',
    }) do
      local picker = fzf[name]
      if type(picker) == 'function' then
        fzf[name] = function(o)
          if type(o) == 'function' then
            return picker(
              function() return vim.tbl_extend('force', { resume = true }, o() or {}) end
            )
          end
          return picker(vim.tbl_extend('force', { resume = true }, o or {}))
        end
      end
    end

    vim.cmd('FzfLua setup_fzfvim_cmds')
    -- The fzf-vim profile's :Files command does not define path completion.
    vim.api.nvim_del_user_command('Files')
    vim.api.nvim_create_user_command(
      'Files',
      fzf.utils.create_user_command_callback('files', 'cwd'),
      {
        bang = true,
        nargs = '?',
        complete = 'dir',
      }
    )

    vim.keymap.set(
      { 'n', 'v', 'i' },
      '<C-x><C-f>',
      function() FzfLua.complete_path() end,
      { silent = true, desc = 'Fuzzy complete path' }
    )
  end,
  opts = {
    -- 'fzf-vim',
    'borderless',
    winopts = {
      width = 0.9,
      height = 0.8,
      border = 'none',
      preview = {
        hidden = true,
        layout = 'horizontal',
        horizontal = 'right:40%',
      },
    },
    keymap = {
      builtin = {
        true,
        ['<C-/>'] = 'toggle-preview',
        ['<C-_>'] = 'toggle-preview',
      },
      -- fzf = {
      --   true,
      --   ['ctrl-u'] = 'half-page-up',
      -- },
    },
  },
}
