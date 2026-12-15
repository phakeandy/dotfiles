let mapleader = " "
let maplocalleader = "\\"

nnoremap c "_c
nnoremap Y y$
noremap j gj
nnoremap k gk
noremap <leader><tab> gt
nnoremap <c-w>" <c-w>s
nnoremap <c-w>% <c-w>v

"augroup EscInTerm
"  autocmd TermOpen * tnoremap <buffer> <Esc><Esc> <c-\><c-n>
  "autocmd FileType fzf tunmap <buffer> <Esc>
"augroup END

" 保证 vim 和 neovim 的终端行为一致
"augroup KeepFinishedTerminal
" autocmd!
" autocmd TermClose * stopinsert
"augroup END

command! DiffOrig vert new | set bt=nofile | r ++edit # | 0d_ | diffthis | wincmd p | diffthis

function! CopyVisualRangeToClipboard()
  let start_line = line("'<")
  let end_line   = line("'>")
  normal! \<Esc>
  let file_path = expand("%:p:~")
  let text = file_path . ":" . start_line . "-" . end_line
  let @+ = text
endfunction
vnoremap <silent> Y :call CopyVisualRangeToClipboard()<CR>
nnoremap <silent> yp :let @+ = expand("%:p:~")<cr>
nnoremap <silent> yP :let @+ = expand("%:p:~") . ":" . line(".")<cr>

"set number relativenumber
set number
set clipboard=unnamedplus
" 跨会话 undo：dd 完就算关掉 nvim，u 也能把内容拿回来。剪贴板当唯一保险不够用
" （WSLg→Windows 那条路不进 Win+V 历史，见下面 OSC52 那段）。
" 和 vim 保持一致：undodir=. 让 undo 文件生成在被编辑文件旁边（.foo.txt.un~），
" vim 和 nvim 读写的是同一个文件；要清就 find . -name '*.un~' -delete。
" 注意 nvim 默认把它藏到 ~/.local/state/nvim/undo，所以 undodir=. 不能省。
set undofile undodir=.
" 只读目录里 undodir=. 存不下来 undo 文件，每次 :w 会多一条 E828；
" 那种地方本来也做不了跨会话 undo，按 buffer 关掉就行。
lua << EOF
vim.api.nvim_create_autocmd('BufReadPost', {
  callback = function(args)
    local dir = vim.fn.fnamemodify(args.file, ':h')
    if dir ~= '' and vim.fn.filewritable(dir) ~= 2 then
      vim.bo[args.buf].undofile = false
    end
  end,
})
EOF
set breakindent
set formatoptions+=Mm " include the chinese charactor
set grepprg=rg\ --vimgrep\ --no-heading
set path+=**
set wildignore+=*/node_modules/*,*/.git/*,*/.svn/*
lua << EOF
-- WSL 剪贴板优先级：
--   1) tmux（$TMUX）或 WSLg 的 Wayland 剪贴板（wl-clipboard）—— 本机，毫秒级
--   2) 都没有时才退回 win32yank.exe —— 每次读写都要新建 Windows 进程，本机装了绿盾后单次要 2.3s
-- 注意：有原生 provider 时不要指定 win32yank，否则会盖掉 nvim 的自动探测。
local has_native = (vim.env.TMUX and vim.fn.executable('tmux') == 1)
  or (vim.env.WAYLAND_DISPLAY
    and vim.fn.executable('wl-copy') == 1
    and vim.fn.executable('wl-paste') == 1)
if vim.fn.has('wsl') == 1 and not has_native and vim.fn.executable('win32yank.exe') == 1 then
  vim.g.clipboard = 'win32yank'
end

-- OSC52 广播：dd/yy/c 的内容除了进 wl-copy，再给终端发一份，路径是
-- nvim -> tmux(set-clipboard on) -> WezTerm -> Windows 剪贴板。
-- 这是唯一会落进 Win+V 剪贴板历史的路径：WSLg 的剪贴板走 RDP 通道桥过去，
-- 能粘贴但永不进历史（microsoft/wslg#401、#1245，两个都还开着）。
-- 粘贴仍然靠上面的 wl-copy/wl-paste：WezTerm 只实现了 OSC52 写，读（查询）
-- 需要 opt-in 才有（wezterm#2050），真去查会先卡 1s 再等 9s。
local osc52_copy = require('vim.ui.clipboard.osc52').copy('+')
local osc52_max = 100 * 1024
vim.api.nvim_create_autocmd('TextYankPost', {
  callback = function()
    local reg = vim.v.event.regname
    -- 只广播真的进无名寄存器/剪贴板寄存器的操作；"_dd、"add 这种不进剪贴板的不广播。
    if reg ~= '' and reg ~= '+' and reg ~= '*' then
      return
    end
    local lines = vim.v.event.regcontents
    if #table.concat(lines, '\n') > osc52_max then
      vim.notify('clipboard: 超过 100 KiB，只写 wl-copy 未广播 OSC52', vim.log.levels.WARN)
      return
    end
    -- headless / --embed 没有 UI，nvim_ui_send 会报错，静默跳过。
    pcall(osc52_copy, lines)
  end,
})
EOF
set ignorecase
set foldmethod=indent foldlevel=99
set cursorline

" 原生 vim 手感：底下那一行就是命令行区。normal 下空白，insert 显示 -- INSERT --
set cmdheight=1 laststatus=1
set showmode showcmd ruler
" we have set title
"set winbar=\ %f\ %h%w%m%r

"set cmdheight=0 laststatus=2
"set laststatus=2
"set statusline=\ %f\ %h%w%m%r
"hi StatusLine ctermbg=NONE guibg=NONE

set wrap wm=0
set exrc
set title
set splitright splitbelow
set smarttab smartindent tabstop=4
set formatoptions+=Mm " include the chinese charactor
set listchars=tab:\»\ ,trail:·,nbsp:␣,precedes:<,extends:>
set completeopt=longest,menuone,popup pumheight=6
set mousescroll=ver:2 " For Ghosstty's bug: https://github.com/ghostty-org/ghostty/discussions/3955?utm_source=chatgpt.com
set smoothscroll " smooth scroll while wrapped long lines

" navigation 不切断当前 undo/change
inoremap <Left>  <C-G>U<Left>
inoremap <Right> <C-G>U<Right>
inoremap <Up>    <C-G>U<Up>
inoremap <Down>  <C-G>U<Down>

nnoremap <enter> <cmd>t.<cr>
" Select mode: -- (insert) SELECT --
"inoremap <C-m> <c-g>u<cmd>t.<cr><c-g>u
set keymodel+=startsel
set selectmode+=key


lua << EOF
vim.diagnostic.config({
  --severity_sort = true,
  virtual_text = true,
  signs = false,
  --underline = { severity = { min = vim.diagnostic.severity.ERROR } },
})
EOF

lua << EOF
vim.keymap.set('n', '<leader>Ld', function()
  local filter = { bufnr = 0 }
  local enabled = not vim.diagnostic.is_enabled(filter)
  vim.diagnostic.enable(enabled, filter)
  vim.notify('Diagnostics ' .. (enabled and 'enabled' or 'disabled') .. ' for buffer')
end, { desc = 'Toggle diagnostics for buffer' })

vim.keymap.set('n', '<leader>LD', function()
  local enabled = not vim.diagnostic.is_enabled()
  vim.diagnostic.enable(enabled)
  vim.notify('Diagnostics ' .. (enabled and 'enabled' or 'disabled') .. ' globally')
end, { desc = 'Toggle diagnostics globally' })
EOF

lua << EOF
local columns_before_wrap
vim.keymap.set('n', '<M-z>', function()
  if vim.wo.wrap then
    vim.wo.wrap = false
    if columns_before_wrap then
      vim.o.columns = columns_before_wrap
      columns_before_wrap = nil
    end
  else
    columns_before_wrap = vim.o.columns
    vim.wo.wrap = true
    vim.o.columns = 80
  end
end, { desc = 'Toggle wrap and columns 80' })
EOF

nnoremap \w <cmd>set wrap! wrap?<cr>

"lua require('vim._core.ui2').enable()

packadd! nohlsearch
packadd! matchit
"packadd! cfilter

" Build and quickfix workflow
nnoremap <leader>m <cmd>make<cr>
noremap <leader>c <cmd>cwindow<cr>
noremap <leader>C <cmd>cclose<cr>
nnoremap ]q <cmd>cnext<cr>
nnoremap [q <cmd>cprev<cr>
nnoremap <C-s> <cmd>write<cr>
nnoremap <leader>w <cmd>write<cr>
inoremap <C-s> <cmd>write<cr>
nnoremap <leader>q <cmd>quit<cr>
nnoremap <leader>d <cmd>bd<cr>
nnoremap <leader>wq <cmd>wq<cr>
"
" 未保存时 :q / :qa 弹原生确认框（a=全部保存, d=全部丢弃），切走的 buffer 保留在内存里
set confirm hidden

nnoremap <leader>x :terminal<space>
nnoremap <leader>X :below terminal<space>
nnoremap zl 10zl
nnoremap zh 10zh

augroup QuickfixWindow
  autocmd!
  autocmd FileType qf 6wincmd _
augroup END

" TS/JS 生态默认 2 空格缩进（VSCode 里也是），盖掉全局的 tab 缩进。
" prettier 保存时也会改，但一边敲一边看 tab 太别扭，新文件更是。
augroup WebIndent
  autocmd!
  autocmd FileType javascript,javascriptreact,typescript,typescriptreact,json,jsonc,vue,svelte
        \ setlocal expandtab shiftwidth=2 softtabstop=2
augroup END

" tmux dumps the pane scrollback to this file. It is a log to
" read, not code to edit: highlight it as shell and start at the newest line.
augroup TmuxScrollback
  autocmd!
  autocmd BufReadPost /tmp/tmux_buffer_tmp setlocal filetype=text nonumber norelativenumber | normal! G
augroup END

" /transcript 的输出：{{{ }}} 是工具活动的折叠标记（默认 marker），
" 收起后一屏只剩对话；文件里的 # 标题全是模型自己写的。
augroup PiTranscript
  autocmd!
  autocmd BufReadPost /tmp/pi-transcript/*.md setlocal foldmethod=marker foldlevel=0 foldcolumn=2 | normal! G
augroup END

augroup YankHighlight
  autocmd!
  autocmd TextYankPost * lua vim.hl.hl_op({ higroup = 'IncSearch', timeout = 300 })
augroup END

" 禁用 netrw
let g:loaded_netrwPlugin = 1
let g:loaded_netrw = 0

lua require("config.lazy")
lua require('config.mcursor')
" markdown 行内 text object：i*/a* 粗体、i_/a_ 斜体、i`/a` 代码、i~/a~ 删除线、
" il/al 链接、im/am 最内层行内对象。实现见 lua/config/mdtextobj.lua。
lua require('config.mdtextobj')

"function! s:Translate() range
"  let l:tmp = tempname()
"  call writefile(getline(a:firstline, a:lastline), l:tmp)
"  " 40 -> 1 chinese char == 2 english char
"  " execute 'vert terminal ++cols=40 trans -f ' . l:tmp
"  execute 'terminal trans -f ' . l:tmp
"  setlocal nonumber norelativenumber
"endfunction
"
"vnoremap <silent> <leader>tt :call <SID>Translate()<CR>

" 主题在 lua/plugins/colorscheme.lua 里设成 gruvbox-baby；这里再设一次会在启动
" 末尾把颜色覆盖掉，而且 quiet 这个名字并不存在（E185），所以注释掉。
" colorscheme quiet
" colorscheme habamax
