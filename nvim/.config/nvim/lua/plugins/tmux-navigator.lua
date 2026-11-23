-- nvim <-> tmux 面板互通，方向键统一 M-hjkl（与 tmux.conf 里的 root 表绑定一致）。
-- 插件本体负责「先切 nvim 分屏，切不动才把方向交回 tmux」；这里只做两件事：
--   1. no_mappings：不要它默认的 C-hjkl/C-\，C-l 要留给 redraw/清屏
--   2. 用 M-hjkl 重新映射那 5 个命令
-- 注意 no_mappings 必须赶在 plugin/ 被 source 之前生效，所以放 init 而不是 config。
return {
  'christoomey/vim-tmux-navigator',
  -- 插件就一个 vimscript 文件，没什么可省的；常驻省掉「第一次按键才加载」的延迟。
  lazy = false,
  init = function()
    vim.g.tmux_navigator_no_mappings = 1
  end,
  config = function()
    -- 注意：`<cmd>` 映射里不能写 `<C-U>`。旧写法 `:<C-U>Cmd<cr>` 里的 <C-U> 是
    -- 为了清掉命令行里的范围；`<cmd>` 不进命令行，<C-U> 会被当成字面控制字符塞进
    -- 命令名，于是报 `E492: Not an editor command: ^UTmuxNavigateDown`。
    local map = function(lhs, command, desc)
      vim.keymap.set('n', lhs, '<cmd>' .. command .. '<cr>', { silent = true, desc = desc })
    end
    map('<M-h>', 'TmuxNavigateLeft', '窗口/面板: 左')
    map('<M-j>', 'TmuxNavigateDown', '窗口/面板: 下')
    map('<M-k>', 'TmuxNavigateUp', '窗口/面板: 上')
    map('<M-l>', 'TmuxNavigateRight', '窗口/面板: 右')
  end,
}
