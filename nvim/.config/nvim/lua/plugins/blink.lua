return {
  'saghen/blink.cmp',
  version = '1.*',
  event = 'InsertEnter',
  dependencies = {
    'L3MON4D3/LuaSnip',
  },
  opts = function()
    return {
      keymap = {
        preset = 'super-tab', -- Uses Tab to accept completions and move through snippets
      },
      snippets = { preset = 'luasnip' },
      sources = {
        -- AI suggestions use Minuet virtual text, not the completion menu.
        -- 'zh' 是自定义中文分词源（lua/zh_cmp），在中文里按词补全而不是按句
        default = { 'lsp', 'path', 'zh', 'buffer', 'snippets' },
        providers = {
          zh = {
            name = 'zh',
            module = 'zh_cmp',
          },
          -- 给 `:` 命令行里的“命令名”补上用法 + 帮助说明（VSCode/Emacs 那样）
          -- 实现见 lua/cmdline_help.lua：包一层 blink 自带的 cmdline 源，
          -- 在 resolve 阶段（真正要显示文档时）才去 doc/tags 里查帮助。
          cmdline = {
            name = 'Cmdline',
            module = 'cmdline_help',
          },
        },
      },
      -- completion = { trigger = { prefetch_on_insert = false } },
      cmdline = {
        -- cmdline 预设本身不带文档窗口相关按键，这里补上：
        -- <C-space> 显示/隐藏当前命令的帮助，<C-b>/<C-f> 上下滚动
        keymap = {
          preset = 'cmdline',
          ['<C-space>'] = { 'show', 'show_documentation', 'hide_documentation' },
          ['<C-b>'] = { 'scroll_documentation_up', 'fallback' },
          ['<C-f>'] = { 'scroll_documentation_down', 'fallback' },
        },
        completion = { menu = { auto_show = true } },
      },
      completion = {
        -- Show inline ghost text as you type, just like VS Code IntelliSense
        ghost_text = { enabled = true },

        -- Automatically select the first item without inserting it
        list = { selection = { preselect = true, auto_insert = false } },

        -- Documentation window behavior
        documentation = {
          auto_show = true,
          auto_show_delay_ms = 200,
        },
      },
    }
  end,
}
