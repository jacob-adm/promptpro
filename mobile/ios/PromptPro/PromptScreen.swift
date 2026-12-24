import SwiftUI
import UIKit

/// One prompt: fill in its blanks, see exactly what will be copied, then copy or share it.
struct PromptScreen: View {
    let prompt: Prompt
    @Environment(Library.self) private var library
    @State private var values: [String: String] = [:]
    @State private var clipboard = ""
    @State private var copied = false
    @FocusState private var focus: String?

    private var missing: [String] {
        prompt.blanks.filter { $0.default == nil && (values[$0.name] ?? "").isEmpty }.map(\.name)
    }

    var body: some View {
        let result = Result { try Engine.fill(prompt, values: values.filter { !$0.value.isEmpty }, clipboard: clipboard, all: library.prompts) }
        let filled = (try? result.get()) ?? Filled()
        let ready = missing.isEmpty && filled.badDates.isEmpty && !filled.text.isEmpty
        Form {
            if !prompt.blanks.isEmpty {
                Section("Fill in") { ForEach(prompt.blanks) { field($0) } }
            }
            if prompt.usesClipboard {
                Section("Clipboard text") {
                    TextField("Text this prompt works on", text: $clipboard, axis: .vertical).lineLimit(1...8).focused($focus, equals: "\u{0}clipboard")
                    PasteButton(payloadType: String.self) { texts in Task { @MainActor in clipboard = texts.first ?? "" } }
                }
            }
            Section {
                if case .failure(let error) = result { Text(error.localizedDescription).foregroundStyle(.red) }
                Text(filled.text).font(.callout.monospaced()).textSelection(.enabled)
            } header: { Text("What gets copied") } footer: { notes(filled) }
        }
        .navigationTitle(prompt.title).navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { focus = nil } } }
        .safeAreaInset(edge: .bottom) { actions(filled.text, ready: ready) }
        .sensoryFeedback(.success, trigger: copied) { _, now in now }
    }

    @ViewBuilder private func field(_ blank: Blank) -> some View {
        let value = Binding(get: { values[blank.name] ?? "" }, set: { values[blank.name] = $0; copied = false })
        if blank.options.isEmpty {
            LabeledContent(blank.name) {
                TextField(blank.default ?? "Needed", text: value, axis: .vertical)
                    .lineLimit(1...6).multilineTextAlignment(.trailing).focused($focus, equals: blank.name)
            }
        } else {
            Picker(blank.name, selection: Binding(get: { values[blank.name] ?? blank.default ?? "" }, set: { value.wrappedValue = $0 })) {
                if blank.default == nil { Text("Choose").tag("") }
                ForEach(blank.options, id: \.self) { Text($0).tag($0) }
            }
        }
    }

    @ViewBuilder private func notes(_ filled: Filled) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if !missing.isEmpty { Text("Still to fill in: \(missing.joined(separator: ", "))") }
            if !filled.badDates.isEmpty { Text("A date format does not exist: \(filled.badDates.joined(separator: ", ")). Correct it on your computer.") }
            if !filled.files.isEmpty { Text("Files this prompt uses on your computer are not read here: \(filled.files.joined(separator: ", "))") }
            if !filled.secrets.isEmpty {
                Label("This text looks like it contains a secret: \(filled.secrets.joined(separator: ", "))", systemImage: "exclamationmark.shield").foregroundStyle(.orange)
            }
        }
    }

    private func actions(_ text: String, ready: Bool) -> some View {
        HStack(spacing: 12) {
            Button {
                UIPasteboard.general.string = text
                copied = true
                focus = nil
            } label: {
                Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            ShareLink(item: text) { Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity) }
                .buttonStyle(.bordered)
        }
        .controlSize(.large).disabled(!ready).padding().background(.bar)
        .onChange(of: text) { copied = false }
    }
}
