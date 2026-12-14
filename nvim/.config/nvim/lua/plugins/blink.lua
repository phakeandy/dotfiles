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
          -- cmdline 预设里 <Tab> = { 'show_and_insert_or_accept_single', 'select_next' }。
          -- 菜单被 auto_show 打开后，第一个命令里的 cmp.show() 立即 return false，
          -- 于是 Tab 落到 select_next：高亮跳到第二个候选，还被插进了命令行。
          -- 菜单本来就开着，Tab 直接接受当前高亮的（默认就是第一个）就够了。
          ['<Tab>'] = { 'accept', 'fallback' },
          ['<S-Tab>'] = { 'select_prev', 'fallback' },
          -- cmdline 预设只映射了 <C-n>/<C-p>/<Left>/<Right>，没有 <Up>/<Down>，
          -- 所以菜单里按上下键完全没反应。补上；菜单没开时 fallback 回命令行历史。
          ['<Up>'] = { 'select_prev', 'fallback' },
          ['<Down>'] = { 'select_next', 'fallback' },
        },
        completion = {
          menu = { auto_show = true },
          -- 关键：cmdline 有自己独立的一套 completion 默认值，不继承顶层
          -- completion.list.selection（上面设的 auto_insert = false 管不到这里）。
          -- cmdline 默认 auto_insert = true，所以 select_next 一选就把候选写进命令行。
          list = { selection = { preselect = true, auto_insert = false } },
        },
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
