// A left click at screen points X Y, posted as CoreGraphics events, with the
// keys a third argument names held: `cmd`, `shift`, or both as `cmd+shift`.
// System Events' `click at` hangs over a webview; this does not.

import CoreGraphics
import Foundation
let a = CommandLine.arguments
let p = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
let held = a.count > 3 ? a[3].split(separator: "+") : []
var flags: CGEventFlags = []
if held.contains("cmd") { flags.insert(.maskCommand) }
if held.contains("shift") { flags.insert(.maskShift) }
CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)
usleep(200000)
for type in [CGEventType.leftMouseDown, .leftMouseUp] {
  let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: .left)!
  event.flags = flags
  event.post(tap: .cghidEventTap)
  usleep(50000)
}
