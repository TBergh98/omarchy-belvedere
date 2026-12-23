-- Gives workspaces other numbers, run by model.js's renumberCommands. to maps
-- each number to its new one, both ways round: { [3] = 2, [2] = 3 }. The
-- windows stay where they are inside their workspace. What Omarchy keeps by
-- number goes along: the layout, where minimized windows return to, and which
-- unplugged monitor a workspace came from.
local paths = require("default.hypr.paths")
local STATE = paths.state_home .. "/omarchy/"
local LAYOUTS = STATE .. "workspace-layouts/"
local MERGED = STATE .. "monitors/workspaces-merged"

local function read(path)
  local file = io.open(path, "r")
  if not file then return "" end
  local text = file:read("a")
  file:close()
  return text
end
local function write(path, text)
  local file = io.open(path, "w")
  if file then file:write(text); file:close() end
end

-- Hyprland refuses a number in use, so go in an order that finds each one free,
-- through a spare number where they go round in a circle.
local function change_ids(to)
  local left, spare = {}, 2147483000
  for from, id in pairs(to) do
    local workspace = hl.get_workspace(tostring(from))
    if workspace then
      left[from] = id
      -- The rule for a number decides the layout of whatever arrives there.
      hl.workspace_rule({ workspace = tostring(id), layout = workspace.tiled_layout })
    end
  end
  local function change(from, id)
    hl.dispatch(hl.dsp.workspace.change_id({ workspace = tostring(from), id = id }))
  end
  while next(left) do
    local moved = false
    for from, id in pairs(left) do
      if not left[id] then
        change(from, id)
        left[from] = nil
        moved = true
        break
      end
    end
    if not moved then
      local from, id = next(left)
      change(from, spare)
      left[from], left[spare] = nil, id
    end
  end
end

-- As omarchy-hyprland-workspace-layout-toggle saves them: one file for each
-- number that differs from the default.
local function move_modes(to)
  local default = read(LAYOUTS .. "default.lua"):match('default = "(%a+)"') or hl.get_config("general.layout")
  local saved, changed = {}, false
  for from in pairs(to) do saved[from] = read(LAYOUTS .. from .. ".lua"):match('mode = "(%a+)"') end
  for from, id in pairs(to) do
    if saved[from] ~= saved[id] then
      changed = true
      local apply = { workspace = tostring(id), mode = saved[from] or default }
      o.workspace_mode(apply)
      if saved[from] then
        write(LAYOUTS .. id .. ".lua", string.format("o.workspace_mode({ workspace = %q, mode = %q })\n", apply.workspace, apply.mode))
      else
        os.remove(LAYOUTS .. id .. ".lua")
      end
    end
  end
  if changed then
    hl.dispatch(hl.dsp.exec_cmd("omarchy-shell -q omarchy.workspaces refresh; omarchy-shell -q omarchy.dock refresh"))
  end
end

local function move_origins(to)
  for _, window in ipairs(hl.get_windows()) do
    for _, tag in ipairs(window.tags or {}) do
      local from = tonumber(tag:match("^omarchy%-minimized%-from%-(%d+)%*?$"))
      if from and to[from] then
        local address = "address:" .. window.address
        hl.dispatch(hl.dsp.window.tag({ tag = "-omarchy-minimized-from-" .. from, window = address }))
        hl.dispatch(hl.dsp.window.tag({ tag = "+omarchy-minimized-from-" .. to[from], window = address }))
      end
    end
  end
end

-- Omarchy reads this file only as the config loads.
local function move_merged(to)
  local text, changed = read(MERGED), false
  text = text:gsub("[^\n]+", function(line)
    local id, rest = line:match("^(%d+)(\t.+)$")
    if not id or not to[tonumber(id)] then return line end
    changed = true
    return to[tonumber(id)] .. rest
  end)
  if changed then
    write(MERGED, text)
    hl.dispatch(hl.dsp.exec_cmd("hyprctl reload"))
  end
end

return function(to)
  change_ids(to)
  move_modes(to)
  move_origins(to)
  move_merged(to)
end
