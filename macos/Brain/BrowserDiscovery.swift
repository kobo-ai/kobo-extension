import Foundation
import CryptoKit

// A directory is only a hint. Never use discovery results as pairing credentials.
enum BrowserDiscovery {
    static let browsers = [
        (name:"Dia", bundle:"company.thebrowser.dia", root:"Dia/User Data"),
        (name:"Arc", bundle:"company.thebrowser.Browser", root:"Arc/User Data"),
        (name:"Chrome", bundle:"com.google.Chrome", root:"Google/Chrome")
    ]

    // Chromium assigns an unpacked extension without a manifest key an ID
    // derived from its absolute path. Don't open any of these paths.
    static func unpackedID(_ path:String) -> String {
        let digest = SHA256.hash(data:Data(path.utf8))
        return String(decoding:digest.prefix(16).flatMap { [97 + ($0 >> 4), 97 + ($0 & 15)] }, as:UTF8.self)
    }

    static func detect(home:URL, registeredID:String?) -> [String] {
        let support = home.appendingPathComponent("Library/Application Support")
        var ids = Set(["eamjipemflfmonagngmociefkigoaajl"]) // Drive pilot
        if let id = registeredID, id.range(of:"^[a-p]{32}$",options:.regularExpression) != nil { ids.insert(id) }
        for base in ["Applications", "Downloads", "Documents", "Desktop", ""] {
            for folder in ["KOBO Brain Preview", "kobo-extension", "kobo-brain-extension", "kobo-extension/extension", "KOBO Brain", "KOBO"] {
                ids.insert(unpackedID(home.appendingPathComponent(base,isDirectory:true).appendingPathComponent(folder,isDirectory:true).path))
            }
        }
        let fm = FileManager.default
        return browsers.compactMap { browser in
            let root = support.appendingPathComponent(browser.root)
            guard let entries = try? fm.contentsOfDirectory(atPath:root.path) else { return nil }
            for entry in entries where entry == "Default" || entry.range(of:"^Profile [0-9]+$",options:.regularExpression) != nil {
                let storage = root.appendingPathComponent(entry).appendingPathComponent("Local Extension Settings")
                // Check only known KOBO directory names. Don't list extensions,
                // read profile preferences, or open any extension databases.
                for id in ids {
                    var directory: ObjCBool = false
                    if fm.fileExists(atPath:storage.appendingPathComponent(id).path,isDirectory:&directory), directory.boolValue {
                        return browser.name
                    }
                }
            }
            return nil
        }
    }
}
