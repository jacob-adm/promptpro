import XCTest

/// Uses the app the way a person does, in the simulator, on a folder of sample prompts made here.
@MainActor
final class ScreenTests: XCTestCase {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Prompts-\(UUID().uuidString)")
    private let app = XCUIApplication()

    override func setUp() async throws {
        continueAfterFailure = false
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try put("reply.md", "---\nid: 1\ncategory: Writing\ncontext: c\nfavorite: true\n---\nWrite a reply to {{name}}. Tone: {{tone:Short|Friendly=Short}}.\n")
        try put("bug.md", "---\nid: 2\ncategory: Work\ncontext: c\nfavorite: false\n---\nExplain this error:\n{{clipboard}}\n")
        try put("plain.md", "Give me three titles for a talk about gardens.")
    }

    override func tearDown() async throws { try? FileManager.default.removeItem(at: folder) }

    private func put(_ name: String, _ text: String) throws {
        try text.write(to: folder.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }

    /// Starts the app as if this folder had been chosen before: the saved choice is given as a setting.
    private func open(chosen: Bool = true) throws {
        app.launchArguments = ["-folder", "none"]
        if chosen {
            let hex = try folder.bookmarkData().map { String(format: "%02x", $0) }.joined()
            app.launchArguments = ["-folder", "<\(hex)>"]
        }
        app.launch()
    }

    private func keep(_ name: String) {
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// A control that is there but painted in the colour behind it passes every other check.
    private func assertVisible(_ element: XCUIElement, _ name: String, line: UInt = #line) {
        guard let image = element.screenshot().image.cgImage else { return XCTFail("no picture of \(name)", line: line) }
        let side = 40
        var gray = [UInt8](repeating: 0, count: side * side)
        CGContext(data: &gray, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side, space: CGColorSpaceCreateDeviceGray(),
                  bitmapInfo: CGImageAlphaInfo.none.rawValue)?.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
        XCTAssertGreaterThan(Int(gray.max()!) - Int(gray.min()!), 60, "\(name) cannot be seen", line: line)
    }

    private func text(containing part: String) -> XCUIElement {
        app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func testWithoutAFolderTheAppSaysWhatToDo() throws {
        try open(chosen: false)
        XCTAssertTrue(app.staticTexts["Your prompts, from your own folder"].waitForExistence(timeout: 10))
        keep("1-start")
        for button in app.buttons.matching(identifier: "Choose folder").allElementsBoundByIndex { assertVisible(button, "Choose folder") }
        app.buttons["Choose folder"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: 10) || app.navigationBars.buttons["Open"].exists, "the folder picker opens")
    }

    func testSamplePrompts() throws {
        try open(chosen: false)
        let samples = app.buttons["Try sample prompts"]
        XCTAssertTrue(samples.waitForExistence(timeout: 10))
        assertVisible(samples, "Try sample prompts")
        samples.tap()
        text(containing: "Write a reply to").tap()
        XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5))
        keep("1-sample")
    }

    func testFindFillAndCopy() throws {
        try open()
        XCTAssertTrue(text(containing: "Write a reply").waitForExistence(timeout: 10))
        XCTAssertTrue(text(containing: "Explain this error").exists)
        keep("2-list")
        let search = app.searchFields.firstMatch
        search.tap()
        search.typeText("reply wri")
        XCTAssertTrue(text(containing: "Explain this error").waitForNonExistence(timeout: 5))
        text(containing: "Write a reply").tap()

        let copy = app.buttons["Copy"]
        XCTAssertTrue(copy.waitForExistence(timeout: 5))
        XCTAssertFalse(copy.isEnabled, "a blank is still empty")
        let name = app.textFields.firstMatch
        name.tap()
        name.typeText("Ada")
        app.buttons["Done"].tap()
        XCTAssertTrue(text(containing: "Write a reply to Ada. Tone: Short.").waitForExistence(timeout: 5))
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'tone'")).firstMatch.tap()
        app.buttons["Friendly"].tap()
        XCTAssertTrue(text(containing: "Write a reply to Ada. Tone: Friendly.").waitForExistence(timeout: 5))
        keep("3-filled")
        assertVisible(copy, "Copy")
        assertVisible(app.buttons["Share"], "Share")
        assertVisible(app.buttons.containing(NSPredicate(format: "label CONTAINS 'tone'")).firstMatch, "tone")
        copy.tap()
        XCTAssertTrue(app.buttons["Copied"].waitForExistence(timeout: 5))

        // Paste it into the other prompt with the app's own button: this shows what really was copied.
        app.navigationBars.buttons.firstMatch.tap()
        app.buttons.matching(NSPredicate(format: "label IN {'Clear text', 'close', 'Close', 'Cancel'}")).firstMatch.tap()
        XCTAssertTrue(text(containing: "Explain this error").waitForExistence(timeout: 5))
        text(containing: "Explain this error").tap()
        app.buttons["Paste"].firstMatch.tap()
        XCTAssertTrue(text(containing: "Explain this error:\nWrite a reply to Ada. Tone: Friendly.").waitForExistence(timeout: 5))
    }

    func testSecretAndClipboardText() throws {
        try open()
        XCTAssertTrue(text(containing: "Explain this error").waitForExistence(timeout: 10))
        text(containing: "Explain this error").tap()
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("password=hunter2")
        XCTAssertTrue(text(containing: "looks like it contains a secret").waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
        keep("4-secret")
        app.buttons["Share"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10) || app.buttons["Close"].exists, "the share sheet opens")
        keep("5-share")
    }
}
