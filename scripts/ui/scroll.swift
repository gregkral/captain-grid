// A wheel of DX pixels sideways, and DY pixels down the grid if given, at
// screen points X Y, posted as CoreGraphics events. Negative goes right and
// down. The panes share one offset, so a wheel far enough right is what leaves
// the narrower side clamped short of the wider one.

import CoreGraphics
import Foundation
let a = CommandLine.arguments
let p = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
let dx = Int32(a[3])!
let dy = a.count > 4 ? Int32(a[4])! : 0
CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)
usleep(200000)
CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)!.post(tap: .cghidEventTap)
