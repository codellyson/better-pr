import AppKit
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { MainActor.assumeIsolated { Store.shared.openMain?() } }
        return true
    }
}

@main
struct ShipApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var store = Store.shared

    var body: some Scene {
        Window("Weaver", id: "main") {
            MainView()
                .frame(minWidth: 980, minHeight: 600)
                .tint(Brand.green)
        }
        .defaultSize(width: 1280, height: 800)

        MenuBarExtra {
            MenuBarView().tint(Brand.green)
        } label: {
            MenuBarIcon(store: store)
        }
        .menuBarExtraStyle(.window)
    }
}

struct MenuBarIcon: View {
    @ObservedObject var store: Store
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Image(nsImage: MenuBarMark.image(running: store.activeCount > 0))
            .onAppear {
                store.openMain = {
                    openWindow(id: "main")
                    NSApp.activate(ignoringOtherApps: true)
                }
            }
    }
}

enum MenuBarMark {
    private static let idle = draw(running: false)
    private static let busy = draw(running: true)

    static func image(running: Bool) -> NSImage { running ? busy : idle }

    private static func draw(running: Bool) -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { _ in
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            let start = CGPoint(x: 3, y: 5), bend = CGPoint(x: 8.5, y: 5), end = CGPoint(x: 14.5, y: 13)
            ctx.setStrokeColor(.black)
            ctx.setFillColor(.black)
            ctx.setLineWidth(2)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            ctx.move(to: start); ctx.addLine(to: bend); ctx.addLine(to: end)
            ctx.strokePath()

            func ring(_ p: CGPoint, _ r: CGFloat) {
                let box = CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)
                ctx.setBlendMode(.clear); ctx.fillEllipse(in: box)
                ctx.setBlendMode(.normal); ctx.setLineWidth(1.4); ctx.strokeEllipse(in: box.insetBy(dx: 0.7, dy: 0.7))
            }
            ring(start, 2.4)
            ring(bend, 2.4)
            if running {
                ctx.fillEllipse(in: CGRect(x: end.x - 3.3, y: end.y - 3.3, width: 6.6, height: 6.6))
            } else {
                ring(end, 3.3)
            }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = running ? "Weaver: shipping" : "Weaver"
        return image
    }
}

enum Brand {
    static let green = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(srgbRed: 0.24, green: 0.76, blue: 0.44, alpha: 1)
            : NSColor(srgbRed: 0.12, green: 0.54, blue: 0.30, alpha: 1)
    })
}
