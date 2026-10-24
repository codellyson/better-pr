import Foundation
import UserNotifications

enum RunNotifications {
    static func newlyFinished(before: [Run], after: [Run], launchedAt: Date) -> [Run] {
        let previous = Dictionary(uniqueKeysWithValues: before.map { ($0.id, $0) })
        return after.filter { run in
            guard run.finishedOK || run.stopReason != nil else { return false }
            if let old = previous[run.id] { return old.isRunning }
            return run.started >= launchedAt
        }
    }

    static func deliver(_ run: Run) {
        let content = UNMutableNotificationContent()
        if let reason = run.stopReason {
            content.title = "Weaver: stopped"
            content.body = reason
        } else {
            content.title = "Weaver: \(run.resultLabel.lowercased())"
            content.body = run.title
        }
        content.sound = .default

        Task {
            let center = UNUserNotificationCenter.current()
            guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
            let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
            try? await center.add(request)
        }
    }
}
