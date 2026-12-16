import XCTest
@testable import Ship

final class FilePatchesTests: XCTestCase {
    func testParsesOneObjectPerLine() {
        let text = """
        {"filename":"Sources/api.ts","patch":"@@ -1 +1 @@\\n-old\\n+new"}
        {"filename":"Sources/db.ts","patch":"@@ -2 +2 @@\\n-gone\\n+here"}
        """
        let patches = FilePatches.github(text)
        XCTAssertEqual(patches.count, 2)
        XCTAssertEqual(patches["Sources/api.ts"], "@@ -1 +1 @@\n-old\n+new")
        XCTAssertEqual(patches["Sources/db.ts"], "@@ -2 +2 @@\n-gone\n+here")
    }

    func testSkipsLinesWithoutAPatch() {
        let text = """
        {"filename":"logo.png"}
        not json
        {"filename":"Sources/api.ts","patch":"@@ -1 +1 @@"}
        """
        XCTAssertEqual(FilePatches.github(text), ["Sources/api.ts": "@@ -1 +1 @@"])
    }
}
