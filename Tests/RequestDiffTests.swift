import XCTest
@testable import Ship

final class RequestDiffTests: XCTestCase {
    func testGitLabComparisonShowsPatchAndFlagsIncompleteDiff() throws {
        let data = Data(#"""
        {
          "commits": [{"id":"a"}],
          "compare_timeout": true,
          "web_url": "https://gitlab.com/acme/app/-/compare/main...feature",
          "diffs": [{
            "new_path": "Sources/App.swift",
            "old_path": "Sources/App.swift",
            "new_file": false,
            "deleted_file": false,
            "renamed_file": false,
            "diff": "@@ -1 +1 @@\n-old\n+new\n"
          }]
        }
        """#.utf8)

        let diff = try RequestDiff.gitlab(data)
        XCTAssertEqual(diff.files.count, 1)
        XCTAssertEqual(diff.files[0].path, "Sources/App.swift")
        XCTAssertEqual(diff.files[0].additions, 1)
        XCTAssertEqual(diff.files[0].deletions, 1)
        XCTAssertEqual(diff.aheadCommits, 1)
        XCTAssertTrue(diff.incomplete)
    }

    func testGitHubComparisonShowsFileCountsAndBinaryFallback() throws {
        let data = Data(#"""
        {
          "ahead_by": 2,
          "html_url": "https://github.com/acme/app/compare/main...feature",
          "files": [
            {"filename":"Sources/App.swift","status":"modified","additions":3,"deletions":1,"patch":"@@ -1 +1 @@\n-old\n+new"},
            {"filename":"Assets/icon.png","status":"added","additions":0,"deletions":0}
          ]
        }
        """#.utf8)

        let diff = try RequestDiff.github(data)
        XCTAssertEqual(diff.files.count, 2)
        XCTAssertEqual(diff.additions, 3)
        XCTAssertEqual(diff.deletions, 1)
        XCTAssertEqual(diff.aheadCommits, 2)
        XCTAssertNil(diff.files[1].patch)
        XCTAssertFalse(diff.incomplete)
    }
}
