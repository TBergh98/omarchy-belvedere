import QtQuick
import qs.Commons
import qs.Commons as Commons

// The surface a workspace's windows sit on: a numbered card, the "+" for a new
// workspace, or a section of the tray. The windows themselves are drawn over
// the cards by Overview, so one can be carried from card to card.
Rectangle {
  id: card

  required property var info          // a card from model.js
  property string title: ""           // tray sections
  property string glyph: ""
  property string hint: ""            // shown while empty
  property bool selected: false
  property bool dropping: false       // a dragged window would land here
  property bool carrying: false       // a window is being dragged somewhere
  property bool hovered: false
  property bool lifted: false         // being carried

  readonly property color fg: Commons.Color.menu.text
  readonly property color accent: Commons.Color.accent
  readonly property bool tray: info.kind === "tray"
  readonly property bool plus: info.kind === "plus"

  x: info.x
  y: info.y
  width: info.w
  height: info.h
  radius: Math.max(Style.cornerRadius, Style.space(8))
  // Dark enough to read on any wallpaper, with the wallpaper still showing.
  color: Util.alpha(Util.mix(Commons.Color.background, dropping ? accent : fg,
    dropping ? 0.25 : (info.here ? 0.1 : 0.04) + (hovered || selected ? 0.05 : 0)), lifted ? 0.92 : plus || tray ? 0.45 : 0.65)
  border.width: dropping || info.here ? 2 : 1
  border.color: dropping || info.here ? accent
    : info.active ? Util.alpha(accent, 0.55)
    : Util.alpha(fg, selected ? 0.6 : carrying ? 0.35 : 0.14)

  Behavior on color { ColorAnimation { duration: Style.duration(100) } }

  // The number is the first thing to read, so it gets a solid badge on the
  // workspace in front of the user.
  Rectangle {
    id: badge
    visible: !card.tray && !card.plus
    anchors { left: parent.left; leftMargin: Style.space(6) }
    y: Style.space(5)
    height: Style.space(22)
    width: Math.min(card.width - Style.space(12), Math.max(height, number.implicitWidth + Style.space(12)))
    clip: true
    radius: Style.space(5)
    color: card.info.here ? card.accent : card.info.active ? Util.alpha(card.accent, 0.2) : Util.alpha(card.fg, 0.1)

    Text {
      id: number
      anchors.centerIn: parent
      textFormat: Text.PlainText
      text: card.info.label
      color: card.info.here ? Commons.Color.background : card.info.active ? card.accent : card.fg
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.heading
      font.bold: true
    }
  }

  Row {
    visible: card.tray
    anchors { left: parent.left; leftMargin: Style.space(10) }
    y: Style.space(6)
    spacing: Style.space(6)

    Text {
      textFormat: Text.PlainText
      text: card.glyph
      color: card.dropping || card.selected ? card.accent : Util.alpha(card.fg, 0.8)
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.title
    }
    Text {
      textFormat: Text.PlainText
      text: card.title
      width: Math.min(implicitWidth, card.width - Style.space(40))
      elide: Text.ElideRight
      color: card.dropping || card.selected ? card.accent : Util.alpha(card.fg, 0.8)
      font.family: Style.font.menuFamily
      font.pixelSize: Style.font.body
      font.bold: true
    }
  }

  Text {
    visible: card.plus
    anchors.centerIn: parent
    textFormat: Text.PlainText
    text: "+"
    color: card.dropping || card.hovered || card.selected ? card.accent : Util.alpha(card.fg, 0.5)
    font.family: Style.font.menuFamily
    font.pixelSize: Style.font.displayLarge
  }

  Text {
    visible: !card.plus && card.info.count === 0 && card.hint !== "" && card.height > Style.space(44)
    anchors.horizontalCenter: parent.horizontalCenter
    y: (parent.height - height) / 2 + Style.space(10)
    width: Math.min(implicitWidth, parent.width - Style.space(16))
    elide: Text.ElideRight
    textFormat: Text.PlainText
    text: card.hint
    color: Util.alpha(card.fg, 0.4)
    font.family: Style.font.menuFamily
    font.pixelSize: Style.font.bodySmall
  }
}
