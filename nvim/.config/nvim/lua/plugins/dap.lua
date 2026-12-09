-- Node/TS 的断点调试：nvim-dap + VSCode 的 js-debug 适配器（mason 的 js-debug-adapter 包）。
-- 这是 VSCode 体验里唯一没法用 LSP 补上的那块：断点、单步、看变量、REPL。
-- 不需要调试的话，整个文件删掉即可，其它插件不依赖它。
-- 安装：:MasonInstall js-debug-adapter（TS 断点还需要项目里有 tsx 或 ts-node）
-- 键位用 <leader>D，别用 <leader>d：后者是 :bd，加子键会把删 buffer 拖出 timeoutlen 的延迟
return {
  'mfussenegger/nvim-dap',
  keys = {
    {
      '<F5>',
      function() require('dap').continue() end,
      desc = 'Debug: start/continue',
    },
    {
      '<F9>',
      function() require('dap').toggle_breakpoint() end,
      desc = 'Debug: toggle breakpoint',
    },
    {
      '<F10>',
      function() require('dap').step_over() end,
      desc = 'Debug: step over',
    },
    {
      '<F11>',
      function() require('dap').step_into() end,
      desc = 'Debug: step into',
    },
    {
      '<F12>',
      function() require('dap').step_out() end,
      desc = 'Debug: step out',
    },
    {
      '<leader>Du',
      function() require('dapui').toggle() end,
      desc = 'Debug: toggle UI',
    },
    {
      '<leader>Dq',
      function() require('dap').terminate() end,
      desc = 'Debug: terminate',
    },
    {
      '<leader>Db',
      function()
        require('dap').set_breakpoint(vim.fn.input('Breakpoint condition: '))
      end,
      desc = 'Debug: conditional breakpoint',
    },
  },
  dependencies = {
    'rcarriga/nvim-dap-ui',
    'nvim-neotest/nvim-nio',
  },
  config = function()
    local dap = require('dap')
    local dapui = require('dapui')
    dapui.setup()
    dap.listeners.after.event_initialized.dapui = function() dapui.open() end
    dap.listeners.before.event_terminated.dapui = function() dapui.close() end
    dap.listeners.before.event_exited.dapui = function() dapui.close() end

    -- js-debug 的 adapter：pwa-node 是主适配器，pwa-chrome/pwa-msedge 调试浏览器
    for _, kind in ipairs({ 'node', 'chrome', 'msedge' }) do
      local pwa = 'pwa-' .. kind
      dap.adapters[pwa] = {
        type = 'server',
        host = '127.0.0.1',
        port = '${port}',
        executable = { command = 'js-debug-adapter', args = { '${port}' } },
      }
      -- launch.json 里写的是 type = 'node' / 'chrome'，转给 pwa-* 处理
      dap.adapters[kind] = function(cb, config)
        local native = dap.adapters[pwa]
        config.type = pwa
        if type(native) == 'function' then
          native(cb, config)
        else
          cb(native)
        end
      end
    end

    local js_filetypes = { 'javascript', 'javascriptreact', 'typescript', 'typescriptreact' }
    -- .vscode/launch.json 现在是按需自动读取的，只要认得 type → filetype
    local vscode = require('dap.ext.vscode')
    for _, kind in ipairs({ 'node', 'pwa-node', 'chrome', 'pwa-chrome' }) do
      vscode.type_to_filetypes[kind] = js_filetypes
    end

    local skip_files = { '<node_internals>/**', 'node_modules/**' }
    local resolve_source_maps = {
      '${workspaceFolder}/**',
      '!**/node_modules/**',
    }
    for _, language in ipairs(js_filetypes) do
      dap.configurations[language] = {
        {
          type = 'pwa-node',
          request = 'launch',
          name = 'Launch file',
          program = '${file}',
          cwd = '${workspaceFolder}',
          sourceMaps = true,
          skipFiles = skip_files,
          resolveSourceMapLocations = resolve_source_maps,
          -- .ts 不能直接跑：tsx（快）优先，退回 ts-node
          runtimeExecutable = language:find('typescript') and 'tsx' or nil,
        },
        {
          type = 'pwa-node',
          request = 'attach',
          name = 'Attach to process',
          processId = require('dap.utils').pick_process,
          cwd = '${workspaceFolder}',
          sourceMaps = true,
          skipFiles = skip_files,
          resolveSourceMapLocations = resolve_source_maps,
        },
      }
    end
  end,
}
