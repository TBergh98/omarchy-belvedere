import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import QtQuick

// Resting the pointer in a corner of any monitor, for those without a hand on
// the keyboard. The corner is set in shell.json, on the plugin's own entry:
//   { "id": "tbergh.belvedere", "hotCorner": "bottom-right" }
//
// Its surfaces sit under full-screen windows, so it stays quiet in games and
// videos. The overview covers them while open and has a Spot of its own there.
Item {
  id: root

  signal pushed()

  readonly property var corners: ["top-left", "top-right", "bottom-left", "bottom-right"]
  property string corner: ""            // "" is off
  readonly property bool atTop: corner.indexOf("top") === 0
  readonly property bool atLeft: /left$/.test(corner)

  function read(text) {
    var wanted = "bottom-left"
    try {
      var entry = (JSON.parse(text).plugins || []).filter(function(p) { return p && p.id === "tbergh.belvedere" })[0]
      if (entry && entry.hotCorner !== undefined) wanted = String(entry.hotCorner)
    } catch (e) {}
    root.corner = root.corners.indexOf(wanted) >= 0 ? wanted : ""
  }

  FileView {
    path: (Quickshell.env("XDG_CONFIG_HOME") || Quickshell.env("HOME") + "/.config") + "/omarchy/shell.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.read(text())
    onLoadFailed: root.read("")
  }

  // Passing through does nothing, and one push counts once: the pointer has to
  // leave before the next. Opening and closing the overview swaps the surface
  // under a pointer that stays still, which is too short to count as leaving.
  property int touches: 0
  property bool armed: true
  onTouchesChanged: {
    if (root.touches > 0) {
      leave.stop()
      if (root.armed && !dwell.running) dwell.start()
    } else {
      dwell.stop()
      leave.restart()
    }
  }
  Timer { id: dwell; interval: 150; onTriggered: { root.armed = false; root.pushed() } }
  Timer { id: leave; interval: 250; onTriggered: root.armed = true }

  component Spot: Item {
    id: spot
    required property var owner
    property bool live: true
    readonly property bool touched: live && hover.hovered

    width: 2
    height: 2
    HoverHandler { id: hover }
    onTouchedChanged: owner.touches += touched ? 1 : -1
    Component.onDestruction: if (touched) owner.touches--
  }

  Variants {
    model: root.corner ? Quickshell.screens : []

    PanelWindow {
      required property var modelData
      screen: modelData
      anchors { top: root.atTop; bottom: !root.atTop; left: root.atLeft; right: !root.atLeft }
      implicitWidth: 2
      implicitHeight: 2
      color: "transparent"
      exclusionMode: ExclusionMode.Ignore
      WlrLayershell.namespace: "tbergh-belvedere-corner"
      WlrLayershell.layer: WlrLayer.Top
      WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

      Spot { owner: root }
    }
  }
}
