-- TypeScript/JavaScript 用哪个 LSP：
--   'vtsls' —— VSCode 自带 TS 扩展的 LSP 包装，也是 LazyVim 的默认值。自带一份 TypeScript，
--              项目里的 tsc 是 5/6/7 都不影响它；服务端模糊补全、补全函数调用括号、
--              Move to file 重构、Go to source definition 都是它有而 ts_ls 没有的。
--   'tsc'   —— TypeScript 7 自带的原生 LSP（Go 实现，快 10 倍）。要求项目或全局装了
--              TypeScript 7+，否则 nvim-lspconfig 直接不挂（它会 warn），老项目别切。
-- 装 server：:MasonInstall vtsls eslint-lsp json-lsp emmet-language-server
-- （调试要 js-debug-adapter，格式化用 prettierd）
local ts_lsp = 'vtsls'

-- typescript / javascript 共用的 tsserver 设置
local ts_settings = {
  updateImportsOnFileMove = { enabled = 'always' },
  suggest = { completeFunctionCalls = true },
  -- 行内提示：`{ bufnr }` 里那个 <leader>gh 只管开关，具体显示什么由这份设置决定
  inlayHints = {
    enumMemberValues = { enabled = true },
    functionLikeReturnTypes = { enabled = true },
    parameterNames = { enabled = 'literals', suppressWhenArgumentMatchesName = true },
    parameterTypes = { enabled = true },
    propertyDeclarationTypes = { enabled = true },
    variableTypes = { enabled = false },
  },
}

-- 每个 server 的 vim.lsp.config 参数（会与 nvim-lspconfig 自带配置合并）
local servers = {
  lua_ls = {
    settings = {
      Lua = { workspace = { library = vim.api.nvim_get_runtime_file('lua', true) } },
    },
  },
  -- clangd 用 gcc 的 system include：允许 clangd 执行这些驱动来提取头文件搜索路径
  clangd = {
    cmd = {
      'clangd',
      '--background-index',
      '--all-scopes-completion',
      '--completion-style=detailed',
      '--header-insertion=never',
      '--function-arg-placeholders=0',
      '--pch-storage=memory',
      '--malloc-trim',
      '--query-driver=/usr/bin/*,/usr/local/bin/*',
    },
  },
  rust_analyzer = {},
  -- gopls 的 hints 默认全关，要显式打开才有 VS Code 那种行内类型/参数名提示
  gopls = {
    settings = {
      gopls = {
        hints = {
          assignVariableTypes = true,
          compositeLiteralFields = true,
          compositeLiteralTypes = true,
          constantValues = true,
          functionTypeParameters = true,
          parameterNames = true,
          rangeVariableTypes = true,
        },
      },
    },
  },
  vtsls = {
    settings = {
      typescript = ts_settings,
      -- 一份设置管两种文件：tsconfig 只对 .ts 生效，jsconfig 只对 .js 生效
      javascript = vim.deepcopy(ts_settings),
      -- 注意别开 autoUseWorkspaceTsdk：那样 vtsls 会去加载项目的 tsc，
      -- 项目一升到 TS 7（没有了 programmatic API）vtsls 就废了
      vtsls = {
        enableMoveToFileCodeAction = true,
        experimental = {
          maxInlayHintLength = 30,
          completion = { enableServerSideFuzzyMatch = true },
        },
      },
    },
  },
  -- TS 7 原生 LSP（想用就把上面的 ts_lsp 改成 'tsc'）
  tsc = {
    settings = {
      ['js/ts'] = { inlayHints = ts_settings.inlayHints },
    },
  },
  -- 读项目自己的 eslint（eslint.config.js / .eslintrc.*），没有配置文件的项目不挂
  eslint = {},
  -- tsconfig.json / package.json / .vscode/launch.json 的 schema 校验与补全
  jsonls = {},
  basedpyright = {},
  -- JSX/TSX/HTML 里的 emmet 缩写：div.foo 回车展开成 <div className="foo"></div>
  emmet_language_server = {},
  marksman = {},
}

-- 两个 TS server 不能同时挂，否则同一个 buffer 两份诊断、两份补全
servers.vtsls = ts_lsp == 'vtsls' and servers.vtsls or nil
servers.tsc = ts_lsp == 'tsc' and servers.tsc or nil

return {
  'neovim/nvim-lspconfig',
  event = { 'BufReadPre', 'BufNewFile' },
  dependencies = {
    { 'mason-org/mason.nvim', opts = {} },
    -- jsonls 的 schema 清单（package.json、tsconfig.json 字段补全和校验都靠它）
    { 'b0o/SchemaStore.nvim' },
  },
  config = function()
    -- schema 表只能在依赖加载之后取：上面那份 servers 是本文件被 require 时算出来的，
    -- 那时候 SchemaStore.nvim 还没装进 rtp
    local ok, schemastore = pcall(require, 'schemastore')
    if ok then
      servers.jsonls = vim.tbl_deep_extend('force', servers.jsonls or {}, {
        settings = {
          json = { validate = { enable = true }, schemas = schemastore.json.schemas() },
        },
      })
    end

    for server, conf in pairs(servers) do
      vim.lsp.config(server, conf)
      vim.lsp.enable(server)
    end

    -- 读代码用的键位（只在挂了 LSP 的 buffer 里生效）
    vim.api.nvim_create_autocmd('LspAttach', {
      callback = function(args)
        local client = vim.lsp.get_client_by_id(args.data.client_id)
        local fzf = function(picker)
          return function() require('fzf-lua')[picker]() end
        end
        local map = function(lhs, rhs, desc)
          vim.keymap.set('n', lhs, rhs, { buffer = args.buf, desc = desc })
        end
        -- 按 kind 挑 source action（organize imports / add missing imports / fixAll）。
        -- context.only 必须传：vtsls 不传 only 时根本不返回 source.* 类 action；
        -- 而不同 server 的 kind 后缀不一样（source.organizeImports、source.fixAll.ts …），
        -- 所以再叠一层前缀过滤，避免弹出无关的 action。
        local source_action = function(kind)
          return function()
            vim.lsp.buf.code_action({
              apply = true,
              context = { diagnostics = {}, only = { kind } },
              filter = function(action)
                return action.kind ~= nil and vim.startswith(action.kind, kind)
              end,
            })
          end
        end

        map('K', vim.lsp.buf.hover, 'Hover')
        map('gd', fzf('lsp_definitions'), 'Goto definition')
        map('<leader>gr', fzf('lsp_references'), 'References')
        map('<leader>gs', fzf('lsp_document_symbols'), 'Symbols in file')
        map('<leader>gw', fzf('lsp_live_workspace_symbols'), 'Symbols in workspace')
        map('<leader>gc', fzf('lsp_incoming_calls'), 'Callers of function')
        map('<leader>ga', vim.lsp.buf.code_action, 'Code action')
        map('<leader>gn', vim.lsp.buf.rename, 'Rename symbol')
        map('<leader>go', source_action('source.organizeImports'), 'Organize imports')
        map('<leader>gI', source_action('source.addMissingImports'), 'Add missing imports')
        map('<leader>gF', source_action('source.fixAll'), 'Fix all diagnostics')
        map(
          '<leader>gS',
          '<cmd>LspClangdSwitchSourceHeader<cr>',
          'Switch source/header'
        )
        vim.lsp.inlay_hint.enable(true, { bufnr = args.buf })
        map(
          '<leader>gh',
          function()
            vim.lsp.inlay_hint.enable(
              not vim.lsp.inlay_hint.is_enabled({ bufnr = args.buf })
            )
          end,
          'Toggle inlay hints'
        )

        if client and client.name == 'eslint' then
          map(
            '<leader>ge',
            function() vim.cmd('LspEslintFixAll') end,
            'ESLint fix all in buffer'
          )
        end

        -- vtsls 独有：跳到第三方 d.ts 背后的源码（比 gd 少一层跳转）
        if client and client.name == 'vtsls' then
          -- organize imports 后 vtsls 会发一个纯遥测命令（VS Code 里就是上报个事件），
          -- 不认它就每个会话警告一次；空实现不影响编辑结果
          client.commands['_typescript.didOrganizeImports'] = function() end

          map('gD', function()
            local params = vim.lsp.util.make_position_params(
              vim.api.nvim_get_current_win(),
              client.offset_encoding
            )
            client:request(
              'workspace/executeCommand',
              {
                command = 'typescript.goToSourceDefinition',
                arguments = { params.textDocument.uri, params.position },
              },
              function(_, result)
                if not result or vim.tbl_isempty(result) then
                  vim.notify('No source definition on disk', vim.log.levels.INFO)
                  return
                end
                local items = vim.lsp.util.locations_to_items(result, client.offset_encoding)
                if #items == 1 then
                  local item = items[1]
                  vim.cmd.edit(vim.fn.fnameescape(item.filename))
                  vim.api.nvim_win_set_cursor(0, { item.lnum, item.col - 1 })
                  return
                end
                vim.fn.setqflist({}, ' ', { title = 'Source definitions', items = items })
                vim.cmd.copen()
              end,
              args.buf
            )
          end, 'Goto source definition')
        end
      end,
    })
  end,
}
