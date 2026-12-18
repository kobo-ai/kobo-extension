import Foundation
import Darwin

// Chrome native messaging and the private Mac socket use the same framing.
enum IPC {
    enum Failure: Error { case invalid, unavailable }
    static let path = NSHomeDirectory() + "/Library/Application Support/KOBO Brain Beta/capture.sock"
    static func read(_ handle: FileHandle) throws -> Data {
        func exactly(_ count: Int) throws -> Data {
            var bytes = Data()
            while bytes.count < count {
                guard let part = try handle.read(upToCount: count - bytes.count), !part.isEmpty else { throw Failure.invalid }
                bytes.append(part)
            }
            return bytes
        }
        let length = try exactly(4).withUnsafeBytes { Int(UInt32(littleEndian:$0.loadUnaligned(as:UInt32.self))) }
        guard length > 0, length <= 64 * 1024 * 1024 else { throw Failure.invalid }
        return try exactly(length)
    }
    static func write(_ handle: FileHandle, _ data: Data) throws {
        var length = UInt32(data.count).littleEndian
        try handle.write(contentsOf:withUnsafeBytes(of:&length) { Data($0) })
        try handle.write(contentsOf:data)
    }
    static func connection(_ path: String, listen server: Bool = false) throws -> FileHandle {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8) + [UInt8(0)]
        guard bytes.count <= MemoryLayout.size(ofValue:address.sun_path) else { throw Failure.invalid }
        withUnsafeMutableBytes(of:&address.sun_path) { $0.copyBytes(from:bytes) }
        let length = socklen_t(MemoryLayout<sockaddr_un>.size)
        address.sun_len = UInt8(length)
        let fd = socket(AF_UNIX,SOCK_STREAM,0)
        guard fd >= 0 else { throw Failure.unavailable }
        let handle = FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        if server { unlink(path) } // app holds the exclusive store lock
        let result = withUnsafePointer(to:&address) { ptr in
            ptr.withMemoryRebound(to:sockaddr.self,capacity:1) {
                server ? Darwin.bind(fd,$0,length) : Darwin.connect(fd,$0,length)
            }
        }
        guard result == 0 else { throw Failure.unavailable }
        if server {
            guard chmod(path,0o600) == 0, Darwin.listen(fd,8) == 0 else { throw Failure.unavailable }
        } else { try check(fd) }
        return handle
    }
    static func check(_ fd:Int32) throws {
        var uid:uid_t = 0, gid:gid_t = 0
        var timeout = timeval(tv_sec:15,tv_usec:0)
        var one:Int32 = 1
        guard getpeereid(fd,&uid,&gid) == 0, uid == getuid(),
              setsockopt(fd,SOL_SOCKET,SO_NOSIGPIPE,&one,4) == 0,
              setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size)) == 0,
              setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size)) == 0
        else { throw Failure.invalid }
    }
}
