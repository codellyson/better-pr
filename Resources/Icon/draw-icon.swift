// Draws Weaver's 1024px app icon: a weaver bird's nest woven from branch lines, hanging from a twig.
import AppKit

let size: CGFloat = 1024

struct Palette { let tileTop, tileBottom, tileFlat, nest, back, rib, front, rim, twig, door: UInt32 }
let palettes: [String: Palette] = [
    "blue":   Palette(tileTop: 0x1B2230, tileBottom: 0x0E1117, tileFlat: 0x12161D, nest: 0x0B1530, back: 0x1E56B8, rib: 0x2A6BDA, front: 0x3D8BFF, rim: 0x2F7BEA, twig: 0x8EA3C2, door: 0x12161D),
    "gold":   Palette(tileTop: 0x221E14, tileBottom: 0x110F0A, tileFlat: 0x17140D, nest: 0x2A2108, back: 0xA87800, rib: 0xC99200, front: 0xFFC21A, rim: 0xF2B705, twig: 0xB9A98A, door: 0x17140D),
    "grass":  Palette(tileTop: 0x14261D, tileBottom: 0x0A140F, tileFlat: 0x0F1C15, nest: 0x0C2416, back: 0x1F8A4C, rib: 0x2AA35C, front: 0x5ADB8B, rim: 0x3CC170, twig: 0xA8BBA9, door: 0x0F1C15),
    "dusk":   Palette(tileTop: 0x1E1A36, tileBottom: 0x0F0D1D, tileFlat: 0x161329, nest: 0x231A3A, back: 0xB36A12, rib: 0xD9821A, front: 0xFFB547, rim: 0xF29A2E, twig: 0xA9A3C9, door: 0x161329),
    "teal":   Palette(tileTop: 0x0F2A2E, tileBottom: 0x081719, tileFlat: 0x0B2023, nest: 0x0A2A2C, back: 0x0E8C8C, rib: 0x14A8A3, front: 0x4FE0D2, rim: 0x2CC7BC, twig: 0x9DBDBB, door: 0x0B2023),
]
let pc = palettes[CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "grass"]!
let out = CommandLine.arguments[1]
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size), bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
let shape = CGPath(roundedRect: tile, cornerWidth: 186, cornerHeight: 186, transform: nil)

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: rgb(0x000000, 0.35))
ctx.addPath(shape); ctx.setFillColor(rgb(pc.tileFlat)); ctx.fillPath()
ctx.restoreGState()

ctx.saveGState()
ctx.addPath(shape); ctx.clip()
let grad = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [rgb(pc.tileTop), rgb(pc.tileBottom)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(grad, start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100), options: [])

let twig = CGMutablePath()
twig.move(to: CGPoint(x: 200, y: 812))
twig.addCurve(to: CGPoint(x: 830, y: 790), control1: CGPoint(x: 420, y: 838), control2: CGPoint(x: 650, y: 776))

// nest: one smooth outline, every joint tangent-continuous: neck under the twig, round body, entrance tube
let nest = CGMutablePath()
nest.move(to: CGPoint(x: 484, y: 804))
nest.addLine(to: CGPoint(x: 540, y: 802))
nest.addCurve(to: CGPoint(x: 712, y: 500), control1: CGPoint(x: 548, y: 720), control2: CGPoint(x: 712, y: 690))
nest.addCurve(to: CGPoint(x: 562, y: 290), control1: CGPoint(x: 712, y: 380), control2: CGPoint(x: 562, y: 350))
nest.addCurve(to: CGPoint(x: 556, y: 212), control1: CGPoint(x: 562, y: 250), control2: CGPoint(x: 556, y: 236))
nest.addCurve(to: CGPoint(x: 468, y: 212), control1: CGPoint(x: 556, y: 166), control2: CGPoint(x: 468, y: 166))
nest.addCurve(to: CGPoint(x: 462, y: 290), control1: CGPoint(x: 468, y: 236), control2: CGPoint(x: 462, y: 250))
nest.addCurve(to: CGPoint(x: 312, y: 500), control1: CGPoint(x: 462, y: 350), control2: CGPoint(x: 312, y: 380))
nest.addCurve(to: CGPoint(x: 484, y: 804), control1: CGPoint(x: 312, y: 690), control2: CGPoint(x: 476, y: 720))
nest.closeSubpath()

ctx.addPath(nest); ctx.setFillColor(rgb(pc.nest)); ctx.fillPath()

// woven bands that wrap the body, back layer bowing up, front layer bowing down
func bands(bow: CGFloat, shift: CGFloat, color: CGColor, width: CGFloat) {
    ctx.saveGState()
    ctx.addPath(nest); ctx.clip()
    ctx.setStrokeColor(color); ctx.setLineWidth(width); ctx.setLineCap(.round)
    var y: CGFloat = 250 + shift
    while y < 820 {
        let p = CGMutablePath()
        p.move(to: CGPoint(x: 290, y: y + bow * 0.25))
        p.addCurve(to: CGPoint(x: 734, y: y + bow * 0.25), control1: CGPoint(x: 420, y: y - bow), control2: CGPoint(x: 604, y: y - bow))
        ctx.addPath(p); ctx.strokePath()
        y += 64
    }
    ctx.restoreGState()
}
bands(bow: -34, shift: 0, color: rgb(pc.back), width: 18)

// ribs from neck to tube, between the layers, so the bands read as woven
ctx.saveGState()
ctx.addPath(nest); ctx.clip()
ctx.setStrokeColor(rgb(pc.rib)); ctx.setLineWidth(12); ctx.setLineCap(.round)
for spread: CGFloat in [-150, 0, 150] {
    let rib = CGMutablePath()
    rib.move(to: CGPoint(x: 512, y: 830))
    rib.addCurve(to: CGPoint(x: 512, y: 200), control1: CGPoint(x: 512 + spread * 1.25, y: 680), control2: CGPoint(x: 512 + spread * 1.1, y: 330))
    ctx.addPath(rib); ctx.strokePath()
}
ctx.restoreGState()

bands(bow: 34, shift: 32, color: rgb(pc.front), width: 18)

ctx.addPath(nest)
ctx.setStrokeColor(rgb(pc.rim)); ctx.setLineWidth(16); ctx.setLineJoin(.round); ctx.strokePath()

// twig drawn last so the neck tucks under it
ctx.addPath(twig)
ctx.setStrokeColor(rgb(pc.twig)); ctx.setLineWidth(28); ctx.setLineCap(.round); ctx.strokePath()

// entrance at the end of the tube: the white station ring
let door = CGPoint(x: 512, y: 214)
ctx.setFillColor(rgb(pc.rim, 0.30)); ctx.fillEllipse(in: CGRect(x: door.x - 88, y: door.y - 88, width: 176, height: 176))
ctx.setFillColor(rgb(0xFFFFFF)); ctx.fillEllipse(in: CGRect(x: door.x - 62, y: door.y - 62, width: 124, height: 124))
ctx.setFillColor(rgb(pc.door)); ctx.fillEllipse(in: CGRect(x: door.x - 32, y: door.y - 32, width: 64, height: 64))
ctx.restoreGState()

NSGraphicsContext.current = nil
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
