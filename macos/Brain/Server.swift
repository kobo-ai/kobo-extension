import Foundation
import WebKit

// An observer carries only invalidations. Only a visible extension tab subscribes.
final class WorkspaceObservers {
    private let queue = DispatchQueue(label:"com.kobonow.workspace-events")
    private var clients = [UUID:FileHandle]()
    func add(_ file:FileHandle) {
        queue.async {
            let id = UUID()
            self.clients[id] = file
            file.readabilityHandler = { handle in
                handle.readabilityHandler = nil
                self.queue.async { self.clients[id] = nil }
            }
            try? IPC.write(file, Data("{}".utf8))
        }
    }
    func changed(_ revision:String) {
        queue.async {
            let data = try! JSONSerialization.data(withJSONObject:["revision":revision])
            for (id,client) in self.clients {
                do { try IPC.write(client,data) }
                catch { client.readabilityHandler = nil; self.clients[id] = nil }
            }
        }
    }
}

extension BrainApp {
    func listenForCaptures() throws {
        let listener = try IPC.connection(socketPath,listen:true)
        DispatchQueue.global(qos:.userInitiated).async {
            while true {
                let fd = accept(listener.fileDescriptor,nil,nil)
                if fd < 0 { if errno == EINTR { continue }; break }
                let client = FileHandle(fileDescriptor:fd,closeOnDealloc:true)
                do {
                    try IPC.check(fd)
                    let data = try IPC.read(client)
                    guard let request = try JSONSerialization.jsonObject(with:data) as? [String:Any],
                          let op = request["op"] as? String, ["catalog","save","open","watch","snapshot","edit","migrate","pickDrive"].contains(op) else { continue }
                    if op == "watch" { self.observers.add(client); continue }
                    DispatchQueue.main.async {
                        func reply(_ data:Data) {
                            DispatchQueue.global().async { try? IPC.write(client,data) }
                        }
                        guard self.ready else { reply(Data("{\"starting\":true}".utf8)); return }
                        if op == "pickDrive" {
                            guard self.driveClient == nil else {
                                reply(Data(#"{"error":"Finish the open Drive import first."}"#.utf8)); return
                            }
                            self.driveClient = client
                            let front = NSWorkspace.shared.frontmostApplication
                            self.driveOrigin = ["company.thebrowser.dia","company.thebrowser.Browser","com.google.Chrome"].contains(front?.bundleIdentifier ?? "") ? front : nil
                            client.readabilityHandler = { handle in
                                handle.readabilityHandler = nil
                                DispatchQueue.main.async {
                                    if self.driveClient === handle { self.drivePicker.cancel() }
                                }
                            }
                            self.drivePicker.start { result in
                                client.readabilityHandler = nil
                                self.driveClient = nil
                                if result["cancelled"] == nil { self.driveOrigin?.activate(options:[]) }
                                self.driveOrigin = nil
                                reply((try? JSONSerialization.data(withJSONObject:result)) ?? Data("{}".utf8))
                            }
                            return
                        }
                        if op == "open" { self.show() }
                        self.web.callAsyncJavaScript("return await window.macBrowser(request)",arguments:["request":request],in:nil,in:.page) { result in
                            guard case .success(let value) = result, let object = value as? [String:Any],
                                  let data = try? JSONSerialization.data(withJSONObject:object), data.count < (op == "snapshot" ? 64 * 1024 * 1024 : 1_048_576) else {
                                reply(Data("{\"error\":\"Check the Mac app and retry.\"}".utf8)); return
                            }
                            reply(data)
                        }
                    }
                } catch { continue }
            }
        }
    }
}
