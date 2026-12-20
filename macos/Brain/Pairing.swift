import Foundation
import Network

// A short-lived loopback rendezvous. Only a browser-supplied extension origin
// and a comparison code cross HTTP. Workspace data always uses native messaging.
final class BrowserPairing {
    static let address = "127.0.0.1:49723"
    private var listener: NWListener?
    private var pending: (connection:NWConnection, origin:String, code:String)?
    private var expiry: DispatchWorkItem?
    private let manifest: URL
    private let host: URL
    private let emit: ([String:String]) -> Void

    init(directory:URL, host:URL, emit:@escaping ([String:String])->Void) {
        manifest = directory.appendingPathComponent("com.kobonow.brain.json")
        self.host = host
        self.emit = emit
    }

    var registeredID: String? {
        guard let data = try? Data(contentsOf:manifest),
              let info = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              info["name"] as? String == "com.kobonow.brain", info["path"] as? String == host.path,
              let origins = info["allowed_origins"] as? [String], origins.count == 1,
              origins[0].range(of:"^chrome-extension://[a-p]{32}/$",options:.regularExpression) != nil else { return nil }
        return String(origins[0].dropFirst("chrome-extension://".count).dropLast())
    }

    var waiting: Bool { listener != nil && pending == nil }

    func start() throws {
        stop()
        guard !host.path.hasPrefix("/Volumes/"), !host.path.contains("/AppTranslocation/"),
              FileManager.default.isExecutableFile(atPath:host.path) else {
            throw Problem("Move KOBO Brain to Applications and open it there first.")
        }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:49723)
        let service = try NWListener(using:params)
        listener = service
        service.stateUpdateHandler = { [weak self,weak service] state in
            guard let self, let service, self.listener === service else { return }
            switch state {
            case .ready: self.emit(["state":"waiting"])
            case .failed, .waiting: self.stop(); self.emit(["state":"failed"])
            default: break
            }
        }
        service.newConnectionHandler = { [weak self,weak service] connection in
            guard let self, let service, self.listener === service, self.pending == nil else {
                connection.cancel(); return
            }
            connection.start(queue:.main)
            self.receive(connection,service,Data())
            DispatchQueue.main.asyncAfter(deadline:.now()+4) { [weak self,weak connection] in
                if let connection, self?.pending?.connection !== connection { connection.cancel() }
            }
        }
        let timer = DispatchWorkItem { [weak self] in
            self?.stop()
            self?.emit(["state":"expired"])
        }
        expiry = timer
        DispatchQueue.main.asyncAfter(deadline:.now()+120,execute:timer)
        service.start(queue:.main)
    }

    static func parse(_ header:String) -> (String,String)? {
        let lines = header.components(separatedBy:"\r\n")
        guard let first = lines.first,
              first.range(of:"^POST /kobo/pair/[0-9]{6} HTTP/1[.]1$",options:.regularExpression) != nil else { return nil }
        var values = [String:String]()
        for line in lines.dropFirst() where !line.isEmpty {
            let pair = line.split(separator:":",maxSplits:1,omittingEmptySubsequences:false)
            guard pair.count == 2 else { return nil }
            let key = pair[0].lowercased()
            guard values[key] == nil else { return nil }
            values[key] = pair[1].trimmingCharacters(in:.whitespaces)
        }
        guard values["host"] == address, values["content-length"] == "0",
              values["transfer-encoding"] == nil, let origin = values["origin"],
              origin.range(of:"^chrome-extension://[a-p]{32}$",options:.regularExpression) != nil else { return nil }
        return (origin,String(first.dropFirst("POST /kobo/pair/".count).prefix(6)))
    }

    private func receive(_ connection:NWConnection,_ service:NWListener,_ buffer:Data) {
        connection.receive(minimumIncompleteLength:1,maximumLength:8192) { [weak self] bytes,_,done,error in
            guard let self, self.listener === service, self.pending == nil,
                  let bytes, error == nil, !done, buffer.count+bytes.count <= 8192 else { connection.cancel(); return }
            let data = buffer + bytes
            guard data.range(of:Data("\r\n\r\n".utf8)) != nil else { self.receive(connection,service,data); return }
            guard let request = String(data:data,encoding:.utf8), request.hasSuffix("\r\n\r\n"),
                  let (origin,code) = Self.parse(request) else { connection.cancel(); return }
            self.pending = (connection,origin,code)
            let current = (try? Data(contentsOf:self.manifest)).flatMap { try? JSONSerialization.jsonObject(with:$0) as? [String:Any] }
            let replacing = current != nil && current?["allowed_origins"] as? [String] != [origin+"/"]
            self.emit(["state":"confirm","code":code,"replace":replacing ? "yes":"no"])
            // Discard the prompt if the browser closed or cancelled before approval.
            connection.receive(minimumIncompleteLength:1,maximumLength:1) { [weak self] _,_,_,_ in
                guard let self, self.pending?.connection === connection else { return }
                self.stop()
                self.emit(["state":"expired"])
            }
        }
    }

    func approve(_ code:String) throws {
        guard let request = pending, request.code == code else { throw Problem("Connection expired. Try again.") }
        let fm = FileManager.default
        if fm.fileExists(atPath:manifest.path) {
            guard let data = try? Data(contentsOf:manifest),
                  let old = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                  old["name"] as? String == "com.kobonow.brain" else { throw Problem("Check the existing KOBO registration.") }
        }
        let record:[String:Any] = ["name":"com.kobonow.brain","description":"KOBO Brain workspace",
            "type":"stdio","path":host.path,"allowed_origins":[request.origin+"/"]]
        let data = try JSONSerialization.data(withJSONObject:record,options:.sortedKeys)
        try fm.createDirectory(at:manifest.deletingLastPathComponent(),withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        try data.write(to:manifest,options:.atomic)
        try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:manifest.path)
        stop(success:true)
    }

    func stop(success:Bool = false) {
        expiry?.cancel()
        expiry = nil
        listener?.cancel()
        listener = nil
        guard let request = pending else { return }
        pending = nil
        let result = success ? "ok" : "cancelled"
        let reply = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: \(request.origin)\r\nCache-Control: no-store\r\nContent-Length: \(result.utf8.count)\r\nConnection: close\r\n\r\n\(result)"
        request.connection.send(content:Data(reply.utf8),completion:.contentProcessed { _ in request.connection.cancel() })
    }
}
