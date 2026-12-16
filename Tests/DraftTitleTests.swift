import XCTest
@testable import Ship

final class DraftTitleTests: XCTestCase {
    func testRemovesColonPrefixes() {
        XCTAssertEqual(DraftTitle.ready("Draft: Export tales"), "Export tales")
        XCTAssertEqual(DraftTitle.ready("WIP: Export tales"), "Export tales")
        XCTAssertEqual(DraftTitle.ready("draft:Export tales"), "Export tales")
    }

    func testRemovesBracketPrefixes() {
        XCTAssertEqual(DraftTitle.ready("[Draft] Export tales"), "Export tales")
        XCTAssertEqual(DraftTitle.ready("(WIP) Export tales"), "Export tales")
        XCTAssertEqual(DraftTitle.ready("[draft]: Export tales"), "Export tales")
    }

    func testLeavesTitlesWithoutADraftMarker() {
        XCTAssertEqual(DraftTitle.ready("Drafting the export flow"), "Drafting the export flow")
        XCTAssertEqual(DraftTitle.ready("feat: draft export"), "feat: draft export")
        XCTAssertEqual(DraftTitle.ready("Export tales"), "Export tales")
    }

    func testDraftsCannotShip() {
        XCTAssertFalse(mr(status: "Draft").canShip)
        XCTAssertFalse(mr(status: "Conflict").canShip)
        XCTAssertTrue(mr(status: "Ready").canShip)
    }

    private func mr(status: String) -> OpenMR {
        OpenMR(id: "gl1", iid: 1, title: "Export tales", web_url: "https://gitlab.com/acme/api/-/merge_requests/1",
               author: "sam", project: "acme/api", target: "dev", source: "feature/export",
               isGitHub: false, statusText: status, tone: .muted)
    }
}
