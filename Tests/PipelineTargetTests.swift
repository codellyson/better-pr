import XCTest
@testable import Ship

final class PipelineTargetTests: XCTestCase {
    private func parse(_ body: String) throws -> Run {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("20261022-182840.log")
        try body.write(to: url, atomically: true, encoding: .utf8)
        return try XCTUnwrap(RunLog.parse(url))
    }

    func testFailedRequestPipelineTargetsTheRequest() throws {
        let run = try parse("""
        [18:28:41] shipping acme/api !6641: feat: export
        [18:28:42] route: dev -> prd
        [18:29:06] FAILED: !6641 pipeline failed
        """)
        XCTAssertTrue(run.stoppedOnFailedPipeline)
        XCTAssertEqual(run.pipelineTarget, .request(6641))
    }

    func testManualJobOnProdBranchTargetsTheAwaitedCommit() throws {
        let run = try parse("""
        [18:28:41] shipping acme/api !6641: feat: export
        [18:28:42] route: dev -> prd
        [18:29:06] merged into dev
        [18:29:07] waiting for dev pipeline at abc123
        [18:41:34] dev pipeline: success
        [18:41:38] dev -> prd is !6642
        [18:42:25] merged into prd
        [18:42:26] waiting for prd pipeline at def456
        [18:42:30] FAILED: prd pipeline needs manual action (acme/api)
        """)
        XCTAssertEqual(run.promoIID, "6642")
        XCTAssertTrue(run.stoppedOnManualJob)
        XCTAssertEqual(run.pipelineTarget, .branch("prd", sha: "def456"))
    }

    func testFailedPromotionRequestTargetsThePromotion() throws {
        let run = try parse("""
        [18:28:41] shipping acme/api !6641: feat: export
        [18:28:42] route: dev -> prd
        [18:29:06] merged into dev
        [18:41:34] dev pipeline: success
        [18:41:38] dev -> prd is !6642
        [18:41:50] FAILED: !6642 pipeline failed
        """)
        XCTAssertEqual(run.pipelineTarget, .request(6642))
    }
}
