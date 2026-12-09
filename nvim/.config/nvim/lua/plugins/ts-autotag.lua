-- JSX/TSX/HTML 标签自动闭合、成对改名：打 <div> 回车补 </div>，
-- 改开标签的名字时闭标签跟着改（VSCode 里那个 auto-rename tag）。
return {
  'windwp/nvim-ts-autotag',
  event = { 'InsertEnter' },
  opts = {},
}
