import QtQuick
import qs.Commons
import "model.js" as Model

// What makes things in the overview move as if they had a mass: each is a Body
// on a spring to its place, and keeps its speed when that place changes. One
// clock steps them all, so a card and its windows, on equal springs, move as one.
// It stops as soon as everything is at rest.
Item {
  id: physics

  // The feel of it. A higher pace is a stiffer spring, that gets there sooner. A
  // damping of 1 stops dead, and the lower it is the more a body swings past.
  readonly property real pace: 32
  readonly property real damping: 0.78
  readonly property bool off: Style.duration(1) === 0

  property bool carrying: false       // a workspace is in the hand
  property real pointerX: 0
  property real pointerY: 0

  property real lift: 0               // 0 to 1 as it shrinks into the hand
  property real tilt: 0               // degrees it leans while moved sideways
  property real speedX: 0             // of the pointer, in pixels a second
  property real speedY: 0
  signal rested()

  property var bodies: []
  property var hand: ({ lift: 0, tilt: 0, x: 0, y: 0 })   // speeds, and where the pointer was

  function stir() { if (!clock.running) clock.running = true }
  onPointerXChanged: stir()
  onPointerYChanged: stir()

  function pickUp() {
    lift = 0; tilt = 0; speedX = 0; speedY = 0
    hand = { lift: 0, tilt: 0, x: pointerX, y: pointerY }
    stir()
  }
  // What was in the hand flies on at the speed it had.
  function letGo() {
    bodies.forEach(function(b) { if (b.held) b.fling(speedX, speedY) })
    stir()
  }

  function tick(dt) {
    var spring = Model.spring(pace, damping, dt), moving = false
    if (dt > 0) {
      var k = 1 - Math.exp(-dt / 0.04)
      speedX += (Math.max(-3000, Math.min(3000, (pointerX - hand.x) / dt)) - speedX) * k
      speedY += (Math.max(-3000, Math.min(3000, (pointerY - hand.y) / dt)) - speedY) * k
      hand.x = pointerX; hand.y = pointerY
    }
    var lifted = carrying ? 1 : 0, lean = carrying && !off ? Math.max(-5, Math.min(5, speedX * 0.004)) : 0
    if (off) { lift = lifted; tilt = 0 }
    else {
      var l = Model.springTo(spring, lift, lifted, hand.lift, 0.001), t = Model.springTo(spring, tilt, lean, hand.tilt, 0.01)
      lift = l.at; hand.lift = l.speed; tilt = t.at; hand.tilt = t.speed
      moving = l.moving || t.moving
    }
    if (Math.abs(speedX) + Math.abs(speedY) > 5) moving = true
    for (var i = 0; i < bodies.length; i++) if (bodies[i].step(spring)) moving = true
    if (moving || dt <= 0) return
    clock.running = false
    rested()
  }

  // A late frame is not made up for with a leap.
  FrameAnimation { id: clock; running: false; onTriggered: physics.tick(Math.min(frameTime, 0.04)) }
}
