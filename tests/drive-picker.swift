// Run with xcrun swiftc macos/Brain/Drive.swift tests/drive-picker.swift -o /tmp/kobo-picker-test
import Foundation
import CryptoKit

final class GoogleFixture: URLProtocol {
    static var requests = 0
    static var challenge = ""
    override class func canInit(with request:URLRequest) -> Bool { true }
    override class func canonicalRequest(for request:URLRequest) -> URLRequest { request }
    override func startLoading() {
        let url = request.url!
        let body:String
        if url.host == "oauth2.googleapis.com" {
            precondition(request.httpMethod == "POST")
            var payload = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open()
                var buf = [UInt8](repeating:0,count:1024)
                let n = stream.read(&buf,maxLength:buf.count)
                payload = Data(buf.prefix(n))
                stream.close()
            }
            let params = URLComponents(string:"?"+String(decoding:payload,as:UTF8.self))!.queryItems!
            precondition(!params.contains(where:{$0.name == "client_secret"}))
            let verifier = params.first(where:{$0.name == "code_verifier"})!.value!
            let digest = Data(SHA256.hash(data:Data(verifier.utf8))).base64EncodedString()
                .replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
            precondition(digest == Self.challenge)
            body = #"{"access_token":"fake-access"}"#
        } else {
            precondition(url.host == "www.googleapis.com" && request.httpMethod == "GET")
            precondition(request.value(forHTTPHeaderField:"Authorization") == "Bearer fake-access")
            precondition(url.path.hasPrefix("/drive/v3/files/selected"))
            if url.query?.contains("fields=") == true {
                body = url.path.hasSuffix("A") ? #"{"name":"Budget","mimeType":"application/vnd.google-apps.spreadsheet"}"# :
                    #"{"name":"Product","mimeType":"text/plain"}"#
            } else {
                precondition(url.path.hasSuffix("/export") ? url.query == "mimeType=text/csv" : url.query!.contains("alt=media"))
                body = "Fixture"
            }
        }
        Self.requests += 1
        client!.urlProtocol(self,didReceive:HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:nil)!,cacheStoragePolicy:.notAllowed)
        client!.urlProtocol(self,didLoad:Data(body.utf8))
        client!.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@main struct Test {
    static func main() {
        let settings = URLSessionConfiguration.ephemeral
        settings.protocolClasses = [GoogleFixture.self]
        var picker:DrivePicker!
        picker = DrivePicker(open:{ url in
            precondition(url.host == "accounts.google.com")
            let query = Dictionary(uniqueKeysWithValues:URLComponents(url:url,resolvingAgainstBaseURL:false)!.queryItems!.map{($0.name,$0.value!)})
            precondition(query["scope"] == "https://www.googleapis.com/auth/drive.file")
            precondition(query["trigger_onepick"] == "true" && query["allow_multiple"] == "true" && query["access_type"] == "online")
            precondition(query["code_challenge_method"] == "S256")
            GoogleFixture.challenge = query["code_challenge"]!
            let base = query["redirect_uri"]!
            precondition(base == DrivePicker.redirect && query["client_id"] == DrivePicker.client)
            let valid = URL(string:base+"?code=example&state="+query["state"]!+"&picked_file_ids=selectedA%2CselectedB%2CselectedA")!
            picker.receive(URL(string:base+"?code=bad&state=wrong&picked_file_ids=other")!)
            picker.receive(URL(string:valid.absoluteString+"&state=other")!)
            picker.receive(URL(string:valid.absoluteString.replacingOccurrences(of:"/oauthredirect",with:"/wrong"))!)
            precondition(GoogleFixture.requests == 0)
            picker.receive(valid)
            picker.receive(valid)
            return true
        },settings:settings)
        picker.start { result in
            let docs = result["files"] as? [[String:Any]]
            precondition(docs?.count == 2 && GoogleFixture.requests == 5)
            precondition(docs![0]["firstSheet"] as? Bool == true && docs![1]["body"] as? String == "Fixture")
            precondition(!String(describing:result).contains("fake-access"))
            print("PASS desktop Picker callback, state, PKCE, selected-only downloads, Sheets, plain text, duplicate IDs")
            exit(0)
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+12){ print("FAIL timeout"); exit(1) }
        RunLoop.main.run()
    }
}
