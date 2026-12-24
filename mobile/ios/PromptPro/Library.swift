import Foundation
import Observation

/// The prompts in the folder the person chose. The folder is only read: nothing here writes, moves or deletes a file.
@MainActor @Observable
final class Library {
    private(set) var prompts: [Prompt] = []
    private(set) var folder: URL?
    private(set) var loading = false
    /// What to tell the person: no access, or files that could not be read.
    private(set) var problem: String?

    private static let key = "folder"
    private let settings: UserDefaults

    init(settings: UserDefaults = .standard) {
        self.settings = settings
        guard let saved = settings.data(forKey: Self.key) else { return }
        var stale = false
        folder = try? URL(resolvingBookmarkData: saved, bookmarkDataIsStale: &stale)
        if folder == nil { problem = "The folder you chose is gone or was moved. Choose it again." }
        else if stale, let folder { remember(folder) }
    }

    func choose(_ url: URL) async {
        remember(url)
        folder = url
        prompts = []
        await reload()
    }

    /// Three prompts to try the app with before there is a folder. They are not kept.
    func showSamples() {
        prompts = (try? Engine.read([
            .init(name: "reply.md", content: "---\ncategory: Sample\n---\nWrite a reply to {{name}} about {{subject}}. Keep it {{tone:short|friendly|formal=friendly}}."),
            .init(name: "explain.md", content: "---\ncategory: Sample\n---\nExplain this in plain words, then list what I should do next:\n\n{{clipboard}}"),
            .init(name: "plan.md", content: "---\ncategory: Sample\n---\nPlan my week from {{date}}. My three goals are {{goals}}."),
        ])) ?? []
        problem = nil
    }

    func reload() async {
        guard let folder, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let found = try await Task.detached(priority: .userInitiated) { try Self.scan(folder) }.value
            prompts = found.prompts
            problem = found.unread.isEmpty ? nil
                : "Not read: \(found.unread.joined(separator: ", ")). If the files are still in the cloud, connect to the internet and pull down to try again."
        } catch {
            problem = error.localizedDescription
        }
    }

    private func remember(_ url: URL) {
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        if let saved = try? url.bookmarkData() { settings.set(saved, forKey: Self.key) }
    }

    /// Reads the folder's own .md files, as the desktop app does: not hidden files and not subfolders.
    nonisolated static func scan(_ folder: URL) throws -> (prompts: [Prompt], unread: [String]) {
        let open = folder.startAccessingSecurityScopedResource()
        defer { if open { folder.stopAccessingSecurityScopedResource() } }
        var files: [Engine.File] = [], unread: [String] = []
        for url in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) {
            var url = url
            // A file that is still in the cloud can be listed as ".name.md.icloud".
            if url.pathExtension == "icloud", url.lastPathComponent.hasPrefix(".") {
                url = folder.appendingPathComponent(String(url.deletingPathExtension().lastPathComponent.dropFirst()))
            }
            guard url.pathExtension == "md", !url.lastPathComponent.hasPrefix(".") else { continue }
            // Reading through the coordinator makes the cloud drive download the file first.
            var failure: NSError?, content: String?
            NSFileCoordinator().coordinate(readingItemAt: url, options: .withoutChanges, error: &failure) {
                content = try? String(contentsOf: $0, encoding: .utf8)
            }
            if let content { files.append(.init(name: url.lastPathComponent, content: content)) } else { unread.append(url.lastPathComponent) }
        }
        let prompts = try Engine.read(files).filter { !$0.title.isEmpty }.sorted {
            $0.favorite != $1.favorite ? $0.favorite : $0.title.localizedStandardCompare($1.title) == .orderedAscending
        }
        return (prompts, unread.sorted())
    }
}

extension [Prompt] {
    /// The prompts that hold every word of the search, in the title, text or category.
    func matching(_ search: String) -> [Prompt] {
        let words = search.split(whereSeparator: \.isWhitespace)
        return words.isEmpty ? self : filter { p in
            words.allSatisfy { p.text.localizedStandardContains($0) || p.category.localizedStandardContains($0) }
        }
    }
}
