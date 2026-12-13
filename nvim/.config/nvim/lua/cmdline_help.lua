-- 给 `:` 命令行补全的命令名加上说明（类 VSCode / Emacs 的体验）
--
-- 背景：blink.cmp 自带的 cmdline 源只产生 label，没有 documentation/detail，
-- 所以在 : 模式里即使开了 completion.documentation.auto_show，文档窗口也是空的。
-- 这里把 cmdline 源包一层：
--
--   1. 菜单里每条命令右边带一句话说明（类似 Emacs 的 marginalia / M-x 列表），
--      数据来自 runtime 的 doc/index.txt（“Index of all commands”，一行一条）。
--   2. 选中条目时在文档窗口显示用法 + 帮助文档的第一段（VSCode 那样的详情面板）。
--      帮助文本按需在 resolve 阶段才去 doc/tags 里查，并按命令名缓存，
--      所以只对真正要显示的条目付出代价。
--
-- 用户自定义命令用 nvim_get_commands 的 desc / definition。

local inner = require('blink.cmp.sources.cmdline')

local M = {}

-- 文档窗口里最多显示多少行帮助原文
local MAX_HELP_LINES = 12

-- ---------------------------------------------------------------- doc/index.txt

--- 命令名 -> { usage = ':mks[ession]', desc = 'write session info to a file' }
---@type table<string, { usage: string, desc: string }>?
local index_cache

local function build_index()
  local index = {}
  for _, index_file in ipairs(vim.api.nvim_get_runtime_file('doc/index.txt', true)) do
    local file = io.open(index_file, 'r')
    if file then
      local current
      for line in file:lines() do
        local name, usage, desc = line:match('^|:(%S-)|%s+(%S+)%s+(.*%S)')
        if name then
          index[name] = { usage = usage, desc = desc }
          current = name
        elseif current and line:match('^%s+%S') then
          -- 说明太长会折行，续行以 tab 开头
          index[current].desc = index[current].desc .. ' ' .. vim.trim(line)
        else
          current = nil
        end
      end
      file:close()
    end
    if next(index) ~= nil then break end
  end
  return index
end

local function get_index()
  if index_cache == nil then index_cache = build_index() end
  return index_cache
end

-- ---------------------------------------------------------------- doc/tags

--- tag 索引：{ [':write'] = { path = '<runtime>/doc/editing.txt', pattern = '/*:write*' } }
---@type table<string, { path: string, pattern: string }>?
local tag_index

local function build_tag_index()
  local index = {}
  for _, tags_file in ipairs(vim.api.nvim_get_runtime_file('doc/tags', true)) do
    local dir = vim.fs.dirname(tags_file)
    local file = io.open(tags_file, 'r')
    if file then
      for line in file:lines() do
        local name, doc, pattern = line:match('^(%S+)\t([^\t]+)\t(.+)$')
        if name and name:sub(1, 1) == ':' and index[name] == nil then
          index[name] = { path = dir .. '/' .. doc, pattern = pattern }
        end
      end
      file:close()
    end
  end
  return index
end

local function get_tag_index()
  if tag_index == nil then tag_index = build_tag_index() end
  return tag_index
end

--- 去掉一行的 *tag* 标记（可能多个）和行尾空白
local function clean_line(line) return (line:gsub('%*[^%s*]+%*', ''):gsub('%s+$', '')) end

--- 取出帮助文件里 tag 所在处的第一段（到空行为止）
---@param tag string 例如 ':write'
---@return string[]?
local function read_help(tag)
  local entry = get_tag_index()[tag]
  if not entry then return nil end

  local file = io.open(entry.path, 'r')
  if not file then return nil end

  -- tags 文件里的第三列是搜索命令，例如 '/*:w* *:write*'
  local needles = { entry.pattern:gsub('^/', ''), '*' .. tag .. '*' }

  local snippet
  for _, needle in ipairs(needles) do
    local raw = {}
    local started = false
    for line in file:lines() do
      if not started then
        if line:find(needle, 1, true) then
          started = true
          raw[1] = line
        end
      elseif line:match('^%s*$') then
        break
      else
        raw[#raw + 1] = line
        if #raw >= MAX_HELP_LINES then break end
      end
    end

    -- 有的 tag 独占一行（例如 '*:lua=* *:lua*'），去掉标记后为空，跳过这些行
    snippet = {}
    for _, line in ipairs(raw) do
      line = clean_line(line)
      if #snippet > 0 or line:match('%S') then snippet[#snippet + 1] = line end
    end

    if #snippet > 0 then break end
    snippet = nil
    file:seek('set', 0)
  end
  file:close()

  return snippet
end

-- ---------------------------------------------------------------- 查询

--- 命令名 -> { detail?, documentation? }，false 表示查过但没有
---@type table<string, { detail: string?, documentation: table? }|false>
local cache = {}

---@param name string 命令名，例如 'write'
function M.lookup(name)
  if cache[name] ~= nil then return cache[name] or nil end

  local index_entry = get_index()[name]
  local snippet = read_help(':' .. name)
  local user_cmd = vim.api.nvim_get_commands({})[name]

  local detail
  if user_cmd and user_cmd.definition ~= '' then
    detail = vim.trim(user_cmd.definition)
  elseif index_entry then
    detail = index_entry.usage
  elseif snippet then
    detail = snippet[1]
  end

  local lines = {}
  if user_cmd and user_cmd.desc ~= '' then
    lines[#lines + 1] = user_cmd.desc
    lines[#lines + 1] = ''
  end
  if snippet then
    lines[#lines + 1] = '```vim'
    vim.list_extend(lines, snippet)
    lines[#lines + 1] = '```'
  elseif index_entry then
    lines[#lines + 1] = index_entry.desc
  end

  local info
  if detail or #lines > 0 then
    info = {
      detail = detail,
      documentation = #lines > 0 and { kind = 'markdown', value = table.concat(lines, '\n') } or nil,
    }
  end

  cache[name] = info or false
  return info
end

--- 光标处是不是在“命令名”的位置（而不是参数、文件路径、表达式等）
---@param context blink.cmp.Context
local function at_command_position(context)
  if context == nil then return false end
  if context.mode ~= 'cmdline' and context.mode ~= 'cmdwin' then return false end

  -- blink 的 line 不含行首的 ':'，但 bounds.start_col 是按含 ':' 的列算的，
  -- 所以两种偏移都试一下：光标前只有 range / 修饰符，才认为在命令名位置
  local line = context.line or ''
  local start_col = (context.bounds and context.bounds.start_col) or 1

  local function only_range_chars(text) return text:match("^[%s%d%.,;'<>+-%%]*$") ~= nil end

  return only_range_chars(line:sub(1, start_col - 1)) or only_range_chars(line:sub(1, start_col))
end

--- 给菜单里的命令名加一句话说明（Emacs marginalia 那种效果）
function M.decorate(items)
  local index = get_index()
  for _, item in ipairs(items) do
    local description = item.labelDetails and item.labelDetails.description
    if description == nil and item.label then
      local entry = index[item.label]
      if entry then
        item.labelDetails = vim.tbl_extend('force', item.labelDetails or {}, { description = entry.desc })
      end
    end
  end
  return items
end

-- ---------------------------------------------------------------- blink source

--- blink.cmp 的 source 接口：包一层内置的 cmdline 源，其余方法透传
function M.new(opts, config)
  opts = opts or {}
  local impl = inner.new(opts, config)

  local self = setmetatable({}, {
    __index = function(_, key)
      local value = impl[key]
      if type(value) ~= 'function' then return value end
      return function(_, ...) return value(impl, ...) end
    end,
  })

  -- 菜单里是否带一句话说明，可用 opts = { menu_description = false } 关掉
  local menu_description = opts.menu_description ~= false

  function self.get_completions(_, context, on_items)
    impl:get_completions(context, function(response)
      if
        menu_description
        and type(response) == 'table'
        and type(response.items) == 'table'
        and at_command_position(context)
      then
        M.decorate(response.items)
      end
      on_items(response)
    end)
  end

  -- blink 只在要显示文档或接受条目时调用 resolve
  -- 注意签名：blink 以 module:resolve(item, callback) 调用，第一个参数是 self，不带 context
  function self.resolve(_, item, callback)
    item = vim.deepcopy(item)
    local context = require('blink.cmp').get_context()
    if item.documentation == nil and item.detail == nil and at_command_position(context) then
      local info = M.lookup(item.label)
      if info then
        item.detail = info.detail
        item.documentation = info.documentation
      end
    end
    callback(item)
  end

  return self
end

return M
