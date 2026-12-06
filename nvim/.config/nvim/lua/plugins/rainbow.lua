-- rainbow-delimiters 只在 buffer 已经有语法树的时候着色，而这里没开 tree-sitter 高亮，
-- 没有别的插件替它建树，所以在 FileType 时自己 parse 一次，再让它挂上去。
return {
  'HiPhish/rainbow-delimiters.nvim',
  lazy = false,
  config = function()
    vim.api.nvim_create_autocmd('FileType', {
      group = vim.api.nvim_create_augroup('RainbowDelimitersParse', { clear = true }),
      callback = function(args)
        local ok, parser = pcall(vim.treesitter.get_parser, args.buf)
        if not ok or not parser then return end
        parser:parse(true)
        require('rainbow-delimiters').enable(args.buf)
      end,
    })
  end,
}
