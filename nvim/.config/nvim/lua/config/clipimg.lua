-- 抓剪贴板里的位图，交给 img-clip 落盘 + 插引用。
--
-- 为什么不直接 :PasteImage —— 本机是 WSL2（WSLg），有两个坑：
--
--   1) img-clip 的 clipboard.get_clip_cmd() 先判 has('wsl')，直接锁到
--      powershell.exe，于是读的是 Windows 剪贴板、每次起一个 powershell 进程
--      （本机装了绿盾，单次 ~2.3s）。而 WSLg 走 RDP，Windows 剪贴板本来就会同步
--      进 Wayland，wl-paste 毫秒级可读 —— 优先级应该反过（和 init.vim 里给
--      Neovim clipboard 定的规则一致）。
--
--   2) Windows 截图（Win+Shift+S）同步过来只带 image/bmp，没有 image/png；
--      img-clip 的 content_is_image() 只认 image/png，会直接判成"不是图片"。
--      所以要自己挑 image/* 类型，BMP 转成 png 再交出去。
--
-- 剩下的活（存哪个目录、叫什么名字、插什么模板）全给 img-clip，
-- 目录/模板在 lua/plugins/img-clip.lua 里配。
local M = {}

-- 越靠前越优先：无损、体积可控的排前面。BMP 是 WSLg 截图的实际形态，兜底用。
local PREFERRED = { 'image/png', 'image/webp', 'image/jpeg', 'image/gif' }

local function wl_available()
  return vim.fn.executable('wl-paste') == 1 and (vim.env.WAYLAND_DISPLAY or '') ~= ''
end

--- 剪贴板声明的所有类型（老 wl-paste 不支持 --list-types 时返回空表）。
local function list_types()
  if not wl_available() then return {} end
  local out = vim.fn.system({ 'wl-paste', '--list-types' })
  if vim.v.shell_error ~= 0 then return {} end
  return vim.split(out, '\n', { trimempty = true })
end

--- 挑一个可用的图片类型：先按 PREFERRED，再退到任意 image/*。
local function pick_mime(types)
  for _, want in ipairs(PREFERRED) do
    for _, type in ipairs(types) do
      if vim.trim(type) == want then return want end
    end
  end
  for _, type in ipairs(types) do
    local trimmed = vim.trim(type)
    if trimmed:match('^image/') then return trimmed end
  end
end

local EXT_BY_MIME = {
  ['image/png'] = 'png',
  ['image/jpeg'] = 'jpg',
  ['image/webp'] = 'webp',
  ['image/gif'] = 'gif',
  ['image/bmp'] = 'bmp',
}

--- 用 shell 重定向把字节直接写进文件。
--- 不用 vim.fn.system 的返回值：二进制会过一遍字符串，NUL 会被搞坏。
local function dump(mime, path)
  local cmd = ('wl-paste --type %s > %s'):format(vim.fn.shellescape(mime), vim.fn.shellescape(path))
  vim.fn.system(cmd)
  return vim.v.shell_error == 0 and vim.fn.getfsize(path) > 0
end

--- BMP 之流转 png：Pillow（pip 装的）够用，一次 ~0.1s。
local function to_png(src)
  if vim.fn.executable('python3') == 0 then return nil end
  local dst = vim.fn.tempname() .. '.png'
  local script = 'from PIL import Image; import sys; Image.open(sys.argv[1]).save(sys.argv[2], "PNG")'
  vim.fn.system({ 'python3', '-c', script, src, dst })
  return vim.v.shell_error == 0 and vim.fn.getfsize(dst) > 0 and dst or nil
end

--- 剪贴板 → 临时文件，返回路径（拿不到返回 nil）。
function M.grab()
  local mime = pick_mime(list_types())
  if not mime then return nil end

  local src = vim.fn.tempname() .. '.' .. (EXT_BY_MIME[mime] or 'img')
  if not dump(mime, src) then return nil end

  -- 浏览器右键复制一般是 png/webp，直接可用；截图来的 bmp 得转一道。
  if EXT_BY_MIME[mime] and EXT_BY_MIME[mime] ~= 'bmp' then return src end
  local png = to_png(src)
  vim.fn.delete(src)
  if not png then
    vim.notify('剪贴板里的图片是 BMP，转 png 失败（需要 pip3 install --user pillow）', vim.log.levels.WARN)
  end
  return png
end

--- buffer 到底是什么：
---   "file"    磁盘上的普通文件（或者刚 :e 出来、还没写的）
---   "scratch" 无文件名 buffer（:enew 随手记）——《M-v》在这种 buffer 里**不粘**：
---             图要放在「<文件名>.d/」旁边，可它还没名字，没地方可放。
---             硬塞一个 /tmp/ 绝对路径只会把垃圾换个地方堆，而且等它 :w 到别处后
---             那个绝对路径就成了一根死链接，甚至指向已被清理的临时文件。
---   "other"   不属于前两种——mini.files 的 explorer buffer 名字长这样：
---             `minifiles:/6`（不是路径！），terminal/quickfix 则是 buftype ~= ''。
---             这种 buffer 里的每一行都可能是 mini.files 的文件操作指令，
---             往里插一行 `![](…)` 后一 :w 就可能真去建一个文件，所以直接不粘。
local function buffer_kind()
  local name = vim.api.nvim_buf_get_name(0)
  if vim.bo.buftype ~= '' then return 'other' end
  if name == '' then return 'scratch' end
  -- minifiles: / oil-:// / fugitive:// … 这类带 scheme 的伪路径
  if name:match('^%w[%w+.-]*:') then return 'other' end
  -- 目录 buffer（netrw/oil 未接管时）：%:t 是空串，会算出个 ".d/" 来
  if vim.fn.isdirectory(name) == 1 then return 'other' end
  return 'file'
end

--- <M-v> 的入口：有图就存图插模板，没图就只说一声（不去碰 powershell）。
function M.paste()
  local not_a_file = {
    other = '当前 buffer 不是文件（mini.files / 终端 / quickfix），不粘图',
    scratch = 'buffer 还没有文件名：先 :w 存成文件，图才能放到 <文件名>.d/ 里',
  }
  local kind = buffer_kind()
  if not_a_file[kind] then
    vim.notify(not_a_file[kind], vim.log.levels.WARN)
    return
  end

  local path = M.grab()
  if not path then
    if wl_available() then
      vim.notify('剪贴板里没有图片', vim.log.levels.WARN)
    else
      vim.notify('没有 wl-clipboard 或不在 Wayland/WSLg 会话里', vim.log.levels.WARN)
    end
    return
  end

  -- api_opts 只对这一次调用生效。copy_images=true 才会真的把图拷进目录，否则
  -- img-clip 只把临时路径当文本插进来（而临时文件马上就被删了）。
  require('img-clip').paste_image({ copy_images = true }, path)
  vim.fn.delete(path)
end

return M
