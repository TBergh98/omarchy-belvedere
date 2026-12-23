.pragma library

// What the overview shows and which Hyprland commands it sends, as plain
// functions over hyprctl's JSON. Nothing here touches QML, so test/ runs it.

var SLOTS = 10
var MINIMIZED = "special:minimized"
var SCRATCHPAD = "special:scratchpad"
var CONSOLE = "special:qconsole"
var ORIGIN_TAG = /^omarchy-minimized-from-([1-9][0-9]*)\*?$/

// ---------------------------------------------------------------- numbering

// Connector -> block of ten workspaces, from Omarchy's state file (see
// default/hypr/monitor-workspaces.lua).
function parseBlocks(text) {
  var out = {}
  String(text || "").split("\n").forEach(function(line) {
    var f = line.split("\t")
    if (f.length >= 3 && f[1] !== "" && /^\d+$/.test(f[0])) out[f[1]] = parseInt(f[0], 10)
  })
  return out
}

// Scratchpad, console and the like, as opposed to a workspace with a name.
function isSpecial(name) { return /^special(:|$)/.test(name) }
// A workspace's identity on screen. Named ones have no number, so id is -1.
function keyOf(id, name) { return id > 0 ? "ws:" + id : isSpecial(name) ? name : "name:" + name }

function blockOf(id) { return Math.floor((id - 1) / SLOTS) }
function slotOf(id) { return (id - 1) % SLOTS + 1 }

function monitorLabel(mon) {
  if (/^(eDP|LVDS|DSI)/.test(mon.name)) return ""
  var model = String(mon.model || "")
  return model && !/^0x/i.test(model) ? model : mon.name
}

// ------------------------------------------------------------------ reading

// raw: { monitors, workspaces, clients } as hyprctl prints them.
function read(raw, blocks) {
  var monitors = (raw.monitors || []).filter(function(m) { return !m.disabled }).map(function(m) {
    var turned = m.transform % 2 === 1
    var scale = m.scale || 1
    var r = m.reserved || [0, 0, 0, 0]
    var active = m.activeWorkspace && m.activeWorkspace.id > 0 ? m.activeWorkspace.id : -1
    return {
      id: m.id, name: m.name, label: monitorLabel(m), focused: !!m.focused, active: active,
      activeName: m.activeWorkspace && m.activeWorkspace.name ? String(m.activeWorkspace.name) : "",
      special: m.specialWorkspace && m.specialWorkspace.name ? m.specialWorkspace.name : "",
      block: blocks[m.name] !== undefined ? blocks[m.name] : (active > 0 ? blockOf(active) : 0),
      x: m.x + r[0], y: m.y + r[1],
      w: Math.max(1, (turned ? m.height : m.width) / scale - r[0] - r[2]),
      h: Math.max(1, (turned ? m.width : m.height) / scale - r[1] - r[3])
    }
  })
  monitors.sort(function(a, b) { return a.block - b.block || a.x - b.x })

  var workspaces = (raw.workspaces || []).filter(function(w) { return w.name && !isSpecial(w.name) }).map(function(w) {
    return { id: w.id > 0 ? w.id : -1, name: String(w.name), monitor: w.monitor }
  })
  monitors.forEach(function(m) {
    if (m.active > 0 && !workspaces.some(function(w) { return w.id === m.active }))
      workspaces.push({ id: m.active, name: String(m.active), monitor: m.name })
  })

  var windows = (raw.clients || []).filter(function(c) {
    return c.mapped && validAddress(c.address) && c.workspace && c.workspace.name
  }).map(function(c) {
    var origin = 0
    ;(c.tags || []).forEach(function(t) { var m = ORIGIN_TAG.exec(t); if (m) origin = parseInt(m[1], 10) })
    var at = c.at || [0, 0], size = c.size || [16, 9]
    return {
      address: c.address, cls: String(c["class"] || c.initialClass || ""), title: String(c.title || c.initialTitle || ""),
      workspace: String(c.workspace.name), // Special and named workspaces carry no number.
      workspaceId: c.workspace.id > 0 ? c.workspace.id : -1, monitorId: c.monitor,
      x: at[0], y: at[1], w: Math.max(1, size[0]), h: Math.max(1, size[1]),
      floating: !!c.floating, fullscreen: c.fullscreen || 0, tabs: (c.grouped || []).length,
      tags: c.tags || [], origin: origin,
      focus: typeof c.focusHistoryID === "number" && c.focusHistoryID >= 0 ? c.focusHistoryID : 9999
    }
  })
  return { monitors: monitors, workspaces: workspaces, windows: windows }
}

function focusedMonitor(data) {
  return data.monitors.filter(function(m) { return m.focused })[0] || data.monitors[0] || null
}
function monitorNamed(data, name) {
  return data.monitors.filter(function(m) { return m.name === name })[0] || null
}
function windowAt(data, address) {
  return data.windows.filter(function(w) { return w.address === address })[0] || null
}
function hasWorkspace(data, id) {
  return data.workspaces.some(function(w) { return w.id === id })
}
function windowsOn(data, name) {
  return data.windows.filter(function(w) { return w.workspace === name })
}

// Whether a monitor is on one of its own workspaces with no window on any. It
// then shows as being on its first, whichever empty one it was left on.
function isBare(data, mon) {
  return mon.active > 0 && blockOf(mon.active) === mon.block && !data.workspaces.some(function(w) {
    return w.monitor === mon.name && blockOf(w.id) === mon.block && windowsOn(data, w.name).length > 0
  })
}
function shownActive(data, mon) { return isBare(data, mon) ? mon.block * SLOTS + 1 : mon.active }

// The highest slot a monitor shows. Hyprland forgets empty workspaces, so added
// is how far the user has asked for them.
function topSlot(data, mon, added) {
  var asked = Math.min(SLOTS, added || 0)
  if (isBare(data, mon)) return Math.max(1, asked)
  return data.workspaces.reduce(function(top, w) {
    return w.monitor === mon.name && blockOf(w.id) === mon.block ? Math.max(top, slotOf(w.id)) : top
  }, asked)
}

// ------------------------------------------------------------------ targets
//
// A target is somewhere a window can go: { key, name, id, monitor }. key is the
// card's identity on screen (see keyOf), name what Hyprland calls the workspace.

function workspaceTarget(data, id) {
  var ws = data.workspaces.filter(function(w) { return w.id === id })[0]
  var mon = ws ? monitorNamed(data, ws.monitor)
    : data.monitors.filter(function(m) { return m.block === blockOf(id) })[0]
  if (!mon || !(id > 0)) return null
  return { key: "ws:" + id, name: ws ? ws.name : String(id), id: id, monitor: mon.name }
}
function namedTarget(data, name) {
  var ws = data.workspaces.filter(function(w) { return w.id < 0 && w.name === name })[0]
  return ws ? { key: keyOf(-1, name), name: name, id: -1, monitor: ws.monitor } : null
}
function specialTarget(name) { return { key: name, name: name, id: -1, monitor: "" } }

// Where a window is now.
function currentTarget(data, win) {
  return win.workspaceId > 0 ? workspaceTarget(data, win.workspaceId)
    : isSpecial(win.workspace) ? specialTarget(win.workspace) : namedTarget(data, win.workspace)
}

// The workspace showing on a monitor, the focused one unless named.
function hereTarget(data, monitor) {
  var mon = (monitor && monitorNamed(data, monitor)) || focusedMonitor(data)
  if (!mon) return null
  return mon.active > 0 ? workspaceTarget(data, shownActive(data, mon)) : namedTarget(data, mon.activeName)
}

// Where a window comes back to from a special workspace.
function homeTarget(data, win, monitor) {
  return (win.workspace === MINIMIZED && win.origin ? workspaceTarget(data, win.origin) : null) || hereTarget(data, monitor)
}

// The monitor a minimized window belongs to: the one it goes back to.
function minimizedOn(data, win) {
  var home = win.origin ? workspaceTarget(data, win.origin) : null
  var mon = data.monitors.filter(function(m) { return m.id === win.monitorId })[0] || focusedMonitor(data)
  return home ? home.monitor : mon ? mon.name : ""
}

// ----------------------------------------------------------------- commands

function validAddress(a) { return /^0x[0-9a-f]+$/i.test(String(a || "")) }
function validName(n) { return /^[A-Za-z0-9:._ -]+$/.test(String(n || "")) }

function named(n) { return isSpecial(n) ? n : "name:" + n }
function quoted(s) { return "\"" + s + "\"" }
function windowArg(address) { return "window = " + quoted("address:" + address) }

// Moves a window without following it. Minimizing leaves the tag Omarchy's own
// minimize does, so its dock and commands know where the window came from.
function moveCommands(data, win, target) {
  if (!win || !target || !validAddress(win.address) || !validName(target.name)) return []
  if (target.monitor && !validName(target.monitor)) return []
  var out = [], w = windowArg(win.address)
  win.tags.forEach(function(t) {
    var m = ORIGIN_TAG.exec(t)
    if (m) out.push("hl.dsp.window.tag({ tag = " + quoted("-omarchy-minimized-from-" + m[1]) + ", " + w + " })")
  })
  if (target.name === MINIMIZED) {
    var here = hereTarget(data)
    var from = target.origin || (win.workspaceId > 0 ? win.workspaceId : here ? here.id : 0)
    if (from > 0) out.push("hl.dsp.window.tag({ tag = " + quoted("+omarchy-minimized-from-" + from) + ", " + w + " })")
  }
  // A numbered workspace goes by its id, any other by its name.
  var dest = target.id > 0 ? String(target.id) : named(target.name)
  out.push("hl.dsp.window.move({ workspace = " + quoted(dest) + ", follow = false, " + w + " })")
  // Hyprland opens a new workspace on the focused monitor.
  if (isMissing(data, target))
    out.push("hl.dsp.workspace.move({ workspace = " + quoted(dest) + ", monitor = " + quoted(target.monitor) + " })")
  // Bring a bare monitor to its first workspace, or the window would land out
  // of sight. Focusing it would also carry the pointer along.
  var mon = target.id > 0 ? monitorNamed(data, target.monitor) : null
  if (mon && revealed(data, mon, target))
    out.push("function() hl.get_monitor(" + quoted(mon.name) + "):set_workspace(" + quoted(dest) + ") end")
  return out
}
// Whether Hyprland has yet to create the target, or has forgotten it.
function isMissing(data, target) {
  return target.monitor !== "" && !data.workspaces.some(function(w) { return keyOf(w.id, w.name) === keyOf(target.id, target.name) })
}
function revealed(data, mon, target) {
  return mon.name === target.monitor && mon.active !== target.id && isBare(data, mon) && shownActive(data, mon) === target.id
}

function focusCommands(win) {
  if (!win || !validAddress(win.address)) return []
  var w = windowArg(win.address)
  var out = ["hl.dsp.focus({ " + w + " })"]
  if (win.floating) out.push("hl.dsp.window.alter_zorder({ mode = \"top\", " + w + " })")
  return out
}

function closeCommands(win) {
  return win && validAddress(win.address) ? ["hl.dsp.window.close({ " + windowArg(win.address) + " })"] : []
}

// Trades the places of two windows.
function swapCommands(win, other) {
  if (!win || !other || !validAddress(win.address) || !validAddress(other.address)) return []
  return ["hl.dsp.window.swap({ target = " + quoted("address:" + other.address) + ", " + windowArg(win.address) + " })"]
}

// Only within a workspace, and not a floating window with a tiled one.
function canSwap(win, other) {
  return !!win && !!other && win !== other && !isSpecial(win.workspace) && win.workspace === other.workspace && win.floating === other.floating
}

function applySwap(data, a, b) {
  var one = windowAt(data, a), two = windowAt(data, b)
  function at(w, place) {
    var next = {}
    for (var k in w) next[k] = w[k]
    next.x = place.x; next.y = place.y; next.w = place.w; next.h = place.h
    return next
  }
  return { monitors: data.monitors, workspaces: data.workspaces, windows: data.windows.map(function(w) {
    return w === one ? at(w, two) : w === two ? at(w, one) : w
  }) }
}

function visitCommands(data, target) {
  if (!target || !validName(target.name)) return []
  if (target.id > 0) {
    var mon = monitorNamed(data, target.monitor)
    if (!mon || !validName(mon.name)) return []
    return blockOf(target.id) === mon.block
      ? ["o.workspaces.focus(" + slotOf(target.id) + ", " + quoted(mon.name) + ")"]
      : ["hl.dsp.focus({ workspace = " + quoted(String(target.id)) + " })"]
  }
  if (target.name === MINIMIZED) return []
  if (!isSpecial(target.name)) return ["hl.dsp.focus({ workspace = " + quoted(named(target.name)) + " })"]
  // It opens on the focused monitor, so go to the one it was picked on.
  var shown = (target.view && monitorNamed(data, target.view)) || focusedMonitor(data)
  var out = shown && !shown.focused && validName(shown.name) ? ["hl.dsp.focus({ monitor = " + quoted(shown.name) + " })"] : []
  if (!shown || shown.special !== target.name) out.push("hl.dsp.workspace.toggle_special(" + quoted(target.name.replace(/^special:/, "")) + ")")
  return out
}

// The data as it will be once the move lands, so the picture changes at once.
function applyMove(data, address, target) {
  var out = { monitors: data.monitors, workspaces: data.workspaces.slice(), windows: data.windows.slice() }
  if (isMissing(data, target))
    out.workspaces.push({ id: target.id, name: target.name, monitor: target.monitor })
  out.monitors = data.monitors.map(function(m) {
    if (!(target.id > 0) || !revealed(data, m, target)) return m
    out.workspaces = out.workspaces.filter(function(w) { return w.id !== m.active })
    var next = {}
    for (var k in m) next[k] = m[k]
    next.active = target.id
    return next
  })
  out.windows = data.windows.map(function(w) {
    if (w.address !== address) return w
    var next = {}
    for (var k in w) next[k] = w[k]
    next.workspace = target.name
    next.workspaceId = target.id
    next.origin = target.name !== MINIMIZED ? 0 : target.origin || (w.workspaceId > 0 ? w.workspaceId : w.origin)
    var mon = target.monitor ? monitorNamed(data, target.monitor) : null
    var old = data.monitors.filter(function(m) { return m.id === w.monitorId })[0]
    if (mon && old && mon !== old) { next.x += mon.x - old.x; next.y += mon.y - old.y; next.monitorId = mon.id }
    return next
  })
  return out
}

// ---------------------------------------------------------------- reordering
//
// A workspace changes place by trading numbers with those it passes, so its
// windows keep their arrangement. to: old number -> new, both ways round.

// Moving the workspace at one place among ids to another, or null if it is there.
function reordering(ids, from, to) {
  if (from === to || !(from >= 0 && from < ids.length) || !(to >= 0 && to < ids.length)) return null
  var next = ids.slice(), out = {}
  next.splice(to, 0, next.splice(from, 1)[0])
  next.forEach(function(id, i) { if (id !== ids[i]) out[id] = ids[i] })
  return out
}
function inverse(to) {
  var out = {}
  for (var id in to) out[to[id]] = Number(id)
  return out
}

// script: the path of renumber.lua.
function renumberCommands(data, to, script) {
  if (!data.windows.some(function(w) { return to[w.workspaceId] })) return []
  var pairs = Object.keys(to).map(function(id) { return "[" + Number(id) + "] = " + Number(to[id]) })
  return ["function() dofile(" + JSON.stringify(script) + ")({ " + pairs.join(", ") + " }) end"]
}

function applyRenumber(data, to) {
  function changed(o, id, name) {
    var next = {}
    for (var k in o) next[k] = o[k]
    if (!to[o[id]]) return next
    if (o[name] === String(o[id])) next[name] = String(to[o[id]])
    next[id] = to[o[id]]
    return next
  }
  return {
    monitors: data.monitors.map(function(m) { return changed(m, "active", "activeName") }),
    workspaces: data.workspaces.map(function(w) { return changed(w, "id", "name") }),
    windows: data.windows.map(function(w) {
      var next = changed(w, "workspaceId", "workspace")
      next.origin = to[w.origin] || w.origin
      return next
    })
  }
}

// The workspaces of a scene that can change places: the monitor's own.
function ownCards(sc) { return sc.cards.filter(function(c) { return c.own }) }

// While a workspace is carried the others make room, leaving a hole where it
// would land: a place among ownCards. This is the hole for a point, given the one
// there is now. A neighbour gives way once the point is halfway across it, and
// over the hole nothing moves. Away from the workspaces it is the place it left.
function holeAt(sc, key, hole, x, y, gap) {
  var cards = ownCards(sc), from = cards.map(function(c) { return c.key }).indexOf(key)
  var near = least(cards, function(c) {
    return Math.max(c.y - y, 0, y - c.y - c.h) * 1000 + Math.max(c.x - x, 0, x - c.x - c.w)
  })
  if (from < 0 || !near || y < near.y - gap || y > near.y + near.h + gap) return from
  var at = cards.indexOf(near), after = x > near.x + near.w / 2
  return at === hole ? hole : at < hole ? at + (after ? 1 : 0) : at - (after ? 0 : 1)
}

// How far each of the others moves to leave that hole: card key -> { x, y }.
function roomFor(sc, key, hole) {
  var cards = ownCards(sc), others = cards.filter(function(c) { return c.key !== key }), out = {}
  others.forEach(function(c, i) {
    var to = cards[i < hole ? i : i + 1]
    if (to && to !== c) out[c.key] = { x: to.x - c.x, y: to.y - c.y }
  })
  return out
}

// How far a carried workspace at a point pushes a card away, before and besides
// the room it is given: most from a card's width off, fading with distance, and
// nothing from right above it, where the way out is any way.
function push(card, x, y, strength) {
  var dx = (card.x + card.w / 2 - x) / card.w, dy = (card.y + card.h / 2 - y) / card.h
  var force = strength * Math.exp((1 - dx * dx - dy * dy) / 2)
  return { x: dx * force, y: dy * force }
}

// A card is known by its number, but one drawn on screen follows its workspace
// when the number changes. faces: card key -> what it was drawn as first, where
// that differs.
function refaced(faces, to) {
  var out = {}
  for (var k in faces) out[k] = faces[k]
  for (var id in to) out["ws:" + to[id]] = faces["ws:" + id] || "ws:" + id
  return out
}
function keyOfFace(faces, face) {
  for (var k in faces) if (faces[k] === face) return k
  return face
}

// ------------------------------------------------------------------ springs
//
// A damped spring worked out exactly for a step in time, so it moves the same at
// any frame rate and can't blow up. pace is in radians a second, damping < 1.

function spring(pace, damping, dt) {
  var turn = pace * Math.sqrt(1 - damping * damping), fade = Math.exp(-damping * pace * dt)
  var c = Math.cos(turn * dt), s = Math.sin(turn * dt) / turn
  return { a: fade * (c + damping * pace * s), b: fade * s, c: -fade * pace * pace * s, d: fade * (c - damping * pace * s) }
}
// Closer than rest to its goal, and slow, it is there.
function springTo(k, at, to, speed, rest) {
  var off = at - to
  if (Math.abs(off) < rest && Math.abs(speed) < rest * 60) return { at: to, speed: 0, moving: false }
  return { at: to + k.a * off + k.b * speed, speed: k.c * off + k.d * speed, moving: true }
}

// ----------------------------------------------------------------- geometry

function covered(a, b) {
  var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  var h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h / (a.w * a.h) : 0
}

// Windows in rows of one height, as large as fit. Used where the real places
// would hide a window behind another.
function rows(windows, box, gap) {
  function pack(h) {
    var out = [], row = [], x = 0, y = 0
    function flush() {
      var shift = (box.w - (x - gap)) / 2
      row.forEach(function(r) { r.x += shift })
      row = []; x = 0; y += h + gap
    }
    windows.forEach(function(w) {
      var tw = Math.min(box.w, Math.max(0.3, Math.min(4, w.w / w.h)) * h)
      if (row.length && x + tw > box.w) flush()
      var r = { x: x, y: y, w: tw, h: h }
      row.push(r); out.push(r); x += tw + gap
    })
    if (row.length) flush()
    return { rects: out, height: y - gap }
  }
  if (!windows.length) return []
  var lo = 1, hi = box.h
  for (var i = 0; i < 20; i++) {
    var mid = (lo + hi) / 2
    if (pack(mid).height <= box.h) lo = mid
    else hi = mid
  }
  var best = pack(lo), dy = (box.h - best.height) / 2
  return best.rects.map(function(r) { return { x: box.x + r.x, y: box.y + r.y + dy, w: r.w, h: r.h } })
}

// The rectangle around the monitor and its windows: scrolled columns reach past.
function extent(windows, mon) {
  var l = mon.x, t = mon.y, r = mon.x + mon.w, b = mon.y + mon.h
  windows.forEach(function(w) {
    l = Math.min(l, w.x); t = Math.min(t, w.y); r = Math.max(r, w.x + w.w); b = Math.max(b, w.y + w.h)
  })
  return { l: l, t: t, r: r, b: b }
}

// Whether windows show better in rows than where they are: some hide others, or
// they scroll so far that the scale would leave them tiny.
function crowded(windows, mon) {
  var e = extent(windows, mon)
  return e.r - e.l > mon.w * 1.4 || windows.some(function(a) {
    return windows.some(function(b) { return a !== b && covered(a, b) > 0.6 })
  })
}

// Windows where they really are, scaled into the box.
function places(windows, mon, box) {
  var e = extent(windows, mon), l = e.l, t = e.t, r = e.r, b = e.b
  var s = Math.min(box.w / (r - l), box.h / (b - t))
  var ox = box.x + (box.w - (r - l) * s) / 2, oy = box.y + (box.h - (b - t) * s) / 2
  return windows.map(function(w) { return { x: ox + (w.x - l) * s, y: oy + (w.y - t) * s, w: w.w * s, h: w.h * s } })
}

function byPlace(a, b) { return a.x - b.x || a.y - b.y || (a.address < b.address ? -1 : 1) }

// What the overview shows on one monitor, in that monitor's coordinates: its
// workspaces, and the tray. The scratchpad and the console belong to no
// monitor, so they are on every one.
// o: { x, y, width, height, gap, pad, header, tray, trayHeader, plus }
// name: the monitor. added: the slot up to which the user asked for empty
// workspaces there, if any (see topSlot).
// Returns { cards, tiles }. A card is a target with a rectangle; a listed one
// shows its windows in rows, in order, and not where they are.
function scene(data, o, name, added) {
  var out = { cards: [], tiles: [] }
  var mon = monitorNamed(data, name)
  if (!mon) return out
  var trayTop = o.y + o.height - o.tray
  var areaH = trayTop - o.gap - o.y

  var entries = data.workspaces.filter(function(w) { return w.monitor === mon.name })
    .sort(function(a, b) { return (blockOf(a.id) !== mon.block) - (blockOf(b.id) !== mon.block) || a.id - b.id || (a.name < b.name ? -1 : 1) })
    .map(function(w) { return { id: w.id, ws: w } })
  var top = topSlot(data, mon, added), active = keyOf(shownActive(data, mon), mon.activeName), own = []
  for (var s = 1; s <= top; s++) {
    var id = mon.block * SLOTS + s
    var known = entries.filter(function(e) { return e.id === id })[0]
    if (known) own.push(known)
    else if (!hasWorkspace(data, id)) own.push({ id: id, ws: null })
  }
  entries = own.concat(entries.filter(function(e) { return blockOf(e.id) !== mon.block }))
  var next = mon.block * SLOTS + top + 1
  if (top < SLOTS && !data.workspaces.some(function(w) { return w.id === next && w.monitor !== mon.name }))
    entries.push({ id: next, ws: null, plus: true })

  // Cards of one height, in centred rows.
  function pack(h) {
    var w = (h - o.header - o.pad) * mon.w / mon.h + 2 * o.pad
    var ok = w <= o.width, x = 0, y = 0, row = [], cards = []
    w = Math.min(w, o.width)
    function flush() {
      row.forEach(function(c) { c.x += (o.width - (x - o.gap)) / 2 })
      row = []; x = 0
    }
    entries.forEach(function(e) {
      var cw = e.plus ? Math.min(o.plus, w) : w
      if (x > 0 && x + cw > o.width) {
        if (e.plus) ok = false // Smaller cards beat a "+" alone on a row.
        flush()
        y += h + o.gap
      }
      var c = { entry: e, x: x, y: y, w: cw, h: h }
      row.push(c); cards.push(c)
      x += cw + o.gap
    })
    flush()
    return { cards: cards, height: y + h, ok: ok }
  }
  var lo = o.header + o.pad + 8, hi = Math.max(lo, areaH * 0.6)
  for (var i = 0; i < 24; i++) {
    var mid = (lo + hi) / 2, p = pack(mid)
    if (p.ok && p.height <= areaH) lo = mid
    else hi = mid
  }
  var best = pack(Math.floor(lo)), dy = o.y + Math.max(0, (areaH - best.height) / 2)

  best.cards.forEach(function(c) {
    var id = c.entry.id, ws = c.entry.ws, key = keyOf(id, ws ? ws.name : "")
    var front = !c.entry.plus && active === key
    var card = {
      key: key, name: ws ? ws.name : String(id), id: id, monitor: mon.name, view: mon.name,
      kind: c.entry.plus ? "plus" : "workspace", label: blockOf(id) === mon.block ? String(slotOf(id)) : ws.name,
      active: front, here: front && mon.focused, own: !c.entry.plus && blockOf(id) === mon.block,
      x: c.x + o.x, y: c.y + dy, w: c.w, h: c.h, count: 0
    }
    if (ws) {
      var wins = windowsOn(data, ws.name).sort(byPlace)
      card.count = wins.length
      var box = { x: card.x + o.pad, y: card.y + o.header, w: card.w - 2 * o.pad, h: card.h - o.header - o.pad }
      card.listed = crowded(wins, mon)
      addTiles(out, wins, card.listed ? rows(wins, box, o.pad) : places(wins, mon, box), card)
    }
    out.cards.push(card)
  })

  // The tray: minimized, scratchpad, console, and any other special workspace
  // that holds a window.
  var names = [MINIMIZED, SCRATCHPAD, CONSOLE]
  data.windows.forEach(function(w) {
    if (isSpecial(w.workspace) && names.indexOf(w.workspace) < 0) names.push(w.workspace)
  })
  var held = names.map(function(n) { return trayWindows(data, n, mon.name) })
  var weights = held.map(function(wins) { return 1 + 0.7 * Math.min(6, wins.length) })
  var total = weights.reduce(function(a, b) { return a + b }, 0)
  var usable = o.width - o.gap * (names.length - 1), x = o.x
  names.forEach(function(n, i) {
    var wins = held[i], w = usable * weights[i] / total
    var card = {
      key: n, name: n, id: -1, monitor: "", view: mon.name, kind: "tray",
      label: n.replace(/^special:/, ""), active: false, here: false,
      x: x, y: trayTop, w: w, h: o.tray, count: wins.length, listed: true
    }
    // Minimizing onto a monitor makes it the one the window returns to.
    if (n === MINIMIZED) card.origin = Math.max(0, shownActive(data, mon))
    var box = { x: x + o.pad, y: trayTop + o.trayHeader, w: w - 2 * o.pad, h: o.tray - o.trayHeader - o.pad }
    if (wins.length) addTiles(out, wins, rows(wins, box, o.pad), card)
    out.cards.push(card)
    x += w + o.gap
  })
  return out
}

function trayWindows(data, name, monitor) {
  return windowsOn(data, name).filter(function(w) {
    return name !== MINIMIZED || minimizedOn(data, w) === monitor
  }).sort(function(a, b) { return a.focus - b.focus })
}

// Where dropping a window on a card sends it, or null if it is there already.
// A minimized window stays minimized on another monitor, so only its way back
// changes; on its own monitor it keeps the workspace it came from.
function dropTarget(data, win, card) {
  if (card.key !== MINIMIZED) return card.name === win.workspace ? null : card
  var from = currentTarget(data, win)
  var monitor = win.workspace === MINIMIZED ? minimizedOn(data, win) : from ? from.monitor : ""
  if (monitor !== card.view) return card
  return win.workspace === MINIMIZED ? null : specialTarget(MINIMIZED)
}

function addTiles(out, wins, rects, card) {
  wins.forEach(function(w, i) {
    var r = rects[i]
    out.tiles.push({ address: w.address, card: card.key, win: w, x: r.x, y: r.y, w: r.w, h: r.h })
  })
}

function trayCount(data) {
  return data.windows.filter(function(w) { return isSpecial(w.workspace) }).length
}

function cardAt(sc, x, y) {
  for (var i = sc.cards.length - 1; i >= 0; i--) {
    var c = sc.cards[i]
    if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c
  }
  return null
}
// The close button in a tile's top right corner, or null on a tile too small to
// leave room for clicking the window itself.
function closeBox(tile, size, inset) {
  if (tile.w < size * 2.5 || tile.h < size * 2) return null
  return { x: tile.x + tile.w - size - inset, y: tile.y + inset, w: size, h: size }
}
function cardByKey(sc, key) { return sc.cards.filter(function(c) { return c.key === key })[0] || null }

// ------------------------------------------------------------------- arrows
//
// dir is "left", "right", "up" or "down", and anything with x, y, w and h can be
// compared. Distance off the axis weighs more, so a press goes straight before
// it goes far.

function sideways(dir) { return dir === "left" || dir === "right" }
function sign(dir) { return dir === "left" || dir === "up" ? -1 : 1 }
function mid(r) { return { x: r.x + r.w / 2, y: r.y + r.h / 2 } }
function along(a, b, dir) { return sign(dir) * (sideways(dir) ? mid(b).x - mid(a).x : mid(b).y - mid(a).y) }
function off(a, b, dir) { return Math.abs(sideways(dir) ? mid(b).y - mid(a).y : mid(b).x - mid(a).x) }
function distance(a, b, dir) { return along(a, b, dir) + off(a, b, dir) * 2.5 }
// How far b reaches past a.
function past(a, b, dir) {
  return dir === "left" ? a.x - b.x : dir === "right" ? b.x + b.w - a.x - a.w : dir === "up" ? a.y - b.y : b.y + b.h - a.y - a.h
}
function least(list, cost) {
  var best = null, bestD = Infinity
  list.forEach(function(r) { var d = cost(r); if (d < bestD) { bestD = d; best = r } })
  return best
}

// The next of list from a, on the same row or column.
function straight(a, list, dir) {
  return least(list.filter(function(b) {
    return b !== a && along(a, b, dir) > 1 && off(a, b, dir) < (sideways(dir) ? a.h + b.h : a.w + b.w) / 2
  }), function(b) { return distance(a, b, dir) })
}
// Straight on, or else to whatever reaches further that way. A listed one goes
// on from the end of a row to the start of the next.
function onward(a, list, dir, listed) {
  var next = straight(a, list, dir)
  if (next) return next
  if (listed && sideways(dir)) return list[list.indexOf(a) + sign(dir)] || null
  return least(list.filter(function(b) {
    return b !== a && along(a, b, dir) > 1 && past(a, b, dir) > 1
  }), function(b) { return distance(a, b, dir) })
}

// The monitors that way, nearest first.
function monitorsToward(views, name, dir) {
  function rect(v) { return { x: v.x, y: v.y, w: v.width, h: v.height, name: v.name } }
  var home = views.filter(function(v) { return v.name === name }).map(rect)[0]
  if (!home) return []
  return views.map(rect).filter(function(s) { return along(home, s, dir) > 1 })
    .sort(function(a, b) { return distance(home, a, dir) - distance(home, b, dir) })
    .map(function(s) { return s.name })
}

// Where an arrow key leads from the selection: { view, card, address }, with no
// address on an empty card, or null at the outer edge. It goes window by window
// inside a card, then card by card, then to the next monitor, so there is a way
// on for as long as anything lies in that direction.
// views: what each monitor shows, { name, x, y, width, height, scene }.
// from: { view, card, address }. lit: addresses the search leaves, or null.
function step(views, from, dir, lit) {
  var side = sideways(dir), back = sign(dir) < 0

  // Everything that can be selected, in layout coordinates.
  var cards = []
  views.forEach(function(v) {
    function shift(r) { return { x: v.x + r.x, y: v.y + r.y, w: r.w, h: r.h, address: r.address || "" } }
    v.scene.cards.forEach(function(c) {
      var card = shift(c), here = v.name === from.view && c.key === from.card
      card.view = v.name; card.key = c.key; card.kind = c.kind; card.listed = !!c.listed
      card.tiles = v.scene.tiles.filter(function(t) {
        return t.card === c.key && (!lit || lit[t.address] || here && t.address === from.address)
      }).map(shift)
      if (card.tiles.length || here || !lit && c.count === 0) cards.push(card)
    })
  })
  function result(card, tile) { return { view: card.view, card: card.key, address: tile ? tile.address : "" } }
  var card = cards.filter(function(c) { return c.view === from.view && c.key === from.card })[0]
  if (!card) return cards.length ? result(cards[0], cards[0].tiles[0]) : null
  var at = card.tiles.filter(function(t) { return t.address === from.address })[0] || card

  // Into a card by its nearest side, to the window closest to where that is.
  function enter(to) {
    if (side && to.listed) return result(to, to.tiles[back ? to.tiles.length - 1 : 0])
    var c = mid(at)
    var x = Math.max(to.x, Math.min(to.x + to.w, c.x)), y = Math.max(to.y, Math.min(to.y + to.h, c.y))
    if (side) x = back ? to.x + to.w : to.x
    else y = back ? to.y + to.h : to.y
    return result(to, least(to.tiles, function(t) {
      var gap = Math.hypot(Math.max(t.x - x, 0, x - t.x - t.w), Math.max(t.y - y, 0, y - t.y - t.h))
      return gap + Math.hypot(mid(t).x - x, mid(t).y - y) / 1000 // Breaks ties.
    }))
  }
  // The closest row, then the card most in line with the window.
  function row(list) {
    return least(list, function(c) { return Math.abs(along(card, c, dir)) * 1000 + off(at, c, dir) })
  }
  function ahead(c) { return along(card, c, dir) > 1 }

  var tile = at === card ? null : onward(at, card.tiles, dir, card.listed)
  if (tile) return result(card, tile)

  var tray = card.kind === "tray"
  var mine = cards.filter(function(c) { return c.view === card.view })
  var next
  if (side) {
    // The workspaces and the "+", or the tray. Left may climb to a row above,
    // but holding a key never goes back on the numbers.
    var alike = mine.filter(function(c) { return (c.kind === "tray") === tray })
    next = straight(card, alike, dir) || (back ? onward(card, alike.slice(0, alike.indexOf(card)), dir) : null)
  } else next = row(mine.filter(ahead))
  if (next) return enter(next)

  // Sideways, to the near end of the next monitor: its "+" or its first
  // workspace, whichever row that is on. From tray to tray, if it holds any.
  var names = monitorsToward(views, card.view, dir)
  for (var i = 0; i < names.length; i++) {
    var there = cards.filter(function(c) { return c.view === names[i] })
    if (!there.length) continue
    if (!side) return enter(row(there.filter(ahead)) || row(there))
    var some = there.filter(function(c) { return (c.kind === "tray") === tray })
    if (!some.length) some = there
    return enter(some[back ? some.length - 1 : 0])
  }
  // With no monitor further right, the "+" is the last stop, on any row.
  var plus = dir === "right" && !tray && card.kind !== "plus" ? mine.filter(function(c) { return c.kind === "plus" })[0] : null
  return plus ? enter(plus) : null
}

function recent(windows) {
  return windows.slice().sort(function(a, b) { return a.focus - b.focus })[0] || null
}
