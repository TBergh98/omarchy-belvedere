import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Wayland
import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "model.js" as Model
import "match.js" as Match

// Every open window, each monitor showing its own: a card per workspace, and a
// tray for minimized windows and the scratchpad. Windows are dragged or sent by
// key from one to another, across monitors too, and workspaces into another order.
//
// model.js turns hyprctl's JSON into rectangles and commands; this file keeps
// the state, draws the rectangles and handles input. All monitors share one
// state, and the one focused at opening has the keyboard. All windows are
// siblings above all cards, so a drag never changes parents.
Item {
  id: root

  property var shell: null
  property var manifest: null
  property var service: null            // Snapshots.qml

  property bool opened: false
  property var info: ({ monitors: [], workspaces: [], windows: [] })   // Model.read()
  property var blocks: ({})
  property string query: ""
  property string selectedAddress: ""
  property string selectedCard: ""
  property var undoStack: []            // [{ address, target }], [{ address, swapped }] or [{ renumbered }]
  property var added: ({})              // monitor -> slot up to which "+" added workspaces, until closed

  property string home: ""              // monitor with the keyboard
  property string selectedView: ""      // monitor the selection is shown on
  property bool seeThrough: false       // blur hides the windows underneath

  property string dragAddress: ""       // window being carried
  property var dropCard: null           // card under it
  property string dropTile: ""          // window it would trade places with
  property var grab: null               // its tile when picked up, and where
  property string dragCard: ""          // workspace being carried, on selectedView
  property int hole: -1                 // the place the others leave for it
  property var pivot: ({ x: 0, y: 0 })   // the point it is held by, on its card
  property string landing: ""           // workspace gliding to its place, above the others
  property var faces: ({})              // see Model.refaced()
  readonly property bool dragging: dragAddress !== "" || dragCard !== ""
  property real dragX: 0                // pointer, in layout coordinates
  property real dragY: 0

  // What each monitor shows: { name, x, y, width, height, scene, tiles, cards }.
  readonly property int margin: Style.space(36)
  readonly property int searchTop: Style.space(24)
  readonly property int searchHeight: Style.space(34)
  readonly property int hintsHeight: Style.space(20)
  readonly property var views: {
    var out = []
    Quickshell.screens.forEach(function(s) {
      if (!Model.monitorNamed(root.info, s.name)) return
      var top = searchTop + searchHeight + Style.space(16)
      var scene = Model.scene(root.info, {
        x: margin, y: top, width: Math.max(100, s.width - 2 * margin),
        height: Math.max(100, s.height - top - hintsHeight - Style.space(28)),
        gap: Style.space(16), pad: Style.space(8), header: Style.space(32),
        tray: Style.space(Model.trayCount(root.info) > 0 ? 132 : 64), trayHeader: Style.space(28), plus: Style.space(90)
      }, s.name, root.added[s.name])
      var view = { name: s.name, x: s.x, y: s.y, width: s.width, height: s.height, scene: scene, tiles: {}, cards: {} }
      scene.tiles.forEach(function(t) { view.tiles[t.address] = t })
      scene.cards.forEach(function(c) { view.cards[c.key] = c })
      out.push(view)
    })
    return out
  }
  readonly property var noView: ({ name: "", x: 0, y: 0, width: 0, height: 0, scene: { tiles: [], cards: [] }, tiles: {}, cards: {} })
  function viewNamed(name) {
    return root.views.filter(function(v) { return v.name === name })[0] || root.noView
  }
  function viewAt(x, y) {
    return root.views.filter(function(v) { return x >= v.x && x < v.x + v.width && y >= v.y && y < v.y + v.height })[0] || root.noView
  }
  readonly property var selectedCardInfo: root.viewNamed(root.selectedView).cards[root.selectedCard] || null

  readonly property var windowsByAddress: {
    var out = {}
    root.info.windows.forEach(function(w) { out[w.address] = w })
    return out
  }
  // Addresses the search leaves lit, or null without a search.
  readonly property var hits: {
    if (!root.query.trim()) return null
    var out = {}
    Match.filter(root.info.windows.map(function(w) {
      return { address: w.address, title: w.title, app: root.appFor(w.cls).name, workspace: root.placeName(w), focus: w.focus }
    }), root.query).forEach(function(w, i) { out[w.address] = i + 1 })
    return out
  }
  // What the window's card is called on screen, for the search.
  function placeName(win) {
    if (win.workspaceId > 0) return String(Model.slotOf(win.workspaceId))
    return Model.isSpecial(win.workspace) ? root.trayName(win.workspace) : win.workspace
  }
  function trayName(name) {
    var special = name.replace(/^special:/, "")
    return strings.t("tray." + special, special)
  }
  // Once hits has followed the query.
  onQueryChanged: Qt.callLater(root.selectBest)
  function selectBest() {
    if (!root.hits) return
    for (var a in root.hits) if (root.hits[a] === 1) root.select(a)
  }
  onOpenedChanged: if (root.service) root.service.paused = root.opened

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // ------------------------------------------------------------ shell hooks

  function open(payloadJson) {
    if (root.opened) return
    root.query = ""
    root.selectedAddress = ""
    root.selectedCard = ""
    root.undoStack = []
    root.added = ({})
    root.faces = ({})
    root.cancelDrag()
    root.refresh()
  }

  function close() {
    root.run([])
    root.opened = false
    root.cancelDrag()
  }

  function dismiss() {
    root.close()
    if (root.shell) root.shell.hide("tbergh.belvedere")
  }

  HotCorner {
    id: hotCorner
    onPushed: if (!root.dragging && root.shell) root.shell.toggle("tbergh.belvedere", "{}")
  }

  // ------------------------------------------------------------------- data

  FileView {
    path: (Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state") + "/omarchy/monitors/workspaces"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.blocks = Model.parseBlocks(text())
    onLoadFailed: root.blocks = ({})
  }

  property bool stale: false
  function refresh() {
    root.run([])
    if (probe.running) root.stale = true
    else probe.running = true
  }

  Process {
    id: probe
    command: ["sh", "-c", "printf '{\"monitors\":'; hyprctl -j monitors; printf ',\"workspaces\":'; hyprctl -j workspaces; printf ',\"clients\":'; hyprctl -j clients; printf ',\"blur\":'; hyprctl -j getoption decoration:blur:enabled; printf '}'"]
    stdout: StdioCollector { onStreamFinished: root.loaded(text) }
    onExited: if (root.stale) { root.stale = false; root.refresh() }
  }

  function loaded(text) {
    var raw = null
    try { raw = JSON.parse(text) } catch (e) { console.warn("tbergh.belvedere: unreadable hyprctl output"); return }
    // A picture that changes under what is carried would move its target.
    if (root.dragging) { settle.restart(); return }
    root.info = Model.read(raw, root.blocks)
    root.seeThrough = !!raw.blur && (raw.blur.bool === true || raw.blur.int === 1)
    var mon = Model.focusedMonitor(root.info)
    if (mon && (!root.opened || !root.viewNamed(root.home).name)) root.home = mon.name
    if (!root.opened) {
      var here = Model.hereTarget(root.info)
      if (!here) return
      // The window in use, so Super + W closes what it closes outside too.
      root.selectCard(here.key, root.home)
      root.opened = true
    } else if (root.selectedAddress && !root.windowsByAddress[root.selectedAddress]) {
      root.selectCard(root.selectedCard, root.selectedView)
    }
  }

  Timer { id: settle; interval: 80; onTriggered: if (root.opened) root.refresh() }
  Connections {
    target: Hyprland
    enabled: root.opened
    function onRawEvent(event) {
      if (/^(openwindow|closewindow|movewindow|createworkspace|destroyworkspace|moveworkspace|changeworkspaceid|workspace|focusedmon|activespecial|monitor|changefloatingmode|fullscreen|togglegroup|moveintogroup|moveoutofgroup|windowtitle)/.test(event.name))
        settle.restart()
    }
  }

  property var appCache: ({})
  function appFor(cls) {
    if (root.appCache[cls]) return root.appCache[cls]
    var entry = cls ? DesktopEntries.heuristicLookup(cls) : null
    var site = /^(?:chrome|chromium|brave|msedge)-([^_]+)__/.exec(cls)
    var icon = entry && entry.icon ? (entry.icon.charAt(0) === "/" ? "file://" + entry.icon : Quickshell.iconPath(entry.icon, true)) : ""
    var app = {
      name: entry && entry.name ? entry.name : site ? site[1].replace(/^www\./, "") : cls || strings.t("window"),
      icon: icon || Quickshell.iconPath(String(cls).toLowerCase(), true) || Quickshell.iconPath("application-x-executable", true)
    }
    root.appCache[cls] = app
    return app
  }

  function toplevel(address) {
    var tops = Hyprland.toplevels.values
    for (var i = 0; i < tops.length; i++) if ("0x" + tops[i].address === address) return tops[i]
    return null
  }

  // -------------------------------------------------------------- selection

  function cardKeyOf(win) { return Model.keyOf(win.workspaceId, win.workspace) }

  // view: the monitor it was picked on, for windows shown on several.
  function select(address, view) {
    var w = root.windowsByAddress[address]
    if (!w) return
    root.selectedAddress = address
    root.selectedCard = root.cardKeyOf(w)
    var on = root.views.filter(function(v) { return v.tiles[address] }).map(function(v) { return v.name })
    var wanted = [view, root.selectedView, root.home, on[0]].filter(function(n) { return n && on.indexOf(n) >= 0 })[0]
    if (wanted) root.selectedView = wanted
  }

  function selectCard(key, view) {
    root.selectedCard = key
    root.selectedView = view
    var w = Model.recent(root.viewNamed(view).scene.tiles.filter(function(t) { return t.card === key }).map(function(t) { return t.win }))
    root.selectedAddress = w ? w.address : ""
  }

  // To the next window that way, or to an empty card or "+", on to the next
  // monitor after the last. Skips what the search has dimmed.
  function nav(dir) {
    var to = Model.step(root.views, { view: root.selectedView, card: root.selectedCard, address: root.selectedAddress }, dir, root.hits)
    if (!to) return
    if (to.address) root.select(to.address, to.view)
    else root.selectCard(to.card, to.view)
  }

  // ---------------------------------------------------------------- actions

  function run(commands) {
    var all = root.pending.concat(commands)
    root.pending = []
    pendingSoon.stop()
    all.forEach(function(c) { Hyprland.dispatch(c) })
  }
  // Renumbering keeps Hyprland from drawing for a few frames, so it waits for the
  // cards to land. Whatever else is sent, read or closed first sends it at once.
  property var pending: []
  function runSoon(commands) { root.pending = root.pending.concat(commands); pendingSoon.restart() }
  Timer { id: pendingSoon; interval: Style.duration(320); onTriggered: { root.run([]); settle.restart() } }

  // Close first, so the overlay gives the keyboard back before focus moves.
  function activate(address) {
    var w = root.windowsByAddress[address]
    if (!w) return
    var to = w.workspace === Model.MINIMIZED ? Model.homeTarget(root.info, w) : null
    var commands = (to && to.key !== root.cardKeyOf(w) ? Model.moveCommands(root.info, w, to) : []).concat(Model.focusCommands(w))
    root.dismiss()
    Qt.callLater(root.run, commands)
  }

  function pick(card) {
    if (card.kind === "plus") root.addWorkspace(card)
    else root.visit(card)
  }

  function visit(target) {
    var commands = Model.visitCommands(root.info, target)
    if (!commands.length) return
    root.dismiss()
    Qt.callLater(root.run, commands)
  }

  // "+" and the empty workspaces it leaves, gone again with Super + W.
  function addWorkspace(card) { root.setAdded(card.view, Model.slotOf(card.id)); root.selectCard(card.key, card.view) }
  function setAdded(view, slot) {
    var next = {}
    for (var k in root.added) next[k] = root.added[k]
    next[view] = slot
    root.added = next
  }
  function dropWorkspace(card) {
    if (!card || card.kind !== "workspace" || card.count > 0 || root.added[card.view] !== Model.slotOf(card.id)) return
    root.setAdded(card.view, Model.slotOf(card.id) - 1)
    if (root.selectedCard !== card.key || root.selectedCardInfo && root.selectedCardInfo.kind === "workspace") return
    var left = root.viewNamed(card.view).scene.cards.filter(function(c) { return c.kind === "workspace" })
    if (left.length) root.selectCard(left[left.length - 1].key, card.view)
  }

  function swap(address, other, undoing) {
    var a = root.windowsByAddress[address], b = root.windowsByAddress[other]
    if (!Model.canSwap(a, b)) return
    if (!undoing) root.undoStack = root.undoStack.concat([{ address: address, swapped: other }]).slice(-20)
    root.run(Model.swapCommands(a, b))
    root.info = Model.applySwap(root.info, address, other)
    root.select(address)
    settle.restart()
  }

  // With the nearest window that way in the same workspace.
  function swapToward(address, dir) {
    var win = root.windowsByAddress[address]
    var view = root.viewNamed(root.selectedView), card = view.cards[root.selectedCard]
    var tiles = view.scene.tiles.filter(function(t) { return t.address === address || Model.canSwap(win, t.win) })
    var to = win && card ? Model.onward(view.tiles[address], tiles, dir, card.listed) : null
    if (to) root.swap(address, to.address)
  }

  // To the next workspace in reading order, on to the next monitor after the last.
  function moveAlong(address, step) {
    var win = root.windowsByAddress[address]
    if (!win) return
    if (Model.isSpecial(win.workspace)) { root.move(address, Model.hereTarget(root.info, root.selectedView)); return }
    var cards = []
    root.views.slice().sort(function(a, b) { return a.x - b.x || a.y - b.y }).forEach(function(v) {
      v.scene.cards.forEach(function(c) { if (c.kind === "workspace") cards.push(c) })
    })
    var at = cards.map(function(c) { return c.key }).indexOf(root.cardKeyOf(win))
    if (at >= 0 && cards[at + step]) root.move(address, cards[at + step])
  }

  function move(address, target, undoing) {
    var w = root.windowsByAddress[address]
    target = w && target ? Model.dropTarget(root.info, w, target) : null
    if (!target) return
    var commands = Model.moveCommands(root.info, w, target)
    if (!commands.length) return
    if (!undoing) {
      var back = Model.currentTarget(root.info, w)
      if (back) {
        back.origin = w.origin
        root.undoStack = root.undoStack.concat([{ address: address, target: back }]).slice(-20)
      }
    }
    root.run(commands)
    root.info = Model.applyMove(root.info, address, target)
    root.select(address, target.view)
    settle.restart()
  }

  // To another place among the workspaces of its monitor.
  function reorder(view, key, index) {
    var cards = Model.ownCards(root.viewNamed(view).scene)
    var to = Model.reordering(cards.map(function(c) { return c.id }), cards.map(function(c) { return c.key }).indexOf(key), index)
    if (to) root.renumber(to)
  }
  function reorderBy(step) {
    var at = Model.ownCards(root.viewNamed(root.selectedView).scene).map(function(c) { return c.key }).indexOf(root.selectedCard)
    if (at >= 0) root.reorder(root.selectedView, root.selectedCard, at + step)
  }
  function renumber(to, undoing) {
    var commands = Model.renumberCommands(root.info, to, decodeURIComponent(String(Qt.resolvedUrl("renumber.lua")).replace(/^file:\/\//, "")))
    if (!commands.length) return
    if (!undoing) root.undoStack = root.undoStack.concat([{ renumbered: Model.inverse(to) }]).slice(-20)
    root.runSoon(commands)
    // Before info, where an emptied number may be gone.
    root.faces = Model.refaced(root.faces, to)
    root.info = Model.applyRenumber(root.info, to)
    var id = Number(root.selectedCard.replace(/^ws:/, ""))
    if (to[id]) root.selectedCard = Model.keyOf(to[id], "")
  }

  function undo() {
    var stack = root.undoStack.slice()
    while (stack.length) {
      var last = stack.pop()
      if (!last.renumbered && !root.windowsByAddress[last.address]) continue
      root.undoStack = stack
      if (last.renumbered) root.renumber(last.renumbered, true)
      else if (last.swapped) root.swap(last.address, last.swapped, true)
      else root.move(last.address, last.target, true)
      return
    }
    root.undoStack = []
  }

  // Into a special workspace, or back out of it.
  function stash(address, name) {
    var w = root.windowsByAddress[address]
    if (w) root.move(address, w.workspace === name ? Model.homeTarget(root.info, w, root.selectedView) : root.viewNamed(root.selectedView).cards[name])
  }

  // To the workspace showing on the next monitor that way.
  function moveToMonitor(address, dir) {
    var to = Model.monitorsToward(root.views, root.selectedView, dir)[0]
    if (to) root.move(address, Model.hereTarget(root.info, to))
  }

  function closeWindow(address) {
    root.run(Model.closeCommands(root.windowsByAddress[address]))
    settle.restart()
  }

  // Workspace 1-10 of the monitor the selection is on.
  function slotTarget(slot) {
    var mon = Model.monitorNamed(root.info, root.selectedView) || Model.focusedMonitor(root.info)
    return mon ? Model.workspaceTarget(root.info, mon.block * Model.SLOTS + slot) : null
  }

  function cancelDrag() {
    if (root.dragging) physics.letGo()
    root.dragAddress = ""
    root.dropCard = null
    root.dropTile = ""
    root.grab = null
    root.dragCard = ""
    root.hole = -1
  }

  function carryCard(card, x, y) {
    root.selectCard(card.key, card.view)
    root.grab = root.pivot = { x: x - card.x, y: y - card.y }
    root.landing = ""
    root.hole = Model.ownCards(root.viewNamed(card.view).scene).indexOf(card)
    root.dragCard = card.key
    physics.pickUp()
  }
  function dropCarried() {
    var key = root.dragCard, view = root.selectedView, to = root.hole
    root.cancelDrag()
    root.landing = key
    root.reorder(view, key, to)
    root.landing = root.selectedCard
  }
  Physics {
    id: physics
    carrying: root.dragCard !== ""
    pointerX: root.dragX
    pointerY: root.dragY
    onRested: if (!root.dragging) root.landing = ""
  }

  function dragTo(x, y) {
    root.dragX = x
    root.dragY = y
    var v = root.viewAt(x, y)
    if (root.dragCard) {
      var home = root.viewNamed(root.selectedView)
      root.hole = Model.holeAt(home.scene, root.dragCard, root.hole, x - home.x, v === home ? y - home.y : -Infinity, Style.space(16))
      return
    }
    root.dropCard = Model.cardAt(v.scene, x - v.x, y - v.y)
    var under = root.tileAt(v, x - v.x, y - v.y, root.dragAddress)
    root.dropTile = under && Model.canSwap(root.windowsByAddress[root.dragAddress], root.windowsByAddress[under]) ? under : ""
  }

  function closeBoxOf(tile) { return Model.closeBox(tile, Style.space(24), Style.space(6)) }

  // The window drawn on top at a point: floating above tiled, then most recent.
  function tileAt(view, x, y, except) {
    var hit = null
    view.scene.tiles.forEach(function(t) {
      if (t.address === except || x < t.x || x >= t.x + t.w || y < t.y || y >= t.y + t.h) return
      if (!hit || root.stackOf(t.win) > root.stackOf(hit.win)) hit = t
    })
    return hit ? hit.address : ""
  }

  // --------------------------------------------------------------- keyboard
  //
  // Omarchy's own shortcuts, on the selected window. The surface inhibits
  // Hyprland's, so they arrive here. One differs: Super + Ctrl + Shift + Left or
  // Right goes workspace by workspace, reaching the next monitor after the last.
  // The shortcut that opens the overview is exempt and also closes it.

  function key(event) {
    var k = event.key, mods = event.modifiers
    var held = function(m) { return (mods & m) !== 0 }
    var sup = held(Qt.MetaModifier), shift = held(Qt.ShiftModifier), ctrl = held(Qt.ControlModifier), alt = held(Qt.AltModifier)
    var arrow = k === Qt.Key_Left ? "left" : k === Qt.Key_Right ? "right" : k === Qt.Key_Up ? "up" : k === Qt.Key_Down ? "down" : ""
    var sel = root.selectedAddress, cards = root.viewNamed(root.selectedView).cards
    event.accepted = true
    if (k === Qt.Key_Escape) {
      if (root.dragging) root.cancelDrag()
      else if (root.query) root.query = ""
      else root.dismiss()
    }
    else if (k === Qt.Key_Tab || k === Qt.Key_Backtab) return
    else if (arrow && sup && shift && ctrl && !alt) {
      if (arrow === "left" || arrow === "right") root.moveAlong(sel, arrow === "left" ? -1 : 1)
      else root.moveToMonitor(sel, arrow)
    }
    else if (arrow && sup && shift && !ctrl && !alt) root.swapToward(sel, arrow)
    else if (arrow && sup && shift && alt && !ctrl) {
      if (arrow === "left" || arrow === "right") root.reorderBy(arrow === "left" ? -1 : 1)
    }
    else if (arrow && !shift && !ctrl && !alt) root.nav(arrow)
    else if (!sup && !shift && (k === Qt.Key_Return || k === Qt.Key_Enter)) {
      if (root.hits && !root.hits[sel]) return
      if (sel) root.activate(sel)
      else if (root.selectedCardInfo) root.pick(root.selectedCardInfo)
    }
    else if (sup) {
      // Digits and the console key by position, as Omarchy binds them: Shift
      // turns them into other symbols on every layout.
      var code = event.nativeScanCode, slot = code >= 10 && code <= 19 ? code - 9 : 0
      if (ctrl) return
      if (slot) {
        if (shift) root.move(sel, root.slotTarget(slot))
        else if (!alt) root.visit(root.slotTarget(slot))
      }
      else if (code === 49 && !alt) {
        if (shift) root.stash(sel, Model.CONSOLE)
        else root.visit(cards[Model.CONSOLE])
      }
      else if (shift) return
      else if (k === Qt.Key_S) {
        if (alt) root.stash(sel, Model.SCRATCHPAD)
        else root.visit(cards[Model.SCRATCHPAD])
      }
      else if (alt || event.isAutoRepeat) return
      else if (k === Qt.Key_W || k === Qt.Key_Q) {
        if (sel) root.closeWindow(sel)
        else root.dropWorkspace(root.selectedCardInfo)
      }
      else if (k === Qt.Key_M) root.stash(sel, Model.MINIMIZED)
      else if (k === Qt.Key_Z) root.undo()
    }
    else if (Util.editsFilter(event, root.query)) root.query = Util.editedFilter(event, root.query)
    else event.accepted = false
  }

  // ---------------------------------------------------------------- surface

  Variants {
    model: Quickshell.screens

    OverlayWindow {
      id: panel
      required property var modelData
      readonly property var view: root.viewNamed(modelData.name)
      readonly property bool main: root.home === modelData.name
      // The workspace being carried, shrunk to show the others, by the point it
      // was picked up at: { key, x, y, shrink, from }, from its card.
      readonly property var carried: {
        var c = root.dragCard && root.selectedView === view.name ? view.cards[root.dragCard] : null
        if (!c || !root.grab) return null
        var shrink = 1 - (1 - Math.min(1, Style.space(280) / c.w)) * physics.lift
        return { key: c.key, x: root.dragX - view.x - root.grab.x * shrink, y: root.dragY - view.y - root.grab.y * shrink, shrink: shrink, from: c }
      }

      // How far that moves the others: the room they make, and a push from it.
      readonly property var moved: {
        var out = {}
        if (!root.dragCard) return out
        var room = root.selectedView === view.name ? Model.roomFor(view.scene, root.dragCard, root.hole) : {}
        view.scene.cards.forEach(function(c) {
          if (c.kind === "tray") return
          var r = room[c.key] || { x: 0, y: 0 }
          var p = Model.push({ x: c.x + r.x, y: c.y + r.y, w: c.w, h: c.h }, root.dragX - view.x, root.dragY - view.y, Style.space(20))
          out[c.key] = { x: r.x + p.x, y: r.y + p.y }
        })
        return out
      }
      function movedX(key) { return panel.moved[key] ? panel.moved[key].x : 0 }
      function movedY(key) { return panel.moved[key] ? panel.moved[key].y : 0 }

      screen: modelData
      shown: root.opened && view.name !== ""
      // Just above ignore_alpha in hyprland.lua, so the blur is there from the
      // first frame and fades in with the surface instead of popping up later.
      color: root.seeThrough ? Util.alpha(Commons.Color.background, 0.06) : "transparent"
      shownKeyboardFocus: main ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
      WlrLayershell.namespace: "tbergh-belvedere"
      onShownChanged: {
        // It knows its screen, so it need not wait to be the focused one.
        focusConfirmed = shown
        if (shown) { gate.reset(); Qt.callLater(function() { search.forceActiveFocus() }) }
      }
      ShortcutInhibitor { window: panel; enabled: panel.shown && panel.main }

      // Outside the stage, which starts short of the edges.
      HotCorner.Spot {
        owner: hotCorner
        live: panel.shown && hotCorner.corner !== ""
        x: hotCorner.atLeft ? 0 : parent.width - width
        y: hotCorner.atTop ? 0 : parent.height - height
        z: 1
      }

      Item {
        id: stage
        anchors.fill: parent

        // Eases in over what was on screen. Closing is Hyprland's fade alone.
        property real entered: 0
        NumberAnimation { id: enter; target: stage; property: "entered"; from: 0; to: 1; duration: Style.duration(260); easing.type: Easing.OutCubic }
        Connections {
          target: panel
          function onContentRevealedChanged() {
            if (panel.contentRevealed) enter.restart()
            else { enter.stop(); stage.entered = 0 }
          }
        }
        opacity: entered
        scale: 0.96 + 0.04 * entered

        Item {
          id: keys
          Keys.onPressed: function(event) { root.key(event) }
        }

        Rectangle {
          // Past the edges, which the stage starts short of.
          anchors { fill: parent; margins: -Math.ceil(parent.width * 0.05) }
          color: Util.alpha(Commons.Color.background, root.seeThrough ? 0.35 : 1)
        }

        PointerMoveGate { id: gate; referenceItem: stage }

        // Everything the pointer does, in one place: what is under it comes from
        // the scene, so cards and windows need no mouse areas of their own.
        MouseArea {
          id: pointer
          anchors.fill: parent
          z: 10
          hoverEnabled: true
          acceptedButtons: Qt.LeftButton | Qt.MiddleButton
          cursorShape: root.dragging ? Qt.ClosedHandCursor : hoverCard || hoverAddress ? Qt.PointingHandCursor : Qt.ArrowCursor

          property string hoverAddress: ""
          property string hoverCard: ""
          property bool hoverClose: false
          property string pressAddress: ""
          property bool pressClose: false
          property string pressCard: ""
          property real pressX: 0
          property real pressY: 0

          function tileAt(x, y) { return root.tileAt(panel.view, x, y, "") }
          function onClose(address, x, y) {
            var t = panel.view.tiles[address], b = t ? root.closeBoxOf(t) : null
            return !!b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h
          }
          function track(x, y) {
            var card = Model.cardAt(panel.view.scene, x, y)
            hoverAddress = tileAt(x, y)
            hoverClose = onClose(hoverAddress, x, y)
            hoverCard = card && card.key !== Model.MINIMIZED ? card.key : ""
          }
          // Closing a window moves others under a pointer that stays still.
          Connections {
            target: panel
            function onViewChanged() { if (pointer.hoverAddress && !root.dragging) pointer.track(pointer.mouseX, pointer.mouseY) }
          }

          // While a button is down the pointer stays with this surface, so a drag
          // onto another monitor arrives here with coordinates past the edge.
          onPositionChanged: function(mouse) {
            var x = mouse.x, y = mouse.y
            if (root.dragging) { root.dragTo(panel.view.x + x, panel.view.y + y); return }
            if (pressed && pressAddress && !pressClose && Math.abs(x - pressX) + Math.abs(y - pressY) > Style.space(8)) {
              var t = panel.view.tiles[pressAddress]
              if (!t) return
              root.select(pressAddress, panel.view.name)
              root.grab = { x: pressX - t.x, y: pressY - t.y, w: t.w, h: t.h, win: t.win }
              root.dragAddress = pressAddress
              root.dragTo(panel.view.x + x, panel.view.y + y)
              return
            }
            if (pressed && pressCard && Math.abs(x - pressX) + Math.abs(y - pressY) > Style.space(8)) {
              var c = panel.view.cards[pressCard]
              pressCard = ""
              if (!c) return
              root.carryCard(c, pressX, pressY)
              root.dragTo(panel.view.x + x, panel.view.y + y)
              return
            }
            track(x, y)
            if (gate.moved(pointer, mouse) && hoverAddress) root.select(hoverAddress, panel.view.name)
          }
          onExited: { hoverAddress = ""; hoverCard = ""; hoverClose = false }
          onPressed: function(mouse) {
            pressAddress = mouse.button === Qt.LeftButton ? tileAt(mouse.x, mouse.y) : ""
            pressClose = onClose(pressAddress, mouse.x, mouse.y)
            var card = pressAddress || mouse.button !== Qt.LeftButton ? null : Model.cardAt(panel.view.scene, mouse.x, mouse.y)
            pressCard = card && card.own ? card.key : ""
            pressX = mouse.x
            pressY = mouse.y
          }
          onCanceled: root.cancelDrag()
          onReleased: function(mouse) {
            if (root.dragCard) {
              root.dropCarried()
              return
            }
            if (root.dragAddress) {
              // Move first, so the window glides from the pointer to its place.
              if (root.dropTile) root.swap(root.dragAddress, root.dropTile)
              else if (root.dropCard) root.move(root.dragAddress, root.dropCard)
              root.cancelDrag()
              return
            }
            var address = tileAt(mouse.x, mouse.y)
            if (mouse.button === Qt.MiddleButton) {
              if (address) root.closeWindow(address)
              else root.dropWorkspace(Model.cardAt(panel.view.scene, mouse.x, mouse.y))
              return
            }
            if (pressClose) {
              if (address === pressAddress && onClose(address, mouse.x, mouse.y)) root.closeWindow(address)
              return
            }
            // A drag cancelled with Escape ends here without its window.
            if (address !== pressAddress || Math.abs(mouse.x - pressX) + Math.abs(mouse.y - pressY) > Style.space(8)) return
            if (address) { root.activate(address); return }
            var card = Model.cardAt(panel.view.scene, mouse.x, mouse.y)
            if (card) root.pick(card)
            else if (mouse.y > searchBox.y + searchBox.height) root.dismiss()
          }
        }

        Rectangle {
          id: searchBox
          anchors.horizontalCenter: parent.horizontalCenter
          y: root.searchTop
          width: Style.space(380)
          height: root.searchHeight
          radius: Math.max(Style.cornerRadius, Style.space(8))
          color: Util.alpha(Commons.Color.background, 0.6)
          border.width: 1
          border.color: root.query ? Commons.Color.accent : Util.alpha(Commons.Color.menu.text, 0.18)

          Text {
            id: lens
            anchors { left: parent.left; leftMargin: Style.space(12); verticalCenter: parent.verticalCenter }
            textFormat: Text.PlainText
            text: "󰍉"
            color: Util.alpha(Commons.Color.menu.text, 0.6)
            font.family: Style.font.menuFamily
            font.pixelSize: Style.font.heading
          }
          FilterInput {
            id: search
            anchors { left: lens.right; leftMargin: Style.space(8); right: matches.left; rightMargin: Style.space(8); verticalCenter: parent.verticalCenter }
            keyHandler: keys
            text: root.query
            onTextEdited: root.query = text
            color: Commons.Color.menu.text
            font.family: Style.font.menuFamily
            font.pixelSize: Style.font.title

            // Typing breaks the binding on text, so follow the query here.
            Connections {
              target: root
              function onQueryChanged() { if (search.text !== root.query) search.text = root.query }
            }

            Text {
              visible: search.text === ""
              textFormat: Text.PlainText
              text: strings.t("search")
              color: Util.alpha(Commons.Color.menu.text, 0.45)
              font: search.font
            }
          }
          Text {
            id: matches
            anchors { right: parent.right; rightMargin: Style.space(12); verticalCenter: parent.verticalCenter }
            textFormat: Text.PlainText
            text: root.hits ? Commons.I18n.formatNumber(Object.keys(root.hits).length) : ""
            color: Commons.Color.accent
            font.family: Style.font.menuFamily
            font.pixelSize: Style.font.body
          }
        }

        // Keyed by strings, so a refresh keeps the items and their pictures.
        Repeater {
          model: ScriptModel { values: panel.view.scene.cards.map(function(c) { return root.faces[c.key] || c.key }) }

          WorkspaceCard {
            id: card
            required property string modelData
            readonly property string key: Model.keyOfFace(root.faces, modelData)
            property bool ready: false
            Component.onCompleted: Qt.callLater(function() { card.ready = true })
            lifted: panel.carried !== null && panel.carried.key === key
            info: panel.view.cards[key] || { kind: "", label: "", x: 0, y: 0, w: 0, h: 0, count: 0 }
            title: tray ? root.trayName(key) : ""
            glyph: key === Model.MINIMIZED ? "󰖰" : key === Model.CONSOLE ? "󰆍" : "󰏌"
            hint: tray ? strings.t(root.dragAddress ? "drop" : "none") : strings.t("empty")
            selected: root.selectedCard === key && root.selectedView === panel.view.name && root.selectedAddress === ""
            hovered: !root.dragging && pointer.hoverCard === key && pointer.hoverAddress === ""
            carrying: root.dragAddress !== ""
            dropping: !!root.dropCard && root.dropCard.key === key && root.dropCard.view === panel.view.name

            readonly property bool swinging: lifted || root.landing === key
            Body {
              id: cardBody
              world: physics
              free: card.ready && panel.contentRevealed
              held: card.lifted
              toX: card.lifted ? panel.carried.x : card.info.x + panel.movedX(card.key)
              toY: card.lifted ? panel.carried.y : card.info.y + panel.movedY(card.key)
              toW: card.info.w
              toH: card.info.h
              toScale: card.lifted ? panel.carried.shrink : 1
            }
            x: cardBody.x
            y: cardBody.y
            width: cardBody.w
            height: cardBody.h
            z: swinging ? 5 : 0
            scale: cardBody.scale
            transformOrigin: Item.TopLeft
            transform: Rotation { origin.x: root.pivot.x; origin.y: root.pivot.y; angle: card.swinging ? physics.tilt : 0 }
          }
        }

        // The hole the others leave for a carried workspace.
        Rectangle {
          readonly property var slot: panel.carried ? Model.ownCards(panel.view.scene)[root.hole] || null : null
          visible: slot !== null
          x: slot ? slot.x : 0
          y: slot ? slot.y : 0
          width: slot ? slot.w : 0
          height: slot ? slot.h : 0
          radius: Math.max(Style.cornerRadius, Style.space(8))
          color: Util.alpha(Commons.Color.accent, 0.07)
          border.width: 1
          border.color: Util.alpha(Commons.Color.accent, 0.45)
        }

        Repeater {
          // The carried window is on every monitor, to cross from one to the next.
          model: ScriptModel {
            values: panel.view.scene.tiles.map(function(t) { return t.address })
              .concat(root.dragAddress && !panel.view.tiles[root.dragAddress] ? [root.dragAddress] : [])
          }

          WindowTile {
            id: tile
            required property string modelData
            readonly property var place: panel.view.tiles[modelData] || (lifted && root.grab) || { x: 0, y: 0, w: 1, h: 1, win: null }
            readonly property var app: root.appFor(win ? win.cls : "")
            readonly property var handle: root.opened ? root.toplevel(modelData) : null
            // Carried by the point it was picked up at, shrunk to show the cards.
            readonly property real shrink: lifted ? Math.min(1, Style.space(200) / root.grab.w) : 1
            readonly property string on: place.card || ""   // its card
            readonly property var ride: panel.carried && panel.carried.key === on ? panel.carried : null
            property bool ready: false
            Component.onCompleted: Qt.callLater(function() { tile.ready = true })

            win: place.win
            toplevel: handle ? handle.wayland : null
            urgent: handle ? handle.urgent : false
            icon: app.icon
            appName: app.name
            fallback: root.opened && root.service ? root.service.thumbUrl(modelData) : ""
            note: win && win.workspace === Model.MINIMIZED && win.origin ? strings.t("from").arg(String(Model.slotOf(win.origin))) : ""
            selected: root.dropTile === modelData || (root.selectedAddress === modelData && (lifted || root.selectedView === panel.view.name))
            dimmed: root.hits !== null && !root.hits[modelData]
            lifted: root.dragAddress === modelData && !!root.grab
            closeBox: pointer.hoverAddress === modelData && !root.dragging ? root.closeBoxOf({ x: 0, y: 0, w: place.w, h: place.h }) : null
            closeHovered: pointer.hoverClose

            readonly property bool swinging: ride !== null || on !== "" && root.landing === on
            readonly property var under: panel.view.cards[on] || place   // the card it is on
            Body {
              id: tileBody
              world: physics
              free: tile.ready && panel.contentRevealed
              held: tile.lifted || tile.ride !== null
              toX: tile.ride ? tile.ride.x + (tile.place.x - tile.ride.from.x) * tile.ride.shrink
                : tile.lifted ? root.dragX - panel.view.x - root.grab.x * tile.shrink : tile.place.x + panel.movedX(tile.on)
              toY: tile.ride ? tile.ride.y + (tile.place.y - tile.ride.from.y) * tile.ride.shrink
                : tile.lifted ? root.dragY - panel.view.y - root.grab.y * tile.shrink : tile.place.y + panel.movedY(tile.on)
              toW: tile.lifted ? root.grab.w * tile.shrink : tile.place.w
              toH: tile.lifted ? root.grab.h * tile.shrink : tile.place.h
              toScale: tile.ride ? tile.ride.shrink : 1
            }
            x: tileBody.x
            y: tileBody.y
            width: tileBody.w
            height: tileBody.h
            z: lifted ? 9 : (swinging ? 6 : 1) + root.stackOf(win)
            scale: tileBody.scale
            transformOrigin: Item.TopLeft
            // About the same point as its card.
            transform: Rotation {
              origin.x: root.pivot.x + tile.under.x - tile.place.x
              origin.y: root.pivot.y + tile.under.y - tile.place.y
              angle: tile.swinging ? physics.tilt : 0
            }
          }
        }

        Text {
          id: hints
          anchors.horizontalCenter: parent.horizontalCenter
          y: parent.height - height - Style.space(16)
          width: Math.min(implicitWidth, parent.width - 2 * root.margin)
          elide: Text.ElideRight
          textFormat: Text.PlainText
          text: strings.t("hints")
          color: Util.alpha(Commons.Color.menu.text, 0.7)
          font.family: Style.font.menuFamily
          font.pixelSize: Style.font.bodySmall
        }
      }
    }
  }

  // Drawing order within a card, below 1: floating over tiled, recent over old.
  function stackOf(win) {
    if (!win) return 0
    return (win.floating ? 1 : 0) + 1 / (2 + win.focus)
  }
}
