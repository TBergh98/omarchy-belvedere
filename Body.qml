import QtQuick
import "model.js" as Model

// Something Physics moves: where it should be, and where it is now.
QtObject {
  id: body

  required property var world
  property bool free: true            // or else it is always where it should be
  property bool held: false           // in the hand, following the pointer exactly

  property real toX: 0
  property real toY: 0
  property real toW: 0
  property real toH: 0
  property real toScale: 1

  property real atX: 0
  property real atY: 0
  property real atW: 0
  property real atH: 0
  property real atScale: 1
  property var speed: [0, 0, 0, 0, 0]

  readonly property real x: held ? toX : atX
  readonly property real y: held ? toY : atY
  readonly property real w: atW
  readonly property real h: atH
  readonly property real scale: held ? toScale : atScale

  onToXChanged: world.stir()
  onToYChanged: world.stir()
  onToWChanged: world.stir()
  onToHChanged: world.stir()
  onToScaleChanged: world.stir()
  Component.onCompleted: { settle(); world.bodies.push(body) }
  Component.onDestruction: { var i = world.bodies.indexOf(body); if (i >= 0) world.bodies.splice(i, 1) }

  function settle() { follow(); atW = toW; atH = toH; speed = [0, 0, 0, 0, 0] }
  function follow() { atX = toX; atY = toY; atScale = toScale }
  function fling(x, y) { follow(); speed[0] = x; speed[1] = y; speed[4] = 0 }

  function step(spring) {
    if (!free || world.off) { settle(); return false }
    var moving = false
    function next(i, at, to, rest) {
      if (at === to && speed[i] === 0) return at
      var s = Model.springTo(spring, at, to, speed[i], rest)
      speed[i] = s.speed
      if (s.moving) moving = true
      return s.at
    }
    if (held) follow()
    else {
      atX = next(0, atX, toX, 0.1)
      atY = next(1, atY, toY, 0.1)
      atScale = next(4, atScale, toScale, 0.0005)
    }
    atW = next(2, atW, toW, 0.1)
    atH = next(3, atH, toH, 0.1)
    return moving
  }
}
