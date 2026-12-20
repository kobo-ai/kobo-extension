"""Exercise the native host's cold launch using a disposable app and Brain."""
import concurrent.futures
import json
import os
from pathlib import Path
import plistlib
import signal
import struct
import subprocess
import sys
import tempfile
import time

src = Path(__file__).resolve().parents[1] / "macos/Brain"

def run(*args):
    subprocess.run(args, check=True)

def request(host, value):
    body = json.dumps(value).encode()
    reply = subprocess.run([host], input=struct.pack("<I", len(body)) + body,
                           capture_output=True, check=True, timeout=20).stdout
    assert len(reply) >= 4 and len(reply) == 4 + struct.unpack("<I",reply[:4])[0]
    result = json.loads(reply[4:])
    assert "error" not in result, result
    return result

def fixture(folder, built):
    app = folder / "KOBO Launch Check.app"
    run("ditto", built, app)
    info = app / "Contents/Info.plist"
    metadata = plistlib.loads(info.read_bytes())
    metadata["CFBundleIdentifier"] = "com.kobonow.launch-check." + folder.name
    metadata.pop("CFBundleDocumentTypes", None)
    metadata.pop("UTExportedTypeDeclarations", None)
    metadata.pop("NSServices", None)
    info.write_bytes(plistlib.dumps(metadata))

    # Substitute only the test paths. Both executables must use the same private
    # socket. KOBO_TEST_SOCKET would bypass the real launch code.
    ipc = (src / "IPC.swift").read_text()
    store = (src / "Store.swift").read_text()
    assert ipc.count('NSHomeDirectory() + "/Library/Application Support/KOBO Brain Beta/capture.sock"') == 1
    ipc = ipc.replace('NSHomeDirectory() + "/Library/Application Support/KOBO Brain Beta/capture.sock"',
                      f'"{folder}/capture.sock"')
    start = store.index("        root = test ?")
    end = store.index("        for folder in", start)
    store = store[:start] + f'        root = URL(fileURLWithPath:"{folder}/data")\n' + store[end:]
    (folder / "IPC.swift").write_text(ipc)
    (folder / "Store.swift").write_text(store)

    # Record every activation and every order-on-screen, including brief flashes.
    main = (src / "main.swift").read_text()
    main = main.replace("app.run()", f"""
let logRoot = URL(fileURLWithPath:"{folder}")
func mark(_ name:String) {{ try! Data().write(to:logRoot.appendingPathComponent(name)) }}
try! String(getpid()).write(to:logRoot.appendingPathComponent("pid"),atomically:true,encoding:.utf8)
let activation = NotificationCenter.default.addObserver(forName:NSApplication.didBecomeActiveNotification,object:app,queue:.main) {{ _ in mark("active") }}
let visible = NotificationCenter.default.addObserver(forName:NSWindow.didUpdateNotification,object:nil,queue:.main) {{ n in
    if let window = n.object as? NSWindow, window.isVisible && window === delegate.window {{ mark("shown") }}
}}
app.run()
""")
    (folder / "main.swift").write_text(main)
    binary = app / "Contents/MacOS"
    run("xcrun","swiftc",folder/"main.swift",folder/"Store.swift",src/"Checks.swift",
        folder/"IPC.swift",src/"Server.swift",src/"Pairing.swift",src/"BrowserDiscovery.swift",src/"Drive.swift","-o",binary/"KOBOBrain")
    run("xcrun","swiftc",src/"Host.swift",folder/"IPC.swift","-o",binary/"KOBOHost")
    run("codesign","--force","--sign","-",binary/"KOBOHost")
    run("codesign","--force","--sign","-",app)
    return binary/"KOBOHost"

def check(folder, host):
    quote = dict(op="save", id="quote", parent="", peers=[],
                 details=dict(type="note", title="Quote", text="Selection"))
    page = dict(op="save", id="page", parent="", peers=[],
                details=dict(type="note", title="Page", wholePage=True, text="Entire page"))
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        writes = [pool.submit(request,host,message) for message in (quote,page)]
        paths = [result.result()["path"] for result in writes]
    files = json.loads((folder/"data/Workspace.json").read_text())["kobo.brain"]["files"]
    assert "Selection" in files[paths[0]]["text"] and "Entire page" in files[paths[1]]["text"]
    assert request(host,{"op":"catalog"})["sharedWorkspace"]
    assert not (folder/"shown").exists(), "Window appeared during background capture"
    assert not (folder/"active").exists(), "KOBO took focus during background capture"
    print("PASS concurrent cold-start quote and page, saved with no activation or visible window")
    assert request(host,{"op":"open"})["ok"]
    for _ in range(50):
        if (folder/"shown").exists() and (folder/"active").exists():
            print("PASS explicit Open app shows and activates KOBO")
            return
        time.sleep(0.1)
    raise AssertionError("Explicit open did not show and activate the test window")

if __name__ == "__main__":
    assert "KOBO_TEST_SOCKET" not in os.environ
    with tempfile.TemporaryDirectory(prefix="launch-",dir="/tmp") as work:
        folder = Path(work)
        host = fixture(folder,sys.argv[1])
        try:
            check(folder,host)
        finally:
            if (folder/"pid").exists():
                pid = int((folder/"pid").read_text())
                try:
                    os.kill(pid,signal.SIGTERM)
                except ProcessLookupError:
                    pass
