import AppKit
import WebKit
import Carbon.HIToolbox
import UniformTypeIdentifiers

let test = CommandLine.arguments.dropFirst().first == "--self-test"
// Only the native messaging host passes this flag. Keep the menu bar and
// workspace alive without activating the app until a user asks to see it.
var backgroundLaunch = CommandLine.arguments.contains("--browser-background")
var pendingAlert: String?
let fm = FileManager.default
let resources = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory:true)
let appVersion = Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as! String

func showError(_ text: String) {
    if test { fputs("FAIL \(text)\n", stderr); exit(1) }
    if backgroundLaunch { pendingAlert = text; return }
    let alert = NSAlert()
    alert.messageText = "KOBO Brain"
    alert.informativeText = text
    alert.runModal()
}

final class BrainApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    var store: Store!
    var web: WKWebView!
    var window: NSWindow!
    var status: NSStatusItem?
    var shortcut: EventHotKeyRef?
    var localKeys: Any?
    var ready = false
    var deferred: [String:String]?
    var checks = 0
    let observers = WorkspaceObservers()
    private var pairingBrowser: NSRunningApplication?
    let drivePicker = DrivePicker()
    var driveClient: FileHandle?
    var driveOrigin: NSRunningApplication?
    lazy var pairing = BrowserPairing(
        directory:test ? store.workspace.deletingLastPathComponent().appendingPathComponent("NativeMessagingHosts") :
            fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Google/Chrome/NativeMessagingHosts"),
        host:Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("KOBOHost")
    ) { [weak self] event in
        guard let self, self.ready else { return }
        if event["state"] == "confirm" {
            let front = NSWorkspace.shared.frontmostApplication
            self.pairingBrowser = ["company.thebrowser.dia","company.thebrowser.Browser","com.google.Chrome"].contains(front?.bundleIdentifier ?? "") ? front : nil
            self.show()
        }
        self.web.callAsyncJavaScript("window.koboPairEvent?.(event)", arguments:["event":event],in:nil,in:.page,completionHandler:nil)
        #if CAPTURE_TEST
        self.checkPairing(event)
        #endif
    }
    let socketPath = test ? "/tmp/kobo-" + UUID().uuidString + ".sock" : IPC.path

    func applicationDidFinishLaunching(_ notification: Notification) {
        do { store = try Store(test:test) }
        catch { showError(error.localizedDescription); NSApp.terminate(nil); return }
        #if CAPTURE_TEST
        precondition(test)
        print(socketPath)
        print(store.workspace.path)
        fflush(stdout)
        #endif
        let config = WKWebViewConfiguration()
        if test { config.websiteDataStore = .nonPersistent() }
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"kobo")
        let errors = """
        for (const type of ['error','unhandledrejection']) addEventListener(type, e => {
          const message = e.message || e.reason?.message || String(e.reason);
          window.webkit.messageHandlers.kobo.postMessage({op:'fault',text:message.slice(0,320),line:e.lineno||0}).catch(()=>{});
        });
        """
        config.userContentController.addUserScript(WKUserScript(source:errors,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        web = WKWebView(frame:NSRect(x:0,y:0,width:1250,height:800),configuration:config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect:web.frame,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title = "KOBO Brain"
        window.delegate = self
        window.contentView = web
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width:800,height:550)
        window.center()
        if !test {
            window.setFrameAutosaveName("KOBOBrainMain")
            NSApp.servicesProvider = self
            registerShortcut()
            menus()
            if !backgroundLaunch { show() }
        } else {
            DispatchQueue.main.asyncAfter(deadline:.now()+45) { showError("Timed out waiting for WebKit") }
        }
        do { try listenForCaptures() } catch { showError("Browser capture is unavailable. Restart KOBO Brain.") }
        loadBrain()
    }

    private func loadBrain() {
        ready = false
        web.loadFileURL(resources.appendingPathComponent("brain.html"),allowingReadAccessTo:resources)
    }
    func show() {
        guard !test, let window else { return }
        if backgroundLaunch {
            backgroundLaunch = false
            NSApp.setActivationPolicy(.regular)
        }
        NSApp.activate(ignoringOtherApps:true)
        window.makeKeyAndOrderFront(nil)
        if let text = pendingAlert {
            pendingAlert = nil
            DispatchQueue.main.async { showError(text) }
        }
    }
    func windowWillClose(_ notification:Notification) {
        pairing.stop()
        if driveClient == nil { drivePicker.cancel() }
        pairingBrowser = nil
        web.evaluateJavaScript("document.querySelector('dialog.kobo-pair[open]')?.close()")
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool) -> Bool { show(); return true }
    func applicationWillTerminate(_ notification:Notification) {
        if store != nil { unlink(socketPath) }
        if let shortcut { UnregisterEventHotKey(shortcut) }
        if let localKeys { NSEvent.removeMonitor(localKeys) }
    }
    func application(_ application:NSApplication,open urls:[URL]) {
        if urls.count == 1, let url = urls.first, !url.isFileURL {
            drivePicker.receive(url)
            return
        }
        guard urls.count == 1, let url = urls.first, url.isFileURL,
              ["kobo","zip"].contains(url.pathExtension.lowercased()) else {
            showError("Open one .kobo file or KOBO backup ZIP at a time."); return
        }
        do {
            let resource = try url.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey])
            let limit = url.pathExtension.lowercased() == "kobo" ? 2_000_000 : 100_000_000
            guard resource.isRegularFile == true, let size = resource.fileSize, size <= limit else {
                throw Problem("This file is too large or could not be opened.")
            }
            send(["kind":"open","name":url.lastPathComponent,"data":try Data(contentsOf:url).base64EncodedString()])
        } catch { showError(error.localizedDescription) }
    }
    func send(_ payload:[String:String]) {
        show()
        guard ready else { deferred = payload; return }
        web.callAsyncJavaScript("return await window.macAction(payload)",arguments:["payload":payload],in:nil,in:.page) { result in
            switch result {
            case .success(let value):
                if value as? String == "brain" {
                    self.deferred = payload
                    self.loadBrain()
                }
            case .failure(let error):
                showError((error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? "Close the open dialog or finish your edit, then try again.")
            }
        }
    }

    @objc func captureSelection(_ pb:NSPasteboard,userData:String?,error:AutoreleasingUnsafeMutablePointer<NSString>) {
        guard let text = pb.string(forType:.string), !text.isEmpty, text.utf16.count <= 4000 else {
            error.pointee = "Select up to 4,000 characters." ; return
        }
        send(["kind":"capture","text":text])
    }
    @objc func capture() { send(["kind":"capture"]) }
    @objc func choose() {
        show()
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.zip,UTType(filenameExtension:"kobo") ?? .json]
        panel.prompt = "Open"
        panel.beginSheetModal(for:window) { response in
            if response == .OK { self.application(NSApp,open:panel.urls) }
        }
    }
    @objc func command(_ item:NSMenuItem) {
        guard let op = item.representedObject as? String else { return }
        switch op {
        case "show": show()
        case "backups": NSWorkspace.shared.open(store.backups)
        default: send(["kind":op])
        }
    }
    func registerShortcut() {
        // Events delivered directly to this application may bypass the system hot key.
        localKeys = NSEvent.addLocalMonitorForEvents(matching:.keyDown) { [weak self] event in
            let flags = event.modifierFlags.intersection([.command,.control,.option,.shift])
            guard flags == [.control,.option], event.keyCode == kVK_ANSI_N else { return event }
            if !event.isARepeat { self?.capture() }
            return nil
        }
        var spec = EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
        let handler: EventHandlerUPP = { _,_,pointer in
            guard let pointer else { return OSStatus(eventNotHandledErr) }
            let app = Unmanaged<BrainApp>.fromOpaque(pointer).takeUnretainedValue()
            DispatchQueue.main.async { app.capture() }
            return noErr
        }
        guard InstallEventHandler(GetApplicationEventTarget(),handler,1,&spec,Unmanaged.passUnretained(self).toOpaque(),nil) == noErr else { return }
        let id = EventHotKeyID(signature:0x4b4f424f,id:1)
        RegisterEventHotKey(UInt32(kVK_ANSI_N),UInt32(controlKey | optionKey),id,GetApplicationEventTarget(),0,&shortcut)
    }
    func menus() {
        let bar = NSMenu()
        func menu(_ title:String) -> NSMenu {
            let m = NSMenu(title:title)
            let item = NSMenuItem()
            item.submenu = m
            bar.addItem(item)
            return m
        }
        func add(_ m:NSMenu,_ title:String,_ op:String,_ key:String = "") {
            let item = m.addItem(withTitle:title,action:#selector(command(_:)),keyEquivalent:key)
            item.representedObject = op
            item.target = self
        }
        let app = menu("KOBO Brain")
        app.addItem(withTitle:"About KOBO Brain",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        add(app,"Settings…","settings",",")
        app.addItem(.separator())
        let services = NSMenu()
        app.addItem(withTitle:"Services",action:nil,keyEquivalent:"").submenu = services
        NSApp.servicesMenu = services
        app.addItem(withTitle:"Hide KOBO Brain",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"Quit KOBO Brain",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let file = menu("File")
        add(file,"Quick Capture","capture","n")
        file.addItem(withTitle:"Open Branch or Backup…",action:#selector(choose),keyEquivalent:"o").target = self
        add(file,"Export Backup…","export","e")
        add(file,"Show Automatic Backups","backups")
        file.addItem(.separator())
        file.addItem(withTitle:"Close Window",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        let edit = menu("Edit")
        for (name,key,selector) in [("Undo","z","undo:"),("Redo","Z","redo:"),("Cut","x","cut:"),("Copy","c","copy:"),("Paste","v","paste:"),("Select All","a","selectAll:")] {
            edit.addItem(withTitle:name,action:Selector(selector),keyEquivalent:key)
        }
        add(edit,"Find in Brain","search","f")
        let view = menu("View")
        add(view,"Brain","brain","1"); add(view,"Wiki","wiki","2"); add(view,"Deals","deals","3")
        NSApp.mainMenu = bar
        let tray = NSMenu()
        add(tray,"Open KOBO Brain","show")
        add(tray,shortcut == nil ? "Quick Capture" : "Quick Capture     ⌃⌥N","capture")
        add(tray,"Deals","deals")
        tray.addItem(.separator())
        tray.addItem(withTitle:"Quit KOBO Brain",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        status = NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
        let icon = NSImage(systemSymbolName:"brain",accessibilityDescription:"KOBO Brain")
        status?.button?.image = icon
        status?.button?.toolTip = "KOBO Brain"
        status?.menu = tray
    }

    private func trusted(_ url:URL?) -> Bool {
        guard let url, url.isFileURL, ["brain.html","share.html"].contains(url.lastPathComponent) else { return false }
        return url.standardizedFileURL.path == resources.appendingPathComponent(url.lastPathComponent).standardizedFileURL.path
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
        let url = action.request.url
        if trusted(url), action.targetFrame?.isMainFrame == true { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        if let url, ["https","http","mailto"].contains(url.scheme?.lowercased() ?? ""),
           action.navigationType == .linkActivated || url.scheme == "mailto" {
            NSWorkspace.shared.open(url)
        }
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { ready = false; pairing.stop(); if driveClient == nil { drivePicker.cancel() } }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error) {
        if (error as NSError).code != NSURLErrorCancelled { showError(error.localizedDescription) }
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {
        showError("KOBO needs to reopen the workspace. Saved changes are on disk.")
        loadBrain()
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void) {
        guard trusted(frame.request.url),frame.isMainFrame else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection && !parameters.allowsDirectories
        panel.beginSheetModal(for:window) { response in completionHandler(response == .OK ? panel.urls : nil) }
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle:"Continue")
        alert.addButton(withTitle:"Cancel")
        alert.beginSheetModal(for:window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler reply:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url),
              let body = message.body as? [String:Any], let op = body["op"] as? String else { reply(nil,"Untrusted page."); return }
        func field(_ key:String) throws -> String {
            guard let s = body[key] as? String else { throw Problem("Missing field.") }
            return s
        }
        do {
            switch op {
            case "drivePick": drivePicker.start { reply($0,nil) }
            case "driveCancel": if driveClient == nil { drivePicker.cancel() }; reply(true,nil)
            case "detectBrowsers":
                guard !backgroundLaunch else { reply([String](),nil); return }
                let home = test ? store.workspace.deletingLastPathComponent() : fm.homeDirectoryForCurrentUser
                let id = pairing.registeredID
                DispatchQueue.global(qos:.userInitiated).async {
                    let names = BrowserDiscovery.detect(home:home,registeredID:id)
                    DispatchQueue.main.async { reply(names,nil) }
                }
            case "openBrowser":
                let name = try field("browser")
                guard !test, !backgroundLaunch, pairing.waiting,
                      let browser = BrowserDiscovery.browsers.first(where:{ $0.name == name }),
                      let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier:browser.bundle)
                else { throw Problem("Open KOBO in your browser and choose Connect Mac.") }
                NSWorkspace.shared.openApplication(at:url,configuration:.init()) { app,_ in
                    reply(app != nil,nil)
                }
            case "pairStart":
                pairingBrowser = nil
                try pairing.start()
                reply(true,nil)
            case "pairApprove":
                try pairing.approve(field("code"))
                if !test { pairingBrowser?.activate(options:[]) }
                pairingBrowser = nil
                reply(true,nil)
            case "pairCancel": pairing.stop(); reply(true,nil)
            case "read":
                let json = try store.read()
                #if CAPTURE_TEST
                let autoChecks = false
                #else
                let autoChecks = test
                #endif
                reply(["json":json,"revision":store.revision(json),"version":appVersion,"shortcut":shortcut != nil,
                       "connector":store.connector.path,"test":autoChecks,"registered":pairing.registeredID != nil],nil)
            case "commit":
                let version = try store.commit(field("json"),expected:field("revision"),archive:field("archive"))
                reply(version,nil)
                observers.changed(version)
            case "publish": try store.publish(field("json")); reply(true,nil)
            case "disconnect": try store.disconnect(); reply(true,nil)
            case "backups": NSWorkspace.shared.open(store.backups); reply(true,nil)
            case "ready":
                ready = true
                reply(true,nil)
                #if CAPTURE_TEST
                if CommandLine.arguments.contains("--pair") { web.evaluateJavaScript("document.querySelector('#pair-browser').click()") }
                #endif
                if let payload = deferred { deferred = nil; send(payload) }
            case "alert","fault":
                let text = try field("text")
                reply(true,nil)
                if test { showError(text + " line " + String(describing:body["line"])) }
                else { DispatchQueue.main.async { showError(op == "fault" ? "KOBO couldn’t complete that action. \(text)" : text) } }
            case "save":
                let name = try field("name")
                guard !name.contains("/"),!name.contains(":"),!name.hasPrefix("."),
                      ["zip","kobo","mcpb","png","txt"].contains((name as NSString).pathExtension),
                      let data = Data(base64Encoded:try field("data")) else { throw Problem("Invalid file.") }
                if test {
                    guard name.hasSuffix(".kobo"), (try JSONSerialization.jsonObject(with:data) as? [String:Any])?["format"] as? String == "kobo-branches-v1"
                    else { throw Problem("Branch export") }
                    checks += 1
                    reply(data.count,nil)
                    DispatchQueue.main.async { self.loadBrain() }
                    return
                }
                let panel = NSSavePanel()
                panel.nameFieldStringValue = name
                panel.canCreateDirectories = true
                panel.beginSheetModal(for:window) { response in
                    guard response == .OK, let url = panel.url else { reply(false,nil); return }
                    do { try data.write(to:url,options:.atomic); reply(true,nil) }
                    catch { reply(nil,error.localizedDescription) }
                }
            case "check" where test: try check(body,reply)
            default: reply(nil,"Unknown request.")
            }
        } catch { reply(nil,error.localizedDescription) }
    }
}
let app = NSApplication.shared
let delegate = BrainApp()
app.delegate = delegate
app.setActivationPolicy(test || backgroundLaunch ? .accessory : .regular)
app.run()
