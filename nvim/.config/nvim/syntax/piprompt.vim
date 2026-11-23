" pi 的 prompt 临时文件本质是 markdown（见 ftdetect/piprompt.lua）。
" ft 被抢成 piprompt 后 markdown 的 syntax 不会自动加载，这里补回来。
" 写在 syntax/ 而不是在 ftplugin 里 set syntax=markdown：FileType 之后
" Neovim 还会按 ft 名再设一次 'syntax'，ftplugin 里设的会被盖掉。
runtime! syntax/markdown.vim
