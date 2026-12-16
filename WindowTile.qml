import Quickshell.Wayland
import QtQuick
import qs.Commons
import qs.Commons as Commons

// One window: its picture, icon and title. Overview places it.
Item {
  id: tile

  property var win: null              // a window from model.js
  property var toplevel: null         // its Wayland handle, to capture
  property string icon: ""
  property string appName: ""
  property string fallback: ""        // last snapshot
  property string note: ""            // where a minimized window came from
  property bool selected: false
  property bool dimmed: false
  property bool lifted: false
  property bool urgent: false
  property var closeBox: null         // close button, in this tile's coordinates, or null
  property bool closeHovered: false

  readonly property color fg: Commons.Color.menu.text
  readonly property color accent: Commons.Color.accent
  readonly property string title: win && win.title ? win.title : appName
  readonly property real radius: Math.max(Style.cornerRadius, Style.space(4))
  readonly property string size: win ? win.w + "x" + win.h : ""

  // One frame is enough for a still picture; a resized window needs another.
  onSizeChanged: recapture.restart()
  Timer { id: recapture; interval: 200; onTriggered: if (tile.toplevel && shot.hasContent && !shot.live) shot.captureFrame() }

  // A window that resizes while being captured yields nothing; ask again.
  property int tries: 0
  onToplevelChanged: tries = 0
  property bool letGo: false
  Timer {
    interval: 350
    repeat: true
    running: !!tile.toplevel && !shot.hasContent && tile.tries < 4
    onTriggered: { tile.tries++; tile.letGo = true; tile.letGo = false }
  }

  opacity: lifted ? 0.8 : dimmed ? 0.2 : 1
  Behavior on opacity { NumberAnimation { duration: Style.duration(100) } }

  Rectangle {
    anchors.fill: parent
    radius: tile.radius
    color: Util.mix(Commons.Color.background, tile.fg, 0.1)
  }

  Image {
    anchors.fill: parent
    visible: !shot.hasContent && status === Image.Ready
    source: tile.fallback
    cache: false
  }

  ScreencopyView {
    id: shot
    anchors.fill: parent
    captureSource: tile.letGo ? null : tile.toplevel
    live: tile.selected && !tile.lifted
  }

  Image {
    readonly property bool alone: !shot.hasContent && tile.fallback === ""
    anchors.centerIn: parent
    anchors.verticalCenterOffset: caption.visible ? -caption.height / 2 : 0
    visible: alone || !caption.visible
    width: Math.min(Style.space(alone ? 48 : 24), tile.width * 0.6, tile.height * 0.6)
    height: width
    sourceSize.width: Style.space(96)
    sourceSize.height: Style.space(96)
    source: tile.icon
    fillMode: Image.PreserveAspectFit
    asynchronous: true
  }

  // What the window is, readable without making out the picture: its icon, the
  // app's name where there is room for it, and the title.
  Rectangle {
    id: caption
    readonly property bool wide: tile.width > Style.space(200) && tile.title !== tile.appName
    visible: tile.width > Style.space(64) && tile.height > Style.space(44)
    anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
    height: Style.space(tile.height > Style.space(130) ? 30 : 26)
    color: Util.alpha(Util.mix(Commons.Color.background, tile.selected ? tile.accent : tile.fg, tile.selected ? 0.2 : 0.12), 0.96)

    Image {
      id: captionIcon
      anchors { left: parent.left; leftMargin: Style.space(6); verticalCenter: parent.verticalCenter }
      width: caption.height - Style.space(8)
      height: width
      sourceSize.width: Style.space(44)
      sourceSize.height: Style.space(44)
      source: tile.icon
      fillMode: Image.PreserveAspectFit
      asynchronous: true
    }
    // Measured apart: a Text whose width follows its own implicitWidth loops.
    TextMetrics { id: appWidth; font: captionApp.font; text: tile.appName }
    Text {
      id: captionApp
      visible: caption.wide
      anchors { left: captionIcon.right; leftMargin: Style.space(7); verticalCenter: parent.verticalCenter }
      width: caption.wide ? Math.min(Math.ceil(appWidth.advanceWidth) + 1, caption.width * 0.4) : 0
      textFormat: Text.PlainText
      text: tile.appName
      elide: Text.ElideRight
      color: tile.selected ? tile.accent : tile.fg
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.title
      font.bold: true
    }
    Text {
      anchors { left: caption.wide ? captionApp.right : captionIcon.right; leftMargin: Style.space(caption.wide ? 9 : 7); right: badges.left; rightMargin: Style.space(4); verticalCenter: parent.verticalCenter }
      textFormat: Text.PlainText
      text: tile.title
      elide: Text.ElideRight
      color: caption.wide ? Util.alpha(tile.fg, 0.75) : tile.selected ? tile.accent : tile.fg
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.body
    }
    Text {
      id: badges
      anchors { right: parent.right; rightMargin: Style.space(5); verticalCenter: parent.verticalCenter }
      textFormat: Text.PlainText
      text: (tile.note ? tile.note + " " : "") + (tile.win && tile.win.tabs > 1 ? "󰓩 " : "") + (tile.win && tile.win.fullscreen ? "󰊓" : "")
      color: Util.alpha(tile.fg, 0.7)
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.bodySmall
    }
  }

  // Overview handles the click, as it does for everything under the pointer.
  Rectangle {
    visible: tile.closeBox !== null
    x: tile.closeBox ? tile.closeBox.x : 0
    y: tile.closeBox ? tile.closeBox.y : 0
    width: tile.closeBox ? tile.closeBox.w : 0
    height: width
    radius: Style.space(5)   // as the workspace numbers
    color: Util.alpha(Util.mix(Commons.Color.background, tile.fg, tile.closeHovered ? 0.85 : 0.22), 0.95)
    Behavior on color { ColorAnimation { duration: Style.duration(120) } }

    Text {
      anchors.centerIn: parent
      textFormat: Text.PlainText
      text: "󰅖"
      color: tile.closeHovered ? Commons.Color.background : Util.alpha(tile.fg, 0.8)
      Behavior on color { ColorAnimation { duration: Style.duration(120) } }
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.title
    }
  }

  Rectangle {
    anchors.fill: parent
    anchors.margins: -border.width
    radius: tile.radius + border.width
    color: "transparent"
    border.width: tile.selected || tile.urgent ? Style.space(3) : 1
    border.color: tile.selected ? tile.accent : tile.urgent ? Commons.Color.urgent : Util.alpha(tile.fg, 0.18)
  }
}
