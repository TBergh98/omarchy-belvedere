-- Hyprland's side of the overview, loaded by one line in
-- ~/.config/hypr/bindings.lua.

-- Blur with xray shows the wallpaper behind the overview and leaves out the
-- windows in between. Hyprland fades the blur in and out; with no_anim it would
-- replace the windows in a single frame. Overview.qml fades what is on top.
hl.layer_rule({
  match = { namespace = "^tbergh-belvedere$" },
  blur = true, xray = true, ignore_alpha = 0.05, animation = "fade",
})

-- The overview takes every other shortcut while open; dont_inhibit lets this one
-- close it too, whichever key it is.
o.bind("SUPER + E", "Window overview", "omarchy-shell shell toggle tbergh.belvedere", { dont_inhibit = true })

hl.gesture({ fingers = 4, direction = "up", disable_inhibit = true, action = function()
  hl.dispatch(hl.dsp.exec_cmd("omarchy-shell shell toggle tbergh.belvedere"))
end })

-- While open, the overview takes the other shortcuts, so Super + W closes the window
-- selected there and not the one underneath. Volume, brightness, media and
-- dictation keys should still work: bind Omarchy's own a second time, exempt
-- from that, and enable the copies only while the overview is on screen.
local copies = {}
local bind = hl.bind
hl.bind = function(keys, dispatcher, options)
  local opts = {}
  for k, v in pairs(options or {}) do opts[k] = v end
  opts.description = nil -- or the keybindings menu lists them twice
  opts.dont_inhibit = true
  local copy = bind(keys, dispatcher, opts)
  copy:set_enabled(false)
  table.insert(copies, copy)
  return copy
end
local defaults = (os.getenv("OMARCHY_PATH") or "/usr/share/omarchy") .. "/default/hypr/bindings/"
pcall(dofile, defaults .. "media.lua")
pcall(dofile, defaults .. "dictation.lua")
hl.bind = bind

local surfaces = 0 -- one per monitor
local function count(step)
  return function(layer)
    if layer.namespace ~= "tbergh-belvedere" then return end
    local before = surfaces
    surfaces = math.max(0, surfaces + step)
    if (before > 0) == (surfaces > 0) then return end
    for _, copy in ipairs(copies) do
      -- Hyprland dereferences an expired handle in every method but tostring().
      if tostring(copy) ~= "HL.Keybind(expired)" then copy:set_enabled(surfaces > 0) end
    end
  end
end
hl.on("layer.opened", count(1))
hl.on("layer.closed", count(-1))
