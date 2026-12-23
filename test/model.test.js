// node test/model.test.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert")
function load(file) {
  const ctx = {}
  vm.createContext(ctx)
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/^\.pragma library/, ""), ctx)
  return ctx
}
const M = load("model.js"), S = load("match.js")
const same = (a, b, m = "differs") => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), `${m}: ${JSON.stringify(a)}`)

const blocks = M.parseBlocks("0\teDP-1\tBOE 0x0872\n1\tHDMI-A-1\tLG Electronics LG FULL HD\njunk\nx\ty\tz\n")
same(blocks, { "eDP-1": 0, "HDMI-A-1": 1 })
assert.equal(M.slotOf(11), 1); assert.equal(M.slotOf(20), 10); assert.equal(M.blockOf(20), 1)

const client = (n, ws, o = {}) => Object.assign({
  address: "0xa" + n, mapped: true, at: [0, 30], size: [760, 800], class: "foot", title: "w" + n, monitor: ws > 10 ? 1 : 0,
  workspace: typeof ws === "number" ? { id: ws, name: String(ws) } : { type: "special", name: ws }, grouped: [], tags: [], focusHistoryID: n
}, o)
const raw = clients => ({
  monitors: [
    { id: 1, name: "HDMI-A-1", model: "LG FULL HD", width: 1920, height: 1080, scale: 1, transform: 0, x: 1536, y: 0, reserved: [0, 30, 0, 0], activeWorkspace: { id: 11 }, focused: false },
    { id: 0, name: "eDP-1", model: "0x0872", width: 1920, height: 1080, scale: 1.25, transform: 0, x: 0, y: 0, reserved: [0, 30, 0, 0], activeWorkspace: { id: 1 }, focused: true }
  ],
  workspaces: [{ id: 2, name: "2", monitor: "eDP-1" }, { id: 1, name: "1", monitor: "eDP-1" }, { id: 11, name: "11", monitor: "HDMI-A-1" }, { type: "special", name: "special:minimized", monitor: "eDP-1" }],
  clients
})
const opts = { x: 40, y: 80, width: 1456, height: 700, gap: 16, pad: 8, header: 30, tray: 110, trayHeader: 26, plus: 90 }
const data = M.read(raw([
  client(0, 1), client(1, 1, { at: [768, 30] }), client(2, 2), client(3, 11, { at: [1536, 30] }),
  client(4, "special:minimized", { tags: ["x*", "omarchy-minimized-from-2"] }),
  client(5, "special:scratchpad"), client(6, "special:qconsole"), client(7, "special:mine"),
  { address: "0xb", mapped: false, workspace: { id: 1, name: "1" } },
  client(8, 1, { address: "0xzz\" }) os.execute(\"x" })
]), blocks)

// Reading
same(data.monitors.map(m => m.name), ["eDP-1", "HDMI-A-1"])
assert.equal(data.monitors[0].w, 1536); assert.equal(data.monitors[0].label, ""); assert.equal(data.monitors[1].label, "LG FULL HD")
assert.equal(data.windows.length, 8, "unmapped windows and bad addresses are dropped")
assert.equal(M.windowAt(data, "0xa4").origin, 2)

assert.equal(M.trayCount(data), 4)

// Scene
const E = "eDP-1", H = "HDMI-A-1"
const sc = M.scene(data, opts, E), lg = M.scene(data, opts, H)
const tray = ["trayminimized", "trayscratchpad", "trayqconsole", "traymine"]
same(sc.cards.map(c => c.kind + c.label), ["workspace1", "workspace2", "plus3"].concat(tray))
same(lg.cards.map(c => c.kind + c.label), ["workspace1", "plus2"].concat(tray))
const on = s => s.tiles.map(t => t.address).sort()
same(on(sc), ["0xa0", "0xa1", "0xa2", "0xa4", "0xa5", "0xa6", "0xa7"])
same(on(lg), ["0xa3", "0xa5", "0xa6", "0xa7"], "minimized windows are on their own monitor only")
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
const checkScene = s => {
  s.tiles.forEach(t => assert(inside(t, M.cardByKey(s, t.card)), t.address + " inside its card"))
  s.cards.forEach((a, i) => {
    assert(inside(a, { x: 40, y: 80, w: 1456, h: 700 }), a.key + " on screen")
    s.cards.slice(i + 1).forEach(b => assert(M.covered(a, b) < 0.001, a.key + " apart from " + b.key))
  })
}
checkScene(sc); checkScene(lg)
const c1 = M.cardByKey(sc, "ws:1")
assert(c1.here); assert(!M.cardByKey(lg, "ws:11").here); assert(M.cardByKey(lg, "ws:11").active)
assert.equal(M.cardAt(sc, c1.x + 5, c1.y + 5).key, "ws:1"); assert.equal(M.cardAt(sc, 0, 0), null)

// Crowded, empty, fullscreen over others, scrolled off screen
const many = []; for (let i = 0; i < 40; i++) many.push(client(i, i % 20 + 1, { at: [i * 700, 30] }))
const crowd = raw(many); for (let i = 1; i <= 20; i++) crowd.workspaces.push({ id: i, name: String(i), monitor: i > 10 ? "HDMI-A-1" : "eDP-1" })
crowd.workspaces.splice(0, 3)
const crowded = M.read(crowd, blocks); [E, H].forEach(n => checkScene(M.scene(crowded, opts, n)))
assert(!M.scene(crowded, opts, E).cards.some(c => c.kind === "plus"), "no eleventh workspace")
assert.equal(M.scene(M.read(raw([]), blocks), opts, E).tiles.length, 0)
assert.equal(M.scene(M.read({}, {}), opts, E).cards.length, 0)
const full = M.scene(M.read(raw([client(0, 1), client(1, 1, { at: [0, 0], size: [1536, 864], fullscreen: 2 })]), blocks), opts, E)
checkScene(full); assert.equal(M.covered(full.tiles[0], full.tiles[1]), 0)

const five = raw([client(0, 1)]); for (const i of [3, 4, 5]) five.workspaces.push({ id: i, name: String(i), monitor: "eDP-1" })
const row = M.scene(M.read(five, blocks), opts, E); checkScene(row)
assert.equal(M.cardByKey(row, "ws:6").y, M.cardByKey(row, "ws:5").y, "the plus stays on the row")

// Empty workspaces: those below the highest, and those "+" added
const at2 = raw([client(0, 2)]); at2.workspaces = [{ id: 2, name: "2", monitor: "eDP-1" }, { id: 11, name: "11", monitor: "HDMI-A-1" }]
at2.monitors[1].activeWorkspace.id = 2
const gap = M.read(at2, blocks), kinds = (n, added) => M.scene(gap, opts, n, added).cards.filter(c => c.kind !== "tray").map(c => c.kind + c.label)
same(kinds(E), ["workspace1", "workspace2", "plus3"]); same(kinds(H), ["workspace1", "plus2"])
same(kinds(E, 4), ["workspace1", "workspace2", "workspace3", "workspace4", "plus5"]); assert.equal(kinds(E, 10).length, 10)
checkScene(M.scene(gap, opts, E, 4))
const into = M.cardByKey(M.scene(gap, opts, E), "ws:1")
assert.equal(M.moveCommands(gap, gap.windows[0], into).length, 2, "an empty workspace is put on its monitor")
same(M.visitCommands(gap, into), ['o.workspaces.focus(1, "eDP-1")'])

// A monitor without windows shows only its first workspace, whichever it is on
const bare = raw([client(0, 2)]); bare.workspaces = [{ id: 2, name: "2", monitor: "eDP-1" }, { id: 12, name: "12", monitor: "HDMI-A-1" }]
bare.monitors[0].activeWorkspace.id = 12; bare.monitors[1].activeWorkspace.id = 2
const idle = M.read(bare, blocks), names = (d, n, added) => M.scene(d, opts, n, added).cards.filter(c => c.kind !== "tray").map(c => c.kind + c.label + (c.active ? "*" : ""))
same(names(idle, H), ["workspace1*", "plus2"]); same(names(idle, H, 2), ["workspace1*", "workspace2", "plus3"])
same(names(idle, E), ["workspace1", "workspace2*", "plus3"])
const first = M.cardByKey(M.scene(idle, opts, H), "ws:11"); assert.equal(M.hereTarget(idle, H).id, 11)
same(M.moveCommands(idle, idle.windows[0], first).slice(1), ['hl.dsp.workspace.move({ workspace = "11", monitor = "HDMI-A-1" })',
  'function() hl.get_monitor("HDMI-A-1"):set_workspace("11") end'])
const landed = M.applyMove(idle, "0xa0", first)
same(names(landed, H), ["workspace1*", "plus2"]); same(names(landed, E), ["workspace1*", "plus2"])
same(names(M.applyMove(idle, "0xa0", M.workspaceTarget(idle, 12)), H), ["workspace1", "workspace2*", "plus3"])
const strings = ["en", "it"].map(l => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "i18n", l + ".json"), "utf8")))
same(Object.keys(strings[0]), Object.keys(strings[1]), "both languages have every string")

// Workspaces with a name instead of a number are cards too, not tray sections
const web = raw([client(0, 1), Object.assign(client(1, 1), { workspace: { type: "named", name: "web" } }), client(2, 1, { workspace: { type: "named", name: "web" }, at: [768, 30] })])
web.workspaces.push({ type: "named", name: "web", monitor: "eDP-1" })
web.monitors[1].activeWorkspace = { type: "named", name: "web" }
const wd = M.read(web, blocks), ws1 = M.windowAt(wd, "0xa1")
const here = M.hereTarget(wd); assert.equal(here.key, "name:web"); assert.equal(here.monitor, "eDP-1")
const webScene = M.scene(wd, opts, E), webCard = M.cardByKey(webScene, "name:web"); checkScene(webScene)
assert.equal(webCard.kind, "workspace"); assert.equal(webCard.label, "web"); assert.equal(webCard.count, 2); assert(webCard.here)
assert.equal(M.trayCount(wd), 0); assert(M.canSwap(ws1, M.windowAt(wd, "0xa2")))
same(M.visitCommands(wd, webCard), ['hl.dsp.focus({ workspace = "name:web" })'])
same(M.moveCommands(wd, M.windowAt(wd, "0xa0"), webCard), ['hl.dsp.window.move({ workspace = "name:web", follow = false, window = "address:0xa0" })'])
assert.equal(M.windowAt(M.applyMove(wd, "0xa0", webCard), "0xa0").workspace, "web")
assert.equal(M.currentTarget(wd, ws1).key, "name:web")
same(M.moveCommands(wd, ws1, M.dropTarget(wd, ws1, M.cardByKey(webScene, M.MINIMIZED))), ['hl.dsp.window.move({ workspace = "special:minimized", follow = false, window = "address:0xa1" })'])

// Minimizing onto a bare monitor returns to the workspace it shows, not the one it was left on
assert.equal(M.cardByKey(M.scene(idle, opts, H), M.MINIMIZED).origin, 11)

// A workspace left on a monitor that is gone
const lost = raw([client(0, 15)]); lost.workspaces.push({ id: 15, name: "15", monitor: "DP-9" })
const ld = M.read(lost, blocks)
assert.equal(M.dropTarget(ld, ld.windows[0], M.cardByKey(M.scene(ld, opts, E), M.MINIMIZED)).key, M.MINIMIZED)

// Trading places
const win = a => M.windowAt(data, a)
assert(M.canSwap(win("0xa0"), win("0xa1"))); assert(!M.canSwap(win("0xa0"), win("0xa2"))); assert(!M.canSwap(win("0xa0"), win("0xa0")))
assert(!M.canSwap(win("0xa5"), win("0xa5"))); assert(!M.canSwap(win("0xa0"), null))
same(M.swapCommands(win("0xa0"), win("0xa1")), ['hl.dsp.window.swap({ target = "address:0xa1", window = "address:0xa0" })'])
const traded = M.applySwap(data, "0xa0", "0xa1")
assert.equal(M.windowAt(traded, "0xa0").x, 768); assert.equal(M.windowAt(traded, "0xa1").x, 0)

// Another order of workspaces
same(M.reordering([1, 2, 3], 2, 1), { 2: 3, 3: 2 }); same(M.reordering([1, 2, 3], 0, 2), { 1: 3, 2: 1, 3: 2 })
assert.equal(M.reordering([1, 2], 1, 1), null); assert.equal(M.reordering([1, 2], 1, 2), null); assert.equal(M.reordering([1, 2], -1, 0), null)
same(M.inverse({ 1: 3, 2: 1, 3: 2 }), { 1: 2, 2: 3, 3: 1 })
same(M.renumberCommands(data, { 1: 2, 2: 1 }, "/a \"b/renumber.lua"), ['function() dofile("/a \\"b/renumber.lua")({ [1] = 2, [2] = 1 }) end'])
same(M.renumberCommands(data, { 5: 6, 6: 5 }, "x"), [], "nothing to do without windows")
const ordered = M.applyRenumber(data, { 1: 2, 2: 1 }), wsAt = a => M.windowAt(ordered, a).workspace
same(["0xa0", "0xa1", "0xa2", "0xa3", "0xa4"].map(wsAt), ["2", "2", "1", "11", M.MINIMIZED])
assert.equal(M.windowAt(ordered, "0xa4").origin, 1); assert.equal(M.monitorNamed(ordered, E).active, 2); checkScene(M.scene(ordered, opts, E))
same(M.applyRenumber(ordered, M.inverse({ 1: 2, 2: 1 })), data, "and back")
// Emptied by the move, the last number is no longer there
same(names(M.applyRenumber(gap, { 1: 2, 2: 1 }), E), ["workspace1*", "plus2"])
same(M.ownCards(M.scene(data, opts, H)).map(c => c.key), ["ws:11"]); same(M.ownCards(webScene).map(c => c.key), ["ws:1", "ws:2"], "not those with a name")
const own = M.ownCards(row), hole = (key, now, i, side) => M.holeAt(row, key, now, own[i].x + own[i].w * side, own[i].y + 9, 16)
same(own.map(c => c.id), [1, 2, 3, 4, 5])
assert.equal(hole("ws:3", 2, 1, 0.8), 2, "a neighbour stays until halfway"); assert.equal(hole("ws:3", 2, 1, 0.2), 1)
assert.equal(hole("ws:3", 2, 3, 0.2), 2); assert.equal(hole("ws:3", 2, 3, 0.8), 3); assert.equal(hole("ws:3", 2, 4, 0.2), 3); assert.equal(hole("ws:3", 2, 0, 0.8), 1)
for (let now = 0; now < 5; now++) for (let i = 0; i < 5; i++) for (const side of [0.01, 0.4, 0.6, 0.99]) {
  const next = hole("ws:3", now, i, side)
  assert(next >= 0 && next < 5); assert.equal(hole("ws:3", next, i, side), next, "a still pointer moves nothing twice")
}
assert.equal(M.holeAt(row, "ws:3", 0, own[0].x, 790, 16), 2, "over the tray, where it was"); assert.equal(M.holeAt(row, "ws:9", 0, own[0].x, own[0].y, 16), -1)
// The others end up where they will be after the drop, the hole left free
for (let to = 0; to < 5; to++) {
  const room = M.roomFor(row, "ws:3", to), map = M.reordering([1, 2, 3, 4, 5], 2, to) || {}
  own.filter(c => c.id !== 3).forEach(c => {
    const d = room[c.key] || { x: 0, y: 0 }, after = own[(map[c.id] || c.id) - 1]
    same([c.x + d.x, c.y + d.y], [after.x, after.y])
  })
}
same(M.roomFor(row, "ws:3", 2), {})
// What is drawn follows the workspace, through one change after another and back
const swap23 = { 2: 3, 3: 2 }, once = M.refaced({}, swap23), twice = M.refaced(once, { 1: 3, 2: 1, 3: 2 })
same([once["ws:2"], once["ws:3"]], ["ws:3", "ws:2"]); same(["ws:1", "ws:2", "ws:3"].map(f => M.keyOfFace(twice, f)), ["ws:3", "ws:2", "ws:1"])
assert.equal(M.keyOfFace(once, "ws:7"), "ws:7"); assert.equal(M.keyOfFace(M.refaced(once, swap23), "ws:2"), "ws:2")

// Springs: there in a moment, past it by a hair, and the same at any frame rate
const fly = (fps, from, speed, seconds) => {
  let at = from, v = speed, past = 0, rest = 0
  for (let i = 1; i <= seconds * fps; i++) {
    const s = M.springTo(M.spring(32, 0.78, 1 / fps), at, 0, v, 0.1); at = s.at; v = s.speed
    past = Math.max(past, -at); if (s.moving) rest = i / fps
  }
  return { at, past, rest }
}
for (const fps of [30, 60, 144]) {
  const f = fly(fps, 500, 0, 1)
  assert.equal(f.at, 0); assert(f.past > 1 && f.past < 15, "swings past by " + f.past); assert(f.rest < 0.5, "at rest after " + f.rest)
  assert(Math.abs(fly(fps, 500, 900, 1 / 6).at - fly(300, 500, 900, 1 / 6).at) < 0.01)
}
assert(Math.abs(fly(60, 500, 0, 0.12).at) < 75, "most of the way in 120 ms"); same(M.springTo(M.spring(32, 0.78, 0), 5, 0, 7, 0.1), { at: 5, speed: 7, moving: true })
// On equal springs a window stays in its place on a card that moves and grows
const k60 = M.spring(32, 0.78, 1 / 60); let cx = { at: 300, speed: 800 }, cs = { at: 0.4, speed: 0 }, tx = { at: 300 + 50 * 0.4, speed: 800 }
for (let i = 0; i < 10; i++) {
  cx = M.springTo(k60, cx.at, 90, cx.speed, 0); cs = M.springTo(k60, cs.at, 1, cs.speed, 0); tx = M.springTo(k60, tx.at, 140, tx.speed, 0)
  assert(Math.abs(tx.at - cx.at - 50 * cs.at) < 1e-9)
}
// The push: away, strongest a card's width off, nothing right above or far away
const pushed = d => M.push({ x: 0, y: 0, w: 400, h: 200 }, 200 - d, 100, 20)
same(pushed(0), { x: 0, y: 0 }); assert(Math.abs(pushed(400).x - 20) < 0.001); assert(pushed(200).x < 20 && pushed(800).x < 10 && pushed(2000).x < 0.1); assert(pushed(-400).x < 0)

// Commands
const move = (a, t) => M.moveCommands(data, M.windowAt(data, a), t)
same(move("0xa0", M.workspaceTarget(data, 2)), ['hl.dsp.window.move({ workspace = "2", follow = false, window = "address:0xa0" })'])
same(move("0xa0", M.workspaceTarget(data, 12)), [
  'hl.dsp.window.move({ workspace = "12", follow = false, window = "address:0xa0" })',
  'hl.dsp.workspace.move({ workspace = "12", monitor = "HDMI-A-1" })'])
same(move("0xa2", M.specialTarget(M.MINIMIZED)), [
  'hl.dsp.window.tag({ tag = "+omarchy-minimized-from-2", window = "address:0xa2" })',
  'hl.dsp.window.move({ workspace = "special:minimized", follow = false, window = "address:0xa2" })'])
assert(move("0xa5", M.specialTarget(M.MINIMIZED))[0].includes("from-1"), "from the scratchpad it returns here")
same(move("0xa4", M.homeTarget(data, M.windowAt(data, "0xa4"))), [
  'hl.dsp.window.tag({ tag = "-omarchy-minimized-from-2", window = "address:0xa4" })',
  'hl.dsp.window.move({ workspace = "2", follow = false, window = "address:0xa4" })'])
assert.equal(M.homeTarget(data, M.windowAt(data, "0xa5")).id, 1)
same(M.moveCommands(data, { address: '0x1" })', tags: [] }, M.workspaceTarget(data, 2)), [])
same(M.moveCommands(data, M.windowAt(data, "0xa0"), { id: -1, name: 'special:a" }) x(', monitor: "" }), [])
same(M.visitCommands(data, M.workspaceTarget(data, 11)), ['o.workspaces.focus(1, "HDMI-A-1")'])
same(M.visitCommands(data, M.specialTarget(M.SCRATCHPAD)), ['hl.dsp.workspace.toggle_special("scratchpad")'])
same(M.visitCommands(data, M.specialTarget(M.MINIMIZED)), [])
same(M.visitCommands(data, M.cardByKey(lg, M.SCRATCHPAD)), ['hl.dsp.focus({ monitor = "HDMI-A-1" })', 'hl.dsp.workspace.toggle_special("scratchpad")'])

// Dropping on a card
const drop = (a, s, k) => M.dropTarget(data, M.windowAt(data, a), M.cardByKey(s, k))
assert.equal(drop("0xa0", sc, "ws:1"), null); assert.equal(drop("0xa0", sc, "ws:2").id, 2)
assert.equal(drop("0xa5", lg, M.SCRATCHPAD), null)
assert.equal(drop("0xa2", sc, M.MINIMIZED).origin, undefined, "minimized on its own monitor, back to 2")
assert.equal(drop("0xa2", lg, M.MINIMIZED).origin, 11); assert.equal(drop("0xa4", sc, M.MINIMIZED), null)
const across = drop("0xa4", lg, M.MINIMIZED)
assert(M.moveCommands(data, M.windowAt(data, "0xa4"), across)[1].includes("+omarchy-minimized-from-11"))
assert(on(M.scene(M.applyMove(data, "0xa4", across), opts, H)).includes("0xa4"))
assert.equal(M.homeTarget(data, M.windowAt(data, "0xa5"), H).id, 11)

// The picture after a move, and back
const moved = M.applyMove(data, "0xa0", M.workspaceTarget(data, 12))
assert.equal(M.windowAt(moved, "0xa0").workspace, "12"); assert(M.hasWorkspace(moved, 12)); assert(!M.hasWorkspace(data, 12))
assert.equal(M.windowAt(moved, "0xa0").x, 1536); checkScene(M.scene(moved, opts, H))
assert.equal(M.windowAt(M.applyMove(data, "0xa2", M.specialTarget(M.MINIMIZED)), "0xa2").origin, 2)

// The close button stays in the corner, and off tiles too small for it
same(M.closeBox({ x: 100, y: 50, w: 200, h: 120 }, 26, 5), { x: 269, y: 55, w: 26, h: 26 })
assert.equal(M.closeBox({ x: 0, y: 0, w: 60, h: 120 }, 26, 5), null); assert.equal(M.closeBox({ x: 0, y: 0, w: 200, h: 50 }, 26, 5), null)

// Arrows. Two monitors side by side, the left one smaller and set lower.
const desk = (left, right, clients, trayH = 64) => {
  const r = raw(clients || []), ids = [...Array(left).keys()].map(i => i + 1).concat([...Array(right).keys()].map(i => i + 11))
  r.monitors[1].y = 302
  r.workspaces = ids.map(i => ({ id: i, name: String(i), monitor: i > 10 ? H : E }))
  if (!clients) r.clients = ids.map(i => client(i, i, i > 10 ? { at: [1546, 40], size: [1900, 1030] } : { at: [10, 342], size: [1516, 814] }))
  const d = M.read(r, blocks)
  return [[E, 0, 302, 1536, 864], [H, 1536, 0, 1920, 1080]].map(([name, x, y, width, height]) => ({ name, x, y, width, height,
    scene: M.scene(d, { x: 36, y: 74, width: width - 72, height: height - 122, gap: 16, pad: 8, header: 32, tray: trayH, trayHeader: 28, plus: 90 }, name) }))
}
const spot = (views, address) => {
  for (const v of views) for (const t of v.scene.tiles) if (t.address === address) return { view: v.name, card: t.card, address }
}
const walk = (views, address, dirs, lit = null) => dirs.split(" ").reduce((at, d) => {
  const to = M.step(views, at, d, lit)
  assert(to, `stuck going ${d} from ${JSON.stringify(at)}`)
  return to
}, spot(views, address))
const wsOf = at => at.card.replace("ws:", "")

// 1 and 2 on the first row, 3 centred below them
const three = desk(2, 3), y3 = [11, 12, 13].map(i => M.cardByKey(three[1].scene, "ws:" + i).y)
assert(y3[0] === y3[1] && y3[2] > y3[0], "the third workspace is on a second row")
assert.equal(wsOf(walk(three, "0xa13", "left")), "11"); same(["left left", "left left left"].map(w => wsOf(walk(three, "0xa13", w))), ["3", "2"], "to the + first")
assert.equal(wsOf(walk(three, "0xa2", "right")), "3", "the + is still there going right")
assert.equal(wsOf(walk(three, "0xa2", "right right")), "11"); assert.equal(wsOf(walk(three, "0xa11", "down up")), "11")
// The tray is a row like any other, empty or not
assert(walk(three, "0xa13", "down").card.startsWith("special:")); assert.equal(wsOf(walk(three, "0xa13", "down up")), "13")
same(["", " right", " right right"].map(w => walk(three, "0xa1", "down" + w).card), [M.MINIMIZED, M.SCRATCHPAD, M.CONSOLE])
assert.equal(M.step(three, spot(three, "0xa13"), "down", { "0xa13": 1 }), null, "a search leaves the empty tray out")
// Right from the end of a row: the next monitor, or else the "+", and no further
assert.equal(wsOf(walk(three, "0xa12", "right")), "14"); assert.equal(M.step(three, walk(three, "0xa12", "right"), "right", null), null)
assert.equal(wsOf(walk(three, "0xa13", "right")), "14")
const solo = desk(0, 3).slice(1), four = desk(2, 4)
assert.equal(wsOf(walk(solo, "0xa12", "right")), "14", "with one monitor too"); assert.equal(M.step(solo, spot(solo, "0xa11"), "left", null), null)
const x4 = i => M.cardByKey(four[1].scene, "ws:" + i)
assert(x4(13).y > x4(11).y && x4(13).x < x4(11).x, "the + makes the second row reach further left")
assert.equal(walk(four, "0xa11", "left").view, E, "1 leaves the monitor and does not drop to 3"); assert.equal(walk(four, "0xa13", "left").view, E)

// Whatever the number of workspaces: sideways always gets to the other monitor,
// holding a key ends, and everything can be reached
const at = o => o.view + "|" + o.card + "|" + o.address, ways = ["left", "right", "up", "down"]
const everything = views => views.flatMap(v => v.scene.cards.flatMap(c => {
  const tiles = v.scene.tiles.filter(t => t.card === c.key)
  return tiles.length ? tiles.map(t => ({ view: v.name, card: c.key, address: t.address }))
    : [{ view: v.name, card: c.key, address: "" }]
}))
const order = (views, o) => views.find(v => v.name === o.view).scene.cards.findIndex(c => c.key === o.card)
const checkArrows = (views, what) => {
  const all = everything(views)
  for (const from of all) {
    for (const dir of ways) {
      let here = from, n = 0
      for (let to; (to = M.step(views, here, dir, null)); here = to) {
        assert(++n < 200, `${what}: ${dir} from ${at(from)} never ends`)
        const gone = order(views, to) - order(views, here)
        if (to.view === here.view) assert(dir === "left" ? gone <= 0 : dir === "right" ? gone >= 0 : true, `${what}: ${dir} goes back from ${at(here)} to ${at(to)}`)
      }
      if (dir === "left") assert.equal(here.view, E, `${what}: ${at(from)} gets to the left monitor`)
      if (dir === "right") assert.equal(here.view, H, `${what}: ${at(from)} gets to the right monitor`)
    }
    const seen = new Set([at(from)]), todo = [from]
    while (todo.length) for (const dir of ways) {
      const to = M.step(views, todo[0], dir, null)
      if (to && !seen.has(at(to))) { seen.add(at(to)); todo.push(to) }
      if (dir === "down") todo.shift()
    }
    all.forEach(o => assert(seen.has(at(o)), `${what}: ${at(o)} within reach of ${at(from)}`))
  }
}
for (let l = 1; l <= 10; l++) for (let r = 1; r <= 10; r++) checkArrows(desk(l, r), `${l} and ${r} workspaces`)

// Tiling, scrolling and floating windows, and the tray
const box = (n, ws, x, y, w, h, o) => client(n, ws, Object.assign({ at: [x, y], size: [w, h] }, o))
const tiled = [box(0, 11, 1546, 40, 940, 1030), box(1, 11, 2496, 40, 940, 510), box(2, 11, 2496, 560, 940, 510), box(3, 12, 1546, 40, 1900, 1030)]
const mosaic = desk(1, 2, tiled)
assert.equal(walk(mosaic, "0xa2", "left").address, "0xa0"); assert.equal(walk(mosaic, "0xa1", "down").address, "0xa2")
assert.equal(wsOf(walk(mosaic, "0xa1", "right")), "12"); same(["left", "left left"].map(w => wsOf(walk(mosaic, "0xa0", w))), ["2", "1"])
const columns = [0, 1, 2, 3, 4, 5, 6].map(i => box(i, 11, 1546 + (i - 3) * 950, 40, 940, 1030)), strip = desk(1, 2, columns)
const col = columns.map(c => c.address), stripRows = new Set(strip[1].scene.tiles.map(t => Math.round(t.y)))
assert(stripRows.size > 1, "scrolled columns wrap onto rows")
for (let i = 1; i < 7; i++) {
  assert.equal(walk(strip, col[i - 1], "right").address, col[i], "columns in order"); assert.equal(walk(strip, col[i], "left").address, col[i - 1])
}
assert.equal(wsOf(walk(strip, col[6], "right")), "12"); assert.equal(walk(strip, col[6], "right left").address, col[6])
const afloat = [box(0, 11, 1600, 700, 400, 300), box(1, 11, 2900, 60, 400, 300), box(2, 12, 2900, 700, 400, 300), box(3, 1, 20, 1000, 300, 150), box(4, 1, 100, 340, 900, 700)]
  .map(c => Object.assign(c, { floating: true }))
assert.equal(walk(desk(1, 2, afloat), "0xa1", "left").address, "0xa0"); assert.equal(wsOf(walk(desk(1, 2, afloat), "0xa2", "left")), "11")
const held = [client(20, "special:minimized", { tags: ["omarchy-minimized-from-1"] }), client(21, "special:minimized", { tags: ["omarchy-minimized-from-11"] }), client(22, "special:scratchpad")]
for (const [what, list] of [["tiling", tiled], ["scrolling", columns], ["floating", afloat]]) {
  checkArrows(desk(1, 2, list), what); checkArrows(desk(3, 3, list.concat(held), 132), what + " with a tray")
}
let dice = 7; const roll = n => (dice = dice * 48271 % 2147483647) % n
for (let i = 0; i < 60; i++) {
  const list = [...Array(1 + roll(9)).keys()].map(n => { const ws = roll(2) ? 1 + roll(3) : 11 + roll(4), w = 200 + roll(900), h = 150 + roll(600)
    return box(n, ws, (ws > 10 ? 1536 : 0) + roll(1536 - w), (ws > 10 ? 30 : 332) + roll(834 - h), w, h, { floating: true }) })
  checkArrows(desk(3, 4, list.concat(held), 132), "scattered windows " + i)
}

// The outer edge, a search, and a selection that is gone
assert.equal(M.step(three, spot(three, "0xa1"), "left", null), null)
assert.equal(wsOf(walk(three, "0xa13", "left", { "0xa1": 1, "0xa13": 1 })), "1", "a search skips what it dims")
assert.equal(M.step(three, spot(three, "0xa13"), "right", { "0xa13": 1 }), null)
assert.equal(M.step(three, { view: "", card: "", address: "" }, "left", null).address, "0xa1")

// Trading places goes by the same rules; other monitors by where they are
const listed = strip[1].scene.tiles
assert.equal(M.onward(listed[3], listed, "right", true).address, col[4]); assert.equal(M.onward(listed[6], listed, "right", true), null)
same(M.monitorsToward(three, H, "left"), [E]); same(M.monitorsToward(three, H, "right"), []); same(M.monitorsToward(three, E, "up"), [H])

// Search
const hits = S.filter([{ title: "<img src=x>", app: "Zen", workspace: "1", focus: 1 }, { title: "notes", app: "Plain", workspace: "2", focus: 0 }], "img")
assert.equal(hits.length, 1); assert.equal(hits[0].title, "<img src=x>")
same(S.filter([{ title: "a", app: "b", workspace: "Scratchpad", focus: 0 }, { title: "c", app: "d", workspace: "2", focus: 1 }], "scratch").map(w => w.title), ["a"])
console.log("ok")
