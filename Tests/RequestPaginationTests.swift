import XCTest
@testable import Ship

final class RequestPaginationTests: XCTestCase {
    func testGitLabLoadsPagesBeyondOneHundred() async throws {
        func request(_ id: Int) -> [String: Any] {
            ["id": id, "iid": id, "title": "Request \(id)", "web_url": "https://gitlab.com/acme/api/-/merge_requests/\(id)",
             "draft": false, "has_conflicts": false, "detailed_merge_status": "mergeable",
             "target_branch": "dev", "source_branch": "feature-\(id)", "author": ["username": "alice"],
             "references": ["full": "acme/api!\(id)"]]
        }
        let first = try JSONSerialization.data(withJSONObject: (1...100).map(request))
        let second = try JSONSerialization.data(withJSONObject: [request(101)])
        let result = try await GitLab.openMRs(groups: ["acme/backend"]) { _, args in
            XCTAssertTrue(args.last?.contains("groups/acme%2Fbackend/") ?? false)
            XCTAssertFalse(args.last?.contains("updated_after") ?? true)
            XCTAssertFalse(args.last?.contains("target_branch") ?? true)
            return args.last?.contains("page=2") == true ? second : first
        }
        XCTAssertEqual(result.count, 101)
        XCTAssertEqual(result.last?.iid, 101)
    }

    func testGitHubLoadsNextCursor() async throws {
        func response(_ number: Int, next: Bool) throws -> Data {
            let request: [String: Any] = [
                "number": number, "title": "Request \(number)", "url": "https://github.com/acme/api/pull/\(number)",
                "isDraft": false, "baseRefName": "dev", "headRefName": "feature-\(number)",
                "mergeStateStatus": "CLEAN", "author": ["login": "alice"],
                "repository": ["nameWithOwner": "acme/api"], "commits": ["nodes": []]
            ]
            let cursor: Any = next ? "next" : NSNull()
            return try JSONSerialization.data(withJSONObject: ["data": ["search": [
                "nodes": [request], "pageInfo": ["hasNextPage": next, "endCursor": cursor]
            ]]])
        }
        let first = try response(1, next: true)
        let second = try response(2, next: false)
        let result = try await GitHub.openPRs(owners: ["acme"]) { _, args in
            args.last?.contains("after: \"next\"") == true ? second : first
        }
        XCTAssertEqual(result.map(\.iid), [1, 2])
    }
}
