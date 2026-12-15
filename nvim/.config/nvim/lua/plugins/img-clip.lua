-- 把剪贴板里的图片贴成文件 + 文本引用（img-clip.nvim）。
--
-- Neovim 自己读不了位图剪贴板，img-clip 负责取名/落盘/插模板，取字节的活
-- 交给 config/clipimg.lua（本机 WSL2+WSLg，里面有两个 WSL 特有的坑要绕，
-- 所以没直接用 :PasteImage）。唯一依赖是 wl-clipboard（:checkhealth img-clip）。
--
-- 两种落点：
--   1) 普通笔记：存到**和文件同名加 .d 的目录**（note.md → note.md.d/），插相对路径
--      ![](note.md.d/xxx.png)，图跟笔记同目录、一起进 git，不用额外记「assets 到底放哪层」。
--   2) pi 自己的临时文件：Ctrl-G 的 prompt（ft=piprompt）和 /transcript 的快照都在
--      /tmp/pi-*/ 底下，**不能**按同名目录来：/tmp/pi-editor-*/ 在编辑器退出时就被
--      pi 整个 rm -rf，而图片要活到你在输入框敲下 Enter 那一刻。统一存 /tmp/pi-paste/
--      并写绝对路径；pi 侧扩展 paste-image.ts 提交时会把这种引用读成 image block，
--      效果等同在输入框里按 alt-v。
return {
  'HakonHarnes/img-clip.nvim',
  -- 不懒加载：<M-v> 的处理函数里要 require('img-clip')，插件本身很小也没副作用，
  -- 省得担心"按得太早插件还没加载"。
  lazy = false,
  keys = {
    -- 和 pi 输入框里的 alt-v 对齐：不管在笔记里还是 Ctrl-G buffer 里，都是 alt-v。
    {
      '<M-v>',
      function() require('config.clipimg').paste() end,
      mode = { 'n', 'i' },
      desc = 'Paste image from clipboard',
    },
  },
  opts = {
    default = {
      -- note.md → 图放 note.md.d/：一个 markdown 文件配一个同名目录，不用在每层目录
      -- 里都放一个叫 assets 的桶（`assets/` 一旦发生多文件共用就分不清图属于哪篇）。
      dir_path = function() return vim.fn.expand('%:t') .. '.d' end,
      -- dir_path 相对「当前文件所在目录」，不是 cwd；否则从仓库根开 nvim、编辑
      -- go/xxx.md 时图会全落到仓库根去。
      relative_to_current_file = true,
      extension = 'png',
      -- 时间戳只到秒，而一秒内连贴两张真会出现——撞名后 img-clip 走的是 `cp`（直接覆盖、
      -- 不报错），两张图会默默变成一张。加 4 位随机数把概率压到可忽略。
      file_name = function()
        return os.date('%Y-%m-%d-%H-%M-%S') .. '-' .. ('%04x'):format(math.random(0, 0xffff))
      end,
      -- 默认每次都要在命令行敲个文件名，太啰嗦；时间戳够用了，要改名事后 :mv。
      prompt_for_file_name = false,
      -- 传进来的是临时文件路径，不 copy 的话 img-clip 只会把临时路径当文本插入。
      copy_images = true,
    },
    filetypes = {
      markdown = {
        template = '![$CURSOR]($FILE_PATH)',
        url_encode_path = true,
        download_images = false,
      },
    },
    -- custom 比其他几层先求值，而且是逐项覆盖（template 没写就退回 filetype 的）。
    custom = {
      {
        -- pi 产的临时文件都在 /tmp/pi-* 下：pi-editor-*/prompt.md（Ctrl-G）、
        -- pi-transcript/*.md（/transcript 快照），以及 pi-job / pi-sealed 之类。
        -- 它们不是笔记，不该在系统临时目录里造 note.md.d/；图也丢 /tmp，和 pi 自己的
        -- 临时目录同一个生命周期（重启就清）。
        trigger = function()
          return vim.api.nvim_buf_get_name(0):match('^/tmp/pi%-') ~= nil
        end,
        dir_path = '/tmp/pi-paste',
        use_absolute_path = true,
        relative_to_current_file = false,
        -- 不 url-encode：路径要原封不动交给 pi 的 read / paste-image.ts 去吃。
        url_encode_path = false,
        template = '![$CURSOR]($FILE_PATH)',
      },
    },
  },
  config = function(_, opts)
    -- img-clip 的 file_name 是普通函数，math.random 不种一下每个进程都会给同一个序列。
    math.randomseed(tonumber((vim.uv or vim.loop).hrtime() % 2147483647))

    -- WSL 补丁：img-clip 的 util.execute 只要 has('wsl') 为真，就把每条命令都套成
    -- `powershell.exe -NoProfile -Command '...'`（本意是在 Windows 侧执行）。可我们
    -- 的命令（cp / curl / wl-paste / base64）全是 Linux 侧 POSIX 命令，被这么一套就
    -- 全废；更糟的是 copy_file 只看返回值不看 exit_code，失败还是静默的（图没了但引用
    -- 已经插进 buffer）。第二个参数 execute_directly 能绕过这层包装，它的语义就是
    -- "命令已经是对的，直接跑"。副作用：clipboard 里那几条 powershell 分支会失效，
    -- 但 <M-v> 根本不走它们（见 config/clipimg.lua），:PasteImage 也就只对文本/URL 有效。
    -- 上游修好之后（issue 里搜 WSL）这一段可以删。
    local util = require('img-clip.util')
    local execute = util.execute
    util.execute = function(command) return execute(command, true) end

    require('img-clip').setup(opts)

    -- alt 键在某些终端/中继里会被吃掉（WSLg + tmux + 终端三层都可能截），
    -- 留一个命令当保险和排错手段。
    vim.api.nvim_create_user_command('ClipImage', function()
      require('config.clipimg').paste()
    end, { desc = 'Paste image from clipboard' })
  end,
}
