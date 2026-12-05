return {
  'nvim-mini/mini.nvim',
  version = false,
  config = function()
    -- require('mini.pairs').setup()
    require('mini.icons').setup()

    local files = require('mini.files')
    files.setup({
      options = { permanent_delete = false },
      windows = { preview = true },
    })

    vim.keymap.set('n', '-', function()
      if vim.bo.filetype == 'minifiles' then return files.go_out() end
      local name = vim.api.nvim_buf_get_name(0)
      files.open(vim.uv.fs_stat(name) and name or vim.fn.getcwd())
    end, { desc = 'Open parent directory (mini.files)' })

    vim.keymap.set('n', '_', function() files.open(vim.fn.getcwd()) end, {
      desc = 'Open cwd (mini.files)',
    })

    local function entry_path()
      if vim.bo.filetype ~= 'minifiles' then return end
      local ok, entry = pcall(files.get_fs_entry)
      if not ok or not entry then return end
      return entry.path
    end

    local function explorer_dir()
      local state = files.get_explorer_state()
      if not state then return end
      return state.branch[state.depth_focus]
    end

    local function yank_path(modifier)
      return function()
        local path = entry_path()
        if path then vim.fn.setreg('+', vim.fn.fnamemodify(path, modifier)) end
      end
    end

    vim.api.nvim_create_autocmd('User', {
      pattern = 'MiniFilesBufferCreate',
      group = vim.api.nvim_create_augroup('MiniFilesKeymaps', { clear = true }),
      callback = function(args)
        local buf = args.data.buf_id
        local map = function(lhs, rhs, desc)
          vim.keymap.set('n', lhs, rhs, { buffer = buf, desc = desc, nowait = true })
        end

        map(
          '<CR>',
          function() files.go_in({ close_on_file = true }) end,
          'Go in entry plus'
        )
        map('yp', yank_path(':.'), 'Copy relative filepath to system clipboard')
        map('yP', yank_path(':p:~'), 'Copy filepath to system clipboard')
        map('<C-c>', files.close, 'Close explorer')
        map('<C-s>', files.synchronize, 'Synchronize explorer')
        map('`', function()
          local dir = explorer_dir()
          if dir and vim.fn.isdirectory(dir) == 1 then
            vim.fn.chdir(dir)
            vim.notify(dir)
          end
        end, 'Change directory here')
        local pick = function(kind)
          return function()
            local cwd = explorer_dir()
            if files.close() == false then return end
            require('fzf-lua')[kind]({ cwd = cwd })
          end
        end

        map('<leader>f', pick('files'), 'Find files from here')
        map('<leader>r', pick('live_grep'), 'Live grep from here')
      end,
    })
  end,
}
