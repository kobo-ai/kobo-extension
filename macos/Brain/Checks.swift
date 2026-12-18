import Foundation
import WebKit

extension BrainApp {
    // Only --self-test uses this endpoint. The app always creates a temporary
    // workspace in that mode, with an ephemeral WebKit data store.
    func check(_ args:[String:Any], _ reply:@escaping(Any?,String?)->Void) throws {
        switch args["phase"] as? String {
        case "browser":
            let process = Process(), input = Pipe(), output = Pipe()
            let data = try JSONSerialization.data(withJSONObject:args["request"]!)
            process.executableURL = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("KOBOHost")
            process.environment = ["KOBO_TEST_SOCKET":socketPath]
            process.standardInput = input
            process.standardOutput = output
            try process.run()
            DispatchQueue.global().async {
                do {
                    try IPC.write(input.fileHandleForWriting,data)
                    let result = try JSONSerialization.jsonObject(with:IPC.read(output.fileHandleForReading))
                    DispatchQueue.main.async { reply(result,nil) }
                } catch { DispatchQueue.main.async { reply(nil,"Native capture test failed") } }
            }
        case "backup":
            guard CommandLine.arguments.count == 3 else { reply("",nil); return }
            let url = URL(fileURLWithPath:CommandLine.arguments[2])
            guard url.pathExtension.lowercased() == "zip" else { throw Problem("Expected a backup ZIP.") }
            reply(try Data(contentsOf:url).base64EncodedString(),nil)
        case "connector":
            let json = try JSONSerialization.jsonObject(with:Data(contentsOf:store.connector)) as? [String:Any]
            guard (json?["deals"] as? [Any])?.count == 1, json?["files"] is [Any] else { throw Problem("Claude scope") }
            reply(true,nil)
        case "reload":
            guard !fm.fileExists(atPath:store.connector.path) else { throw Problem("Disconnect") }
            checks += 1
            reply(true,nil)
            DispatchQueue.main.async { self.web.reload() }
        case "phase": reply(checks,nil)
        case "latest":
            let files = try fm.contentsOfDirectory(atPath:store.backups.path).sorted()
            guard let last = files.last, files.count == 10 else { throw Problem("Backup rotation") }
            reply(try Data(contentsOf:store.backups.appendingPathComponent(last)).base64EncodedString(),nil)
        case "finish":
            print("PASS", args["result"] ?? "")
            unlink(socketPath)
            store.discardTest()
            exit(0)
        default: throw Problem("Unknown test")
        }
    }
}

#if CAPTURE_TEST
extension BrainApp {
    func checkPairing(_ event:[String:String]) {
        guard test && CommandLine.arguments.contains("--pair") else { return }
        guard event["state"] == "confirm" else { print(event["state"] ?? "unknown"); fflush(stdout); return }
        web.evaluateJavaScript("document.querySelector('.pair-code').textContent") { value,_ in
            print(value as? String ?? "missing")
            fflush(stdout)
            DispatchQueue.global().async {
                guard readLine() == "approve" else { return }
                DispatchQueue.main.async {
                    self.web.evaluateJavaScript("document.querySelector('.kobo-pair .primary').click()")
                }
            }
        }
    }
}
#endif
