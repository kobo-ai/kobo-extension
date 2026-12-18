import AppKit
import CryptoKit
import PDFKit

// Google's desktop Picker returns the selected IDs along with a one-use code.
// Only document data crosses the native bridge. No refresh token or cloud backend.
final class DrivePicker {
    typealias Object = [String:Any]
    // Public Apple client identifier. The authorization code is bound to this import's verifier.
    static let client = "499263059904-icneok7iklhtmdum0hi62qpskekp3vpk.apps.googleusercontent.com"
    static let redirect = "com.googleusercontent.apps.499263059904-icneok7iklhtmdum0hi62qpskekp3vpk:/oauthredirect"
    private var pending: (state:String, verifier:String)?
    private var task: Task<Void,Never>?
    private var reply: ((Object)->Void)?
    private var expiry: DispatchWorkItem?
    private let open: (URL)->Bool
    private let session: URLSession
    private static let scope = "https://www.googleapis.com/auth/drive.file"
    private static let types = [
        "application/vnd.google-apps.document":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.google-apps.presentation":"text/plain",
        "application/vnd.google-apps.spreadsheet":"text/csv",
        "text/plain":"", "text/markdown":"", "text/csv":"", "application/pdf":"",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document":""
    ]
    private final class Direct: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                        newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void) { completionHandler(nil) }
    }
    init(open:@escaping(URL)->Bool = { NSWorkspace.shared.open($0) }, settings:URLSessionConfiguration = .ephemeral) {
        self.open = open
        settings.httpCookieStorage = nil
        settings.urlCache = nil
        settings.timeoutIntervalForResource = 35
        session = URLSession(configuration:settings,delegate:Direct(),delegateQueue:nil)
    }
    deinit { session.invalidateAndCancel() }
    private func finish(_ result:Object) {
        expiry?.cancel(); expiry = nil
        pending = nil
        task?.cancel(); task = nil
        let callback = reply
        reply = nil
        callback?(result)
    }
    func cancel() { finish(["cancelled":true]) }
    private static func base64url(_ data:Data) -> String {
        data.base64EncodedString().replacingOccurrences(of:"+",with:"-")
            .replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
    }

    func start(_ callback:@escaping(Object)->Void) {
        guard reply == nil else { callback(["error":"Finish the open Drive import first."]); return }
        reply = callback
        let state = UUID().uuidString
        let verifier = Self.base64url(SymmetricKey(size:.bits256).withUnsafeBytes { Data($0) })
        let challenge = Self.base64url(Data(SHA256.hash(data:Data(verifier.utf8))))
        pending = (state,verifier)
        var url = URLComponents(string:"https://accounts.google.com/o/oauth2/v2/auth")!
        url.queryItems = ["client_id":Self.client,"redirect_uri":Self.redirect,"response_type":"code","state":state,
            "scope":Self.scope,"access_type":"online","prompt":"consent","trigger_onepick":"true",
            "allow_multiple":"true","mimetypes":Self.types.keys.sorted().joined(separator:","),
            "code_challenge":challenge,"code_challenge_method":"S256"].map { URLQueryItem(name:$0.key,value:$0.value) }
        let timer = DispatchWorkItem { [weak self] in self?.finish(["error":"Drive import timed out. Try again."]) }
        expiry = timer
        DispatchQueue.main.asyncAfter(deadline:.now()+300,execute:timer)
        if !open(url.url!) { finish(["error":"Could not open your browser."]) }
    }

    func receive(_ url:URL) {
        guard let pending, url.absoluteString.hasPrefix(Self.redirect+"?"), url.absoluteString.utf8.count <= 16384,
              let items = URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems else { return }
        var query = [String:String]()
        for item in items {
            guard query[item.name] == nil else { return }
            query[item.name] = item.value ?? ""
        }
        guard query["state"] == pending.state else { return }
        self.pending = nil
        guard query["error"] == nil else {
            if query["error"] == "access_denied" { cancel() }
            else { finish(["error":"Google couldn’t authorize this import. Use an invited Google account."]) }
            return
        }
        guard let code = query["code"], !code.isEmpty, let picked = query["picked_file_ids"], !picked.isEmpty else {
            cancel(); return
        }
        let ids = picked.components(separatedBy:",")
        guard ids.count <= 25, ids.allSatisfy({ $0.range(of:"^[A-Za-z0-9_-]{1,200}$",options:.regularExpression) != nil }) else {
            finish(["error":"Choose up to 25 individual Drive files."]); return
        }
        let fields = ["code":code,"client_id":Self.client,"code_verifier":pending.verifier,
                      "grant_type":"authorization_code","redirect_uri":Self.redirect]
        task = Task { @MainActor in
            do {
                let files = try await self.download(ids,fields)
                if !Task.isCancelled { self.finish(["files":files]) }
            } catch {
                if !Task.isCancelled { self.finish(["error":"Couldn’t read Drive. Check your connection and sign in again."]) }
            }
        }
    }

    private func fetch(_ request:URLRequest, limit:Int) async throws -> Data {
        let (bytes,response) = try await session.bytes(for:request)
        guard (response as? HTTPURLResponse)?.statusCode == 200, response.expectedContentLength <= limit else {
            throw URLError(.badServerResponse)
        }
        var result = Data()
        for try await byte in bytes {
            guard result.count < limit else { throw URLError(.dataLengthExceedsMaximum) }
            result.append(byte)
        }
        return result
    }
    private func download(_ ids:[String],_ fields:[String:String]) async throws -> [Object] {
        var request = URLRequest(url:URL(string:"https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded",forHTTPHeaderField:"Content-Type")
        var form = URLComponents()
        form.queryItems = fields.map { URLQueryItem(name:$0.key,value:$0.value) }
        request.httpBody = Data(form.percentEncodedQuery!.replacingOccurrences(of:"+",with:"%2B").utf8)
        let data = try await fetch(request,limit:64_000)
        guard let json = try JSONSerialization.jsonObject(with:data) as? Object,
              let token = json["access_token"] as? String else { throw URLError(.userAuthenticationRequired) }
        var rows = [Object](), remaining = 16_000_000, seen = Set<String>()
        for id in ids where seen.insert(id).inserted {
            try Task.checkCancellation()
            var row:Object = ["id":id,"name":"File \(rows.count+1)"]
            let base = "https://www.googleapis.com/drive/v3/files/"+id
            func get(_ suffix:String,_ limit:Int) async throws -> Data {
                var req = URLRequest(url:URL(string:base+suffix)!)
                req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
                return try await fetch(req,limit:limit)
            }
            do {
                let info = try await get("?supportsAllDrives=true&fields=name,mimeType,modifiedTime,trashed",64000)
                guard let file = try JSONSerialization.jsonObject(with:info) as? Object, let name = file["name"] as? String,
                      let mime = file["mimeType"] as? String, file["trashed"] as? Bool != true else { throw URLError(.fileDoesNotExist) }
                row["name"] = name
                row["modified"] = file["modifiedTime"] as? String
                guard let export = Self.types[mime] else { row["error"] = "Unsupported format"; rows.append(row); continue }
                let body = try await get(export.isEmpty ? "?alt=media&supportsAllDrives=true" : "/export?mimeType="+export,min(5_000_000,remaining))
                remaining -= body.count
                if (export.isEmpty ? mime : export).hasSuffix("wordprocessingml.document") {
                    row["docx"] = body.base64EncodedString()
                } else if mime == "application/pdf" {
                    guard let pdf = PDFDocument(data:body), !pdf.isLocked, pdf.pageCount <= 200 else { throw URLError(.cannotDecodeContentData) }
                    var text = ""
                    for i in 0..<pdf.pageCount where text.count <= 60000 { text += (pdf.page(at:i)?.string ?? "")+"\n" }
                    row["body"] = String(text.prefix(60001))
                } else {
                    row["body"] = String(data:body,encoding:.utf8)
                    row["firstSheet"] = export == "text/csv"
                }
            } catch { row["error"] = "Unavailable or too large. Try a smaller file or batch." }
            rows.append(row)
        }
        return rows
    }
}
