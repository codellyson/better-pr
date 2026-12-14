import XCTest
@testable import Ship

final class RunLogTests: XCTestCase {
    private func write(_ body: String) throws -> URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("20261022-182840.log")
        try body.write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    func testLiveRunWithRiders() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [18:28:41] shipping acme/api !6641: feat(staff): add order export
        [18:29:06] merged into dev
        [18:41:34] dev pipeline: success
        [18:41:38] dev -> prd is !6642
        [18:41:39] also going to prd (2 commits):
          alice: fix(auth): session timeout
          alice: feat(search): filters
        [18:42:25] merged into prd
        [18:55:00] prd pipeline: success
        [18:55:01] LIVE: feat(staff): add order export
        """)))
        XCTAssertEqual(run.iid, "6641")
        XCTAssertEqual(run.repo, "api")
        XCTAssertEqual(run.outcome, .live)
        XCTAssertEqual(run.current, .live)
        XCTAssertEqual(run.riders.count, 2)
        XCTAssertEqual(run.split(.devCI), 748)
    }

    func testStartingLineIdentifiesActiveRequestBeforeMetadataLoads() throws {
        let url = try write("[18:28:41] starting github.com/acme/web #12\n")
        try String(getpid()).write(to: url.appendingPathExtension("pid"), atomically: true, encoding: .utf8)
        let run = try XCTUnwrap(RunLog.parse(url))
        XCTAssertTrue(run.isRunning)
        XCTAssertEqual(run.project, "github.com/acme/web")
        XCTAssertEqual(run.iid, "12")
        XCTAssertEqual(run.webURL?.absoluteString, "https://github.com/acme/web/pull/12")
    }

    @MainActor func testRunsStartedInSameSecondKeepSeparateLogs() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        for (pid, title) in [(100, "first"), (101, "second")] {
            let url = directory.appendingPathComponent("20261022-182840-\(pid).log")
            try "[18:28:40] shipping acme/api !\(pid): \(title)\n[18:28:41] on dev\n"
                .write(to: url, atomically: true, encoding: .utf8)
        }
        let runs = RunLog.loadAll(in: directory)
        XCTAssertEqual(runs.count, 2)
        XCTAssertEqual(Set(runs.map(\.title)), ["first", "second"])
    }

    func testFailedRunStopsAtCurrentStation() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [18:28:41] shipping g/repo !1: t
        [18:29:06] merged into dev
        [18:35:00] FAILED: dev pipeline failed (g/repo)
        """)))
        XCTAssertEqual(run.outcome, .stopped("dev pipeline failed (g/repo)"))
        XCTAssertEqual(run.current, .devCI)
    }

    func testManualPipelineDoesNotCountAsPassed() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [18:28:41] shipping g/repo !1: t
        [18:29:06] merged into dev
        [18:35:00] dev pipeline: manual
        [18:35:01] FAILED: dev pipeline needs manual action (g/repo)
        """)))
        XCTAssertNil(run.done[.devCI])
        XCTAssertFalse(run.finishedOK)
        XCTAssertEqual(run.current, .devCI)
    }

    func testDeadProcessAfterDevIsDevOnly() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [18:28:41] shipping g/repo !1: t
        [18:29:06] merged into dev
        [18:30:00] dev pipeline: success
        """)))
        XCTAssertEqual(run.outcome, .onDev)
    }

    func testGitHubPromotionToMain() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [10:00:00] shipping github.com/acme-org/web #12: feat: x
        [10:01:00] merged into dev
        [10:03:00] dev pipeline: success
        [10:03:05] dev -> main is #13
        [10:04:00] merged into main
        [10:06:00] main pipeline: running
        """)))
        XCTAssertTrue(run.isGitHub)
        XCTAssertEqual(run.repo, "web")
        XCTAssertEqual(run.prodBranch, "main")
        XCTAssertEqual(run.webURL?.absoluteString, "https://github.com/acme-org/web/pull/12")
        XCTAssertNotNil(run.done[.prd])
        XCTAssertNil(run.done[.prdCI])
    }

    func testDirectMergeSkipsDevStations() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [10:00:00] shipping github.com/acme-org/docs #38: docs
        [10:01:00] merged into master
        [10:01:10] master pipeline: success
        [10:01:11] LIVE: docs
        """)))
        XCTAssertEqual(run.outcome, .live)
        XCTAssertEqual(run.prodBranch, "master")
        XCTAssertNotNil(run.done[.devCI])
    }

    func testMergeIntoDevEndsOnDev() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [10:00:00] shipping g/repo !1: t
        [10:01:00] merged into dev
        [10:03:00] dev pipeline: success
        [10:03:01] on dev
        """)))
        XCTAssertEqual(run.outcome, .onDev)
        XCTAssertEqual(run.statusLabel, "Done · Merged into dev")
    }

    func testMergedRunKeepsCIVisibleUntilVerified() throws {
        let url = try write("""
        [10:00:00] shipping g/repo !1: t
        [10:01:00] merged into dev
        [10:01:01] dev pipeline: running
        """)
        try String(getpid()).write(to: url.appendingPathExtension("pid"), atomically: true, encoding: .utf8)
        let running = try XCTUnwrap(RunLog.parse(url))
        XCTAssertEqual(running.statusLabel, "Merged into dev · checking CI")
        XCTAssertFalse(running.finishedOK)

        try FileManager.default.removeItem(at: url.appendingPathExtension("pid"))
        let interrupted = try XCTUnwrap(RunLog.parse(url))
        XCTAssertEqual(interrupted.statusLabel, "Merged into dev · CI not confirmed")
        XCTAssertFalse(interrupted.finishedOK)
    }

    func testPromotionStartsAtProd() throws {
        let run = try XCTUnwrap(RunLog.parse(write("""
        [10:00:00] shipping g/repo !9: Promote dev -> prd
        [10:00:00] promoting dev
        [10:00:01] dev -> prd is !9
        [10:01:00] merged into prd
        """)))
        XCTAssertEqual(run.current, .prdCI)
        XCTAssertEqual(run.prodBranch, "prd")
    }

    func testRouteLimitsStations() throws {
        let dev = try XCTUnwrap(RunLog.parse(write("""
        [10:00:00] shipping g/repo !1: t
        [10:00:00] route: dev
        [10:01:00] merged into dev
        [10:03:00] dev pipeline: success
        [10:03:00] on dev
        """)))
        XCTAssertEqual(dev.stations, [.mr, .dev, .devCI])
        XCTAssertTrue(dev.finishedOK)
        XCTAssertEqual(dev.resultLabel, "Merged into dev")

        let failedStart = try XCTUnwrap(RunLog.parse(write("error connecting to api.github.com\n")))
        XCTAssertEqual(failedStart.stopReason, "error connecting to api.github.com")
    }

    @MainActor func testLogCacheRefreshesChangedFilesAndRemovesDeletedFiles() throws {
        let url = try write("""
        [10:00:00] shipping g/repo !1: t
        [10:01:00] merged into dev
        [10:02:00] on dev
        """)
        let directory = url.deletingLastPathComponent()
        defer { try? FileManager.default.removeItem(at: directory) }
        XCTAssertEqual(RunLog.loadAll(in: directory).first?.outcome, .onDev)

        try """
        [10:00:00] shipping g/repo !1: t
        [10:01:00] merged into dev
        [10:02:00] FAILED: check failed
        """.write(to: url, atomically: true, encoding: .utf8)
        XCTAssertEqual(RunLog.loadAll(in: directory).first?.stopReason, "check failed")

        try FileManager.default.removeItem(at: url)
        XCTAssertTrue(RunLog.loadAll(in: directory).isEmpty)
    }
}
