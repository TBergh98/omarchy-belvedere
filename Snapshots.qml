import Quickshell
import Quickshell.Wayland
import Quickshell.Hyprland
import QtQuick

// Last known picture of every window, for the overview. Adapted from
// dbarke/omarchy-overview (MIT, see LICENSE).
//
// Hyprland only captures windows that are drawn or on a hidden workspace, so a
// window scrolled off-screen or behind another tab has no picture of its own.
// A window that gets focus is on screen, so one frame is taken then. There is
// no timer running otherwise, and pictures stay in memory.
Item {
  id: root

  property var shell: null
  property var manifest: null

  property var thumbs: ({})       // "0x..." address -> grab result
  property bool paused: false     // the overview is open
  property var target: null       // HyprlandToplevel being captured

  function thumbUrl(address) {
    return root.thumbs[address] ? root.thumbs[address].url : ""
  }

  function keep(address, result) {
    var next = {}
    for (var k in root.thumbs) next[k] = root.thumbs[k]
    next[address] = result
    root.thumbs = next
  }

  // Forget windows that are gone.
  function prune() {
    var next = {}, tops = Hyprland.toplevels.values
    for (var i = 0; i < tops.length; i++) {
      var a = "0x" + tops[i].address
      if (root.thumbs[a]) next[a] = root.thumbs[a]
    }
    root.thumbs = next
  }

  function snap() {
    var top = Hyprland.activeToplevel
    if (root.paused || root.target || !top || !top.wayland) return
    root.prune()
    root.target = top
    giveUp.restart()
  }

  function finish() {
    giveUp.stop()
    root.target = null
  }

  Connections {
    target: Hyprland
    function onActiveToplevelChanged() { settle.restart() }
  }

  // Let the window finish moving into view first.
  Timer { id: settle; interval: 700; onTriggered: root.snap() }
  Timer { id: giveUp; interval: 2000; onTriggered: root.finish() }

  PanelWindow {
    anchors { top: true; left: true }
    implicitWidth: 1
    implicitHeight: 1
    visible: root.target !== null
    color: "transparent"
    mask: Region {}
    exclusionMode: ExclusionMode.Ignore
    WlrLayershell.namespace: "tbergh-belvedere-snap"
    WlrLayershell.layer: WlrLayer.Background

    ScreencopyView {
      id: view
      width: 480
      height: sourceSize.width > 0 ? Math.max(1, Math.round(480 * sourceSize.height / sourceSize.width)) : 270
      live: false
      captureSource: root.target ? root.target.wayland : null
      onHasContentChanged: {
        if (!hasContent || !root.target) return
        var address = "0x" + root.target.address
        Qt.callLater(function() {
          var started = view.grabToImage(function(result) {
            root.keep(address, result)
            root.finish()
          }, Qt.size(view.width, view.height))
          if (!started) root.finish()
        })
      }
    }
  }
}
