import Foundation

struct Blank: Codable, Hashable, Identifiable {
    var name: String
    var `default`: String?
    var options: [String]
    var id: String { name }
}

struct Prompt: Codable, Hashable, Identifiable {
    var id: String
    var file: String
    var title: String
    var category: String
    var favorite: Bool
    var usesClipboard: Bool
    var blanks: [Blank]
    var text: String
}

struct Filled: Decodable, Equatable {
    var text = ""
    var badDates: [String] = []
    var files: [String] = []
    var secrets: [String] = []
}

/// The desktop app's own rules for prompt files and blanks, compiled for the phone.
enum Engine {
    struct Failure: LocalizedError, Decodable {
        var error: String
        var errorDescription: String? { error }
    }

    struct File: Encodable { var name, content: String }

    static func read(_ files: [File]) throws -> [Prompt] {
        struct Request: Encodable { var call = "read"; var files: [File] }
        struct Answer: Decodable { var prompts: [Prompt] }
        return try ask(Request(files: files), Answer.self).prompts
    }

    static func fill(_ prompt: Prompt, values: [String: String], clipboard: String, all: [Prompt]) throws -> Filled {
        struct Included: Encodable { var id, category, text: String }
        struct Request: Encodable {
            var call = "fill"
            var text: String
            var values: [String: String]
            var clipboard: String
            var prompts: [Included]
        }
        return try ask(Request(text: prompt.text, values: values, clipboard: clipboard,
                               prompts: all.map { Included(id: $0.id, category: $0.category, text: $0.text) }), Filled.self)
    }

    private static func ask<Answer: Decodable>(_ request: some Encodable, _: Answer.Type) throws -> Answer {
        let json = String(decoding: try JSONEncoder().encode(request), as: UTF8.self)
        guard let raw = json.withCString({ promptpro_call($0) }) else { throw Failure(error: "No answer") }
        defer { promptpro_free(raw) }
        let data = Data(String(cString: raw).utf8)
        if let failure = try? JSONDecoder().decode(Failure.self, from: data) { throw failure }
        return try JSONDecoder().decode(Answer.self, from: data)
    }
}
