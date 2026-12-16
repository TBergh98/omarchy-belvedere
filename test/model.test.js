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

// Navigation
assert.equal(M.neighbour(sc, "0xa0", "right"), "0xa1"); assert.equal(M.neighbour(sc, "0xa1", "left"), "0xa0")
assert.equal(M.neighbour(sc, "0xa0", "down"), "0xa4"); assert.equal(M.neighbour(sc, "0xa0", "left"), "0xa0")
assert.equal(M.neighbour(sc, "gone", "left"), sc.tiles[0].address)

// Search
const hits = S.filter([{ title: "<img src=x>", app: "Zen", workspace: "1", focus: 1 }, { title: "notes", app: "Plain", workspace: "2", focus: 0 }], "img")
assert.equal(hits.length, 1); assert.equal(hits[0].title, "<img src=x>")
same(S.filter([{ title: "a", app: "b", workspace: "Scratchpad", focus: 0 }, { title: "c", app: "d", workspace: "2", focus: 1 }], "scratch").map(w => w.title), ["a"])
console.log("ok")
