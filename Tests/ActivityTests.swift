import XCTest
@testable import Ship

final class ActivityTests: XCTestCase {
    private let since = ISO8601DateFormatter().date(from: "2026-12-08T00:00:00Z")!

    func testGitLabRequestsBecomeOpenedMergedAndClosedEvents() async throws {
        let body = """
        [{"iid":1,"title":"Add export","web_url":"https://gitlab.com/acme/api/-/merge_requests/1","target_branch":"dev",
          "created_at":"2026-12-10T09:00:00Z","merged_at":"2026-12-11T15:30:00Z","closed_at":null,
          "author":{"username":"alice"},"merge_user":{"username":"bob"},"merged_by":null,"closed_by":null,"references":{"full":"acme/api!1"}},
         {"iid":2,"title":"Old idea","web_url":"https://gitlab.com/acme/api/-/merge_requests/2","target_branch":"dev",
          "created_at":"2026-11-01T09:00:00Z","merged_at":null,"closed_at":"2026-12-12T10:00:00Z",
          "author":{"username":"carol"},"merge_user":null,"merged_by":null,"closed_by":{"username":"dave"},"references":{"full":"acme/api!2"}}]
        """
        var asked: [String] = []
        let events = try await GitLab.activity(groups: ["acme"], since: since) { _, args in
            asked.append(args[1])
            return Data(body.utf8)
        }
        XCTAssertEqual(asked.count, 1)
        XCTAssertTrue(asked[0].contains("state=all"))
        XCTAssertEqual(events.map(\.kind), [.opened, .merged, .closed])
        XCTAssertEqual(events.map(\.actor), ["alice", "bob", "dave"])
        XCTAssertEqual(Set(events.map(\.project)), ["acme/api"])
    }

    func testDaysGroupNewestFirst() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let at = { (s: String) in ISO8601DateFormatter().date(from: s)! }
        let events = PeerEvent.events(title: "t", url: "u", project: "acme/api", target: "dev", iid: 1, isGitHub: false, author: "a",
                                      created: at("2026-12-10T23:00:00Z"), merged: at("2026-12-11T01:00:00Z"), mergedBy: nil,
                                      closed: at("2026-12-11T01:00:00Z"), closedBy: nil, since: since)
        XCTAssertEqual(events.map(\.kind), [.opened, .merged], "a merged request is not also listed as closed")
        let days = PeerEvent.days(events, calendar: calendar)
        XCTAssertEqual(days.map { $0.events.map(\.kind) }, [[.merged], [.opened]])
    }
}
