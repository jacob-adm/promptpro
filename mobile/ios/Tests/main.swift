// Checks of the app's own logic, run on the Mac by mobile/test.sh with the same engine and the same source files.
import Foundation

var failed = 0
@MainActor func check(_ name: String, _ ok: Bool, _ seen: Any = "") {
    print(ok ? "ok   \(name)" : "FAIL \(name)  \(seen)")
    if !ok { failed += 1 }
}

let files = FileManager.default
let folder = files.temporaryDirectory.appendingPathComponent("promptpro-\(UUID().uuidString)")
try files.createDirectory(at: folder.appendingPathComponent("sub"), withIntermediateDirectories: true)
defer { try? files.removeItem(at: folder) }
func put(_ name: String, _ text: String) throws { try text.write(to: folder.appendingPathComponent(name), atomically: true, encoding: .utf8) }
try put("zebra.md", "---\nid: z\ncategory: Work\ncontext: c\nfavorite: true\n---\nZebra report for {{team}}\n")
try put("apple.md", "---\nid: a\ncategory: Rules\ncontext: c\nfavorite: false\n---\nBe brief.\n")
try put("Ünï code.md", "Übersetze {{text}} nach {{language:Deutsch|English=Deutsch}} 🙂")
try put("mail.md", "{{include:Rules}} Answer this mail: {{clipboard}}")
try put("empty.md", "")
try put("notes.txt", "not a prompt")
try put(".hidden.md", "hidden")
try put("sub/inner.md", "in a subfolder")
try put(".cloud.md.icloud", "placeholder")
try Data([0xff, 0xfe, 0x00, 0xd8]).write(to: folder.appendingPathComponent("broken.md"))

@MainActor func snapshot() throws -> [String: String] {
    var all: [String: String] = [:]
    for name in try files.subpathsOfDirectory(atPath: folder.path) {
        let path = folder.appendingPathComponent(name).path, facts = try files.attributesOfItem(atPath: path)
        all[name] = "\(facts[.modificationDate]!) \(facts[.size]!) \(facts[.systemFileNumber]!)"
    }
    return all
}
let before = try snapshot()

let found = try Library.scan(folder)
check("lists the folder's prompts, favorites first", found.prompts.map(\.title) == ["Zebra report for {{team}}", "{{include:Rules}} Answer this mail: {{clipboard}}", "Be brief.", "Übersetze {{text}} nach {{language:Deutsch|English=Deutsch}} 🙂"], found.prompts.map(\.title))
check("names files it could not read, also one still in the cloud", found.unread == ["broken.md", "cloud.md"], found.unread)

let all = found.prompts
check("search finds every word, in text or category", all.matching("work ZEBRA").map(\.id) == ["z"] && all.matching("ubersetze").count == 1 && all.matching("nothing here").isEmpty && all.matching(" ").count == 4)

let german = all.first { $0.file.hasSuffix("code.md") }!
check("knows blanks, their choices and defaults", german.blanks.map(\.name) == ["text", "language"] && german.blanks[1].options == ["Deutsch", "English"] && german.blanks[1].default == "Deutsch")
check("fills blanks with any character", try Engine.fill(german, values: ["text": "naïve \"q\" \\ 👩‍👩‍👧\nzwei"], clipboard: "", all: all).text == "Übersetze naïve \"q\" \\ 👩‍👩‍👧\nzwei nach Deutsch 🙂")
let mail = all.first { $0.usesClipboard }!
check("uses the clipboard text and an included prompt", try Engine.fill(mail, values: [:], clipboard: "Hi Ada", all: all).text == "Be brief. Answer this mail: Hi Ada")
check("names a secret", try Engine.fill(mail, values: [:], clipboard: "password=hunter2", all: all).secrets.count == 1)

let settings = UserDefaults(suiteName: "promptpro-test-\(UUID().uuidString)")!
let library = Library(settings: settings)
check("starts without a folder", library.folder == nil && library.problem == nil)
library.showSamples()
check("shows sample prompts, all usable, and keeps no choice", library.prompts.count == 3 && library.folder == nil && library.prompts.allSatisfy { $0.category == "Sample" }
    && Library(settings: settings).prompts.isEmpty && library.prompts.flatMap(\.blanks).map(\.name).sorted() == ["goals", "name", "subject", "tone"], library.prompts)
await library.choose(folder)
check("reads the chosen folder and says what is missing", library.prompts.count == 4 && library.problem?.contains("broken.md") == true, library.problem ?? "")
let again = Library(settings: settings)
await again.reload()
check("remembers the folder after a restart", again.folder?.resolvingSymlinksInPath().path == folder.resolvingSymlinksInPath().path && again.prompts.count == 4, again.folder ?? "none")

check("changed no file", try snapshot() == before)
try files.removeItem(at: folder)
await again.reload()
check("keeps the last list and says so when the folder is gone", again.problem != nil && again.prompts.count == 4)
print(failed == 0 ? "=== ALL PASSED" : "=== \(failed) FAILED")
exit(failed == 0 ? 0 : 1)
