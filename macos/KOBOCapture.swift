import AppKit
import UniformTypeIdentifiers

let testingCapture = CommandLine.arguments.dropFirst().first == "--self-test"

// The Services menu supplies just the selection. Clipboard access requires a click.
final class Capture: NSObject, NSApplicationDelegate {
    private let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 510, height: 360),
                                  styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                  backing: .buffered, defer: false)
    private let title = NSTextField()
    private let editor = NSTextView()
    private let status = NSTextField(wrappingLabelWithString: "Save a text file, then drag it into KOBO Brain for review.")

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        for (name, commands) in [("KOBO Capture", [("Quit KOBO Capture", "terminate:", "q")]),
                                  ("Edit", [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                                            ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")])] {
            let item = menu.addItem(withTitle: name, action: nil, keyEquivalent: "")
            let sub = NSMenu(title: name)
            for (label, action, key) in commands {
                sub.addItem(withTitle: label, action: NSSelectorFromString(action), keyEquivalent: key)
            }
            item.submenu = sub
        }
        NSApp.mainMenu = menu
        if !testingCapture { NSApp.servicesProvider = self }
        window.isReleasedWhenClosed = false
        window.title = "KOBO Capture"
        window.minSize = NSSize(width: 410, height: 305)
        title.placeholderString = "Note title"
        title.font = .systemFont(ofSize: 17, weight: .semibold)
        editor.isRichText = false
        editor.allowsUndo = true
        editor.font = .systemFont(ofSize: 15)
        editor.textContainerInset = NSSize(width: 8, height: 8)
        editor.autoresizingMask = [.width]
        editor.textContainer?.widthTracksTextView = true
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        scroll.documentView = editor
        let paste = NSButton(title: "Paste text", target: self, action: #selector(pasteText))
        let save = NSButton(title: "Save for KOBO…", target: self, action: #selector(saveText))
        save.keyEquivalent = "s"
        let buttons = NSStackView(views: [paste, NSView(), save])
        status.textColor = .secondaryLabelColor
        let stack = NSStackView(views: [title, scroll, status, buttons])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        let view = window.contentView!
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 18),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -18),
            stack.topAnchor.constraint(equalTo: view.topAnchor, constant: 18),
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -18),
            scroll.heightAnchor.constraint(greaterThanOrEqualToConstant: 100)
        ] + [title, scroll, status, buttons].map { $0.widthAnchor.constraint(equalTo: stack.widthAnchor) })
        window.center()
        show()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !editor.string.isEmpty else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Discard this unsaved note?"
        alert.addButton(withTitle: "Keep editing")
        alert.addButton(withTitle: "Discard and quit")
        return alert.runModal() == .alertSecondButtonReturn ? .terminateNow : .terminateCancel
    }
    func checkSelection() -> String {
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        board.setString("Sample quote · €12", forType: .string)
        var error: NSString = ""
        capture(board, userData: nil, error: &error)
        precondition(error.length == 0 && editor.string == "Sample quote · €12")
        window.contentView?.layoutSubtreeIfNeeded()
        precondition(editor.enclosingScrollView!.frame.height >= 100)
        return editor.string
    }
    private func show() {
        if testingCapture { return }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(editor)
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        show()
        return true
    }
    @objc func capture(_ pasteboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString>) {
        guard let text = pasteboard.string(forType: .string), !text.isEmpty else {
            error.pointee = "Select some text first."
            return
        }
        append(text)
        show()
    }
    @objc private func pasteText() {
        if let text = NSPasteboard.general.string(forType: .string) { append(text) }
        else { status.stringValue = "Copy text first." }
    }
    private func append(_ text: String) {
        editor.insertText((editor.string.isEmpty ? "" : "\n\n") + text,
                          replacementRange: NSRange(location: editor.string.utf16.count, length: 0))
        status.stringValue = "Review the text before saving. Keep private files somewhere safe."
    }
    @objc private func saveText() {
        let text = editor.string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { status.stringValue = "Add some text first."; return }
        guard text.count <= 60000 && text.utf16.count <= 60000 else {
            status.stringValue = "Split this note into parts of up to 60,000 characters."
            return
        }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.plainText]
        let name = title.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            .components(separatedBy: CharacterSet(charactersIn: "/:").union(.controlCharacters)).joined(separator: "-")
        panel.nameFieldStringValue = (name.isEmpty ? "KOBO note" : String(name.prefix(60))) + ".txt"
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try writeCapture(text, to: url)
                self.editor.string = ""
                self.title.stringValue = ""
                self.editor.undoManager?.removeAllActions()
                self.status.stringValue = "Drag the saved file into KOBO Brain, then approve the import."
                NSWorkspace.shared.activateFileViewerSelecting([url])
            } catch { NSApp.presentError(error) }
        }
    }
}

func writeCapture(_ text: String, to url: URL) throws {
    try (text + "\n").write(to: url, atomically: true, encoding: .utf8)
}

if testingCapture {
    _ = NSApplication.shared
    let capture = Capture()
    capture.applicationDidFinishLaunching(Notification(name: NSApplication.didFinishLaunchingNotification))
    let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".txt")
    defer { try? FileManager.default.removeItem(at: file) }
    try writeCapture(capture.checkSelection(), to: file)
    let result = try String(contentsOf: file, encoding: .utf8)
    precondition(result == "Sample quote · €12\n")
    print("Selection, editor layout and UTF-8 file round-trip passed.")
} else {
    let app = NSApplication.shared
    let delegate = Capture()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    app.run()
}
