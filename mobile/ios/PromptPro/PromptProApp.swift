import SwiftUI
import UniformTypeIdentifiers

@main
struct PromptProApp: App {
    @State private var library = Library()

    var body: some Scene {
        WindowGroup { ListScreen().environment(library).tint(Color(red: 0.55, green: 0.48, blue: 1)).preferredColorScheme(.dark) }
    }
}

struct ListScreen: View {
    @Environment(Library.self) private var library
    @Environment(\.scenePhase) private var phase
    @State private var search = ""
    @State private var choosing = false

    var body: some View {
        let shown = library.prompts.matching(search)
        NavigationStack {
            List {
                if let problem = library.problem {
                    Label(problem, systemImage: "exclamationmark.triangle").font(.callout).foregroundStyle(.orange)
                }
                ForEach(shown) { prompt in
                    NavigationLink(value: prompt) { Row(prompt: prompt) }
                }
            }
            .overlay { if shown.isEmpty { empty } }
            .navigationTitle("Prompts")
            .navigationDestination(for: Prompt.self) { PromptScreen(prompt: $0) }
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search prompts")
            .refreshable { await library.reload() }
            .toolbar {
                Button("Choose folder", systemImage: "folder") { choosing = true }
            }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.folder]) { result in
            if case .success(let url) = result { Task { await library.choose(url) } }
        }
        .onChange(of: phase, initial: true) { if phase == .active { Task { await library.reload() } } }
    }

    @ViewBuilder private var empty: some View {
        if library.folder == nil {
            ContentUnavailableView {
                Label("Your prompts, from your own folder", systemImage: "folder")
            } description: {
                Text("On your computer, turn on Prompts as files in PromptPro's Settings and pick a folder in iCloud Drive or another synced drive. Then choose the same folder here. This app only reads it.")
            } actions: {
                Button("Choose folder") { choosing = true }.buttonStyle(.borderedProminent)
                Button("Try sample prompts") { library.showSamples() }
            }
        } else if library.loading {
            ProgressView("Reading your prompts")
        } else if !search.isEmpty {
            ContentUnavailableView.search(text: search)
        } else if library.problem == nil {
            ContentUnavailableView("No prompts in this folder", systemImage: "doc.text",
                                   description: Text("Prompts are files that end in .md. Subfolders are not read."))
        }
    }
}

struct Row: View {
    let prompt: Prompt

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(prompt.title).font(.headline).lineLimit(2)
                if prompt.favorite {
                    Spacer()
                    Image(systemName: "star.fill").foregroundStyle(.yellow).imageScale(.small).accessibilityLabel("Favorite")
                }
            }
            HStack(spacing: 8) {
                if !prompt.category.isEmpty { Text(prompt.category) }
                if !prompt.blanks.isEmpty { Text(prompt.blanks.count == 1 ? "1 blank" : "\(prompt.blanks.count) blanks") }
            }
            .font(.caption).foregroundStyle(.secondary)
        }
        .padding(.vertical, 2)
    }
}
