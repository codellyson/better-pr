import XCTest
@testable import Ship

final class RunNotificationsTests: XCTestCase {
    func testOnlyNewlyCompletedRunsNotify() {
        let launchedAt = Date()
        var running = Run(id: "run", log: URL(fileURLWithPath: "/tmp/run.log"),
                          started: launchedAt.addingTimeInterval(1))
        running.outcome = .running
        var completed = running
        completed.outcome = .onDev
        completed.ended = launchedAt.addingTimeInterval(3)

        XCTAssertEqual(RunNotifications.newlyFinished(before: [running], after: [completed],
                                                       launchedAt: launchedAt).map(\.id), ["run"])
        XCTAssertEqual(RunNotifications.newlyFinished(before: [completed], after: [completed],
                                                       launchedAt: launchedAt).count, 0)
        XCTAssertEqual(RunNotifications.newlyFinished(before: [], after: [completed],
                                                       launchedAt: launchedAt).map(\.id), ["run"])
        XCTAssertEqual(RunNotifications.newlyFinished(before: [], after: [completed],
                                                       launchedAt: launchedAt.addingTimeInterval(2)).count, 0)
    }
}
