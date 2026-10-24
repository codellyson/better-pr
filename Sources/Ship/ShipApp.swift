import AppKit
import SwiftUI
import UserNotifications

final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { MainActor.assumeIsolated { Store.shared.openMain?() } }
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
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
            let top = CGPoint(x: 3, y: 15)
            let bottom = CGPoint(x: 3, y: 3)
            let junction = CGPoint(x: 9, y: 9)
            let end = CGPoint(x: 15, y: 9)
            ctx.setStrokeColor(.black)
            ctx.setFillColor(.black)
            ctx.setLineWidth(1.8)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            ctx.move(to: top); ctx.addLine(to: junction)
            ctx.move(to: bottom); ctx.addLine(to: junction); ctx.addLine(to: end)
            ctx.strokePath()

            func ring(_ p: CGPoint, _ r: CGFloat) {
                let box = CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)
                ctx.setBlendMode(.clear); ctx.fillEllipse(in: box)
                ctx.setBlendMode(.normal); ctx.setLineWidth(1.4); ctx.strokeEllipse(in: box.insetBy(dx: 0.7, dy: 0.7))
            }
            ring(top, 2)
            ring(bottom, 2)
            ctx.fillEllipse(in: CGRect(x: junction.x - 1, y: junction.y - 1, width: 2, height: 2))
            if running {
                ctx.fillEllipse(in: CGRect(x: end.x - 2.4, y: end.y - 2.4, width: 4.8, height: 4.8))
            } else {
                ring(end, 2.4)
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
