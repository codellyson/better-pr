// Draws the merge-route mark used by Weaver's app icon.
import AppKit

let size = 1024
let output = CommandLine.arguments[1]
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
                            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                            isPlanar: false, colorSpaceName: .deviceRGB,
                            bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
let context = NSGraphicsContext.current!.cgContext

func color(_ hex: UInt32, alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
            green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
}

let tile = CGPath(roundedRect: CGRect(x: 90, y: 90, width: 844, height: 844),
                  cornerWidth: 188, cornerHeight: 188, transform: nil)
context.saveGState()
context.setShadow(offset: CGSize(width: 0, height: -12), blur: 30, color: color(0x000000, alpha: 0.3))
context.addPath(tile)
context.setFillColor(color(0x10251B))
context.fillPath()
context.restoreGState()

context.saveGState()
context.addPath(tile)
context.clip()
let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                          colors: [color(0x183A29), color(0x091710)] as CFArray,
                          locations: [0, 1])!
context.drawLinearGradient(gradient, start: CGPoint(x: 512, y: 934),
                           end: CGPoint(x: 512, y: 90), options: [])

let top = CGPoint(x: 290, y: 716)
let bottom = CGPoint(x: 290, y: 308)
let junction = CGPoint(x: 548, y: 512)
let destination = CGPoint(x: 744, y: 512)

func route(from source: CGPoint, control1: CGPoint, control2: CGPoint, tone: UInt32) {
    let path = CGMutablePath()
    path.move(to: source)
    path.addCurve(to: junction, control1: control1, control2: control2)
    context.addPath(path)
    context.setStrokeColor(color(tone))
    context.setLineWidth(52)
    context.setLineCap(.round)
    context.strokePath()
}
route(from: top, control1: CGPoint(x: 430, y: 716),
      control2: CGPoint(x: 420, y: 512), tone: 0x8DD7A8)
route(from: bottom, control1: CGPoint(x: 430, y: 308),
      control2: CGPoint(x: 420, y: 512), tone: 0x58B980)

context.move(to: junction)
context.addLine(to: destination)
context.setStrokeColor(color(0x55E28E))
context.setLineWidth(64)
context.setLineCap(.round)
context.strokePath()

func station(_ point: CGPoint, radius: CGFloat, stroke: UInt32, width: CGFloat) {
    let circle = CGRect(x: point.x - radius, y: point.y - radius,
                        width: radius * 2, height: radius * 2)
    context.setFillColor(color(0x10251B))
    context.fillEllipse(in: circle)
    context.setStrokeColor(color(stroke))
    context.setLineWidth(width)
    context.strokeEllipse(in: circle.insetBy(dx: width / 2, dy: width / 2))
}
station(top, radius: 58, stroke: 0xC4EAD0, width: 36)
station(bottom, radius: 58, stroke: 0x9BDBB3, width: 36)
station(destination, radius: 69, stroke: 0x55E28E, width: 42)

context.setFillColor(color(0xE5F9E9))
context.fillEllipse(in: CGRect(x: junction.x - 22, y: junction.y - 22,
                               width: 44, height: 44))
context.restoreGState()

NSGraphicsContext.current = nil
try bitmap.representation(using: .png, properties: [:])!
    .write(to: URL(fileURLWithPath: output))
