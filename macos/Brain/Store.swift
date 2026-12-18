import Foundation
import CryptoKit

struct Problem: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

// The browser routes connected captures through the app. This store has one
// writer, a revision check for stale windows and portable, rotating ZIP snapshots.
final class Store {
    private let root: URL
    private let fm = FileManager.default
    private var lockFD: Int32 = -1
    var backups: URL { root.appendingPathComponent("Backups", isDirectory: true) }
    var workspace: URL { root.appendingPathComponent("Workspace.json") }
    var connector: URL { root.appendingPathComponent("Claude/kobo-workspace.json") }

    init(test: Bool) throws {
        root = test ? fm.temporaryDirectory.appendingPathComponent("KOBO-check-" + UUID().uuidString) :
            try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("KOBO Brain Beta", isDirectory: true)
        for folder in [root, backups, connector.deletingLastPathComponent()] {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions:0o700])
        }
        lockFD = open(root.appendingPathComponent(".lock").path, O_CREAT | O_RDWR, 0o600)
        guard lockFD >= 0, flock(lockFD, LOCK_EX | LOCK_NB) == 0 else {
            throw Problem("The Mac workspace is in use. Close the other copy of KOBO first.")
        }
    }
    deinit { if lockFD >= 0 { close(lockFD) } }

    func read() throws -> String {
        if !fm.fileExists(atPath:workspace.path) { return "{}" }
        let bytes = try Data(contentsOf: workspace)
        guard let json = String(data:bytes,encoding:.utf8),
              (try? JSONSerialization.jsonObject(with:bytes)) is [String:Any] else {
            throw Problem("The workspace could not be read. Your ZIP backups are in Library/Application Support/KOBO Brain Beta/Backups.")
        }
        return json
    }
    func revision(_ json:String) -> String {
        Data(SHA256.hash(data:Data(json.utf8))).base64EncodedString()
    }
    func commit(_ json:String, expected:String, archive:String) throws -> String {
        guard revision(try read()) == expected else { throw Problem("Workspace changed. Reopen KOBO before saving.") }
        let bytes = Data(json.utf8)
        guard (try JSONSerialization.jsonObject(with:bytes)) is [String:Any] else { throw Problem("Invalid workspace.") }
        if !archive.isEmpty {
            guard let zip = Data(base64Encoded:archive), zip.starts(with:[80,75,3,4]) else { throw Problem("Backup failed.") }
            let time = Int(Date().timeIntervalSince1970 * 1_000_000)
            let file = backups.appendingPathComponent("KOBO-\(time)-\(UUID().uuidString.prefix(8)).zip")
            try zip.write(to:file,options:.atomic)
        }
        try bytes.write(to:workspace,options:.atomic)
        if !archive.isEmpty, let names = try? fm.contentsOfDirectory(atPath:backups.path) {
            let snapshots = names.filter { $0.range(of:"^KOBO-[0-9]{16}-[A-F0-9]{8}\\.zip$",options:.regularExpression) != nil }.sorted()
            for name in snapshots.dropLast(10) { try? fm.removeItem(at:backups.appendingPathComponent(name)) }
        }
        return revision(json)
    }
    func publish(_ json:String) throws {
        let bytes = Data(json.utf8)
        guard let obj = try JSONSerialization.jsonObject(with:bytes) as? [String:Any],
              obj["format"] as? String == "kobo-workspace-v1" else { throw Problem("Invalid connector data.") }
        try bytes.write(to:connector,options:.atomic)
    }
    func disconnect() throws {
        if fm.fileExists(atPath:connector.path) { try fm.removeItem(at:connector) }
    }
    func discardTest() {
        guard root.deletingLastPathComponent().path == fm.temporaryDirectory.path,
              root.lastPathComponent.hasPrefix("KOBO-check-") else { return }
        try? fm.removeItem(at:root)
    }
}
