import Foundation

@main struct Host {
    static func observe(_ socket:FileHandle) throws {
        // A tab closing its native port closes stdin. Release the app socket too.
        var timeout = timeval(tv_sec:0,tv_usec:0)
        setsockopt(socket.fileDescriptor,SOL_SOCKET,SO_RCVTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size))
        FileHandle.standardInput.readabilityHandler = { _ in exit(0) }
        while true { try IPC.write(.standardOutput,IPC.read(socket)) }
    }
    static func startApp(_ path:String) throws -> FileHandle {
        let executable = URL(fileURLWithPath:CommandLine.arguments[0])
        let app = executable.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        guard app.pathExtension == "app" else { throw IPC.Failure.invalid }

        // Two tabs may wake KOBO together. A second "open" would be a Dock-style
        // reopen and raise the window. Serialize only until the socket is ready.
        let lock = try FileHandle(forReadingFrom:executable)
        guard flock(lock.fileDescriptor,LOCK_EX) == 0 else { throw IPC.Failure.unavailable }
        defer { try? lock.close() }
        if let socket = try? IPC.connection(path) { return socket }
        let launch = Process()
        launch.executableURL = URL(fileURLWithPath:"/usr/bin/open")
        launch.arguments = ["-g",app.path,"--args","--browser-background"]
        launch.standardOutput = FileHandle.nullDevice
        launch.standardInput = FileHandle.nullDevice
        try launch.run()
        for _ in 0..<70 {
            Thread.sleep(forTimeInterval:0.1)
            if let socket = try? IPC.connection(path) { return socket }
            if !launch.isRunning && launch.terminationStatus != 0 { break }
        }
        throw IPC.Failure.unavailable
    }
    // Chrome limits each native reply to 1 MiB.
    static func chunked(_ response:Data) throws -> Data {
        guard response.count > 900_000 else { return response }
        for start in stride(from:0,to:response.count,by:600_000) {
            let part = response[start..<min(start+600_000,response.count)]
            let frame = try JSONSerialization.data(withJSONObject:["chunk":part.base64EncodedString()])
            try IPC.write(.standardOutput,frame)
        }
        return Data("{\"end\":true}".utf8)
    }

    static func forward() throws -> Data {
        let request = try IPC.read(.standardInput)
        let op = (try JSONSerialization.jsonObject(with:request) as? [String:Any])?["op"] as? String
        let testPath = ProcessInfo.processInfo.environment["KOBO_TEST_SOCKET"]
        let path = testPath ?? IPC.path
        var client = try? IPC.connection(path)
        if testPath == nil, client == nil {
            client = try startApp(path)
        }
        for _ in 0..<70 {
            if let socket = client {
                try IPC.write(socket,request)
                if op == "watch" { try observe(socket) }
                if op == "pickDrive" {
                    // The user may spend several minutes selecting files in Google.
                    var timeout = timeval(tv_sec:315,tv_usec:0)
                    setsockopt(socket.fileDescriptor,SOL_SOCKET,SO_RCVTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size))
                    FileHandle.standardInput.readabilityHandler = { _ in exit(0) }
                }
                let response = try IPC.read(socket)
                if op == "pickDrive" && response != Data(#"{"starting":true}"#.utf8) { return try chunked(response) }
                if op == "snapshot" { return try chunked(response) }
                if response != Data("{\"starting\":true}".utf8) { return response }
            }
            Thread.sleep(forTimeInterval:0.1)
            client = try? IPC.connection(path)
        }
        throw IPC.Failure.unavailable
    }
    static func main() {
        let reply = (try? forward()) ?? Data("{\"error\":\"Open KOBO Brain on your Mac and retry.\"}".utf8)
        try? IPC.write(.standardOutput,reply)
    }
}
