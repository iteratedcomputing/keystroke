import AVFoundation
import Cocoa
import Speech
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, NSWindowDelegate,
  WKScriptMessageHandler
{
  private var window: NSWindow!
  private var webView: WKWebView!
  private var server: Process?
  private var quitting = false
  private let info = Bundle.main.infoDictionary ?? [:]
  private let speech = SFSpeechRecognizer()
  private let audio = AVAudioEngine()
  private var speechRequest: SFSpeechAudioBufferRecognitionRequest?
  private var speechTask: SFSpeechRecognitionTask?
  private var speechRun = 0

  private var root: String { info["KeystrokeRoot"] as? String ?? "" }
  private var node: String { info["KeystrokeNode"] as? String ?? "node" }
  private var port: String { info["KeystrokePort"] as? String ?? "7778" }
  private var url: URL { URL(string: "http://localhost:\(port)/")! }

  func applicationDidFinishLaunching(_ notification: Notification) {
    buildMenu()
    if let icon = NSImage(contentsOfFile: "\(root)/public/favicon.svg") {
      NSApp.applicationIconImage = icon
    }
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    config.userContentController.add(self, name: "keystroke")
    config.userContentController.addUserScript(
      WKUserScript(
        source: "window.keystrokeNative = { voice: true };",
        injectionTime: .atDocumentStart, forMainFrameOnly: true))
    webView = WKWebView(frame: .zero, configuration: config)
    webView.navigationDelegate = self
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered, defer: false)
    window.title = "keystroke"
    window.titlebarAppearsTransparent = true
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = NSColor(red: 0.047, green: 0.051, blue: 0.063, alpha: 1)
    window.contentView = webView
    window.delegate = self
    window.center()
    window.setFrameAutosaveName("KeystrokeMain")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    startServer()
    waitForServer(attempts: 100)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

  func applicationWillTerminate(_ notification: Notification) {
    quitting = true
    server?.terminate()
    server?.waitUntilExit()
  }

  private func startServer() {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/zsh")
    process.arguments = ["-lc", "exec \"$KEYSTROKE_NODE\" src/server.js"]
    process.currentDirectoryURL = URL(fileURLWithPath: root)
    var env = ProcessInfo.processInfo.environment
    env["KEYSTROKE_NODE"] = node
    env["KEYSTROKE_OPEN"] = "0"
    env["PORT"] = port
    process.environment = env
    let log = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("Library/Logs/keystroke.log")
    FileManager.default.createFile(atPath: log.path, contents: nil)
    if let handle = try? FileHandle(forWritingTo: log) {
      process.standardOutput = handle
      process.standardError = handle
    }
    process.terminationHandler = { _ in
      DispatchQueue.main.async {
        if !self.quitting {
          self.showError(
            "the keystroke server stopped. if another keystroke is still running on port \(self.port), quit it and reopen. details in ~/Library/Logs/keystroke.log"
          )
        }
      }
    }
    do {
      try process.run()
      server = process
    } catch {
      showError("could not start node: \(error.localizedDescription)")
    }
  }

  private func waitForServer(attempts: Int) {
    var request = URLRequest(url: url.appendingPathComponent("api/status"))
    request.timeoutInterval = 1
    URLSession.shared.dataTask(with: request) { _, response, _ in
      DispatchQueue.main.async {
        guard self.server?.isRunning == true else { return }
        if (response as? HTTPURLResponse)?.statusCode == 200 {
          self.webView.load(URLRequest(url: self.url))
        } else if attempts > 0 {
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
            self.waitForServer(attempts: attempts - 1)
          }
        } else {
          self.showError("the keystroke server did not start. see ~/Library/Logs/keystroke.log")
        }
      }
    }.resume()
  }

  private func showError(_ message: String) {
    let html = "<body style='background:#0c0d10;color:#e8e6e3;font:14px ui-monospace;padding:40px'>\(message)</body>"
    webView.loadHTMLString(html, baseURL: nil)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if let target = action.request.url, target.host != "localhost",
      action.navigationType == .linkActivated
    {
      NSWorkspace.shared.open(target)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard let body = message.body as? [String: Any] else { return }
    switch body["type"] as? String {
    case "pickFolder": pickFolder(nil)
    case "copy": copy(html: body["html"] as? String ?? "", text: body["text"] as? String ?? "")
    case "voiceStart": startVoice()
    case "voiceStop": speechRequest?.endAudio(); stopAudio()
    default: break
    }
  }

  private func voice(_ event: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: event),
      let json = String(data: data, encoding: .utf8)
    else { return }
    webView.evaluateJavaScript("window.keystroke?.voice(\(json))")
  }

  private func startVoice() {
    SFSpeechRecognizer.requestAuthorization { status in
      DispatchQueue.main.async {
        guard status == .authorized else {
          self.voice(["error": "allow speech recognition for Keystroke in System Settings"])
          return
        }
        AVCaptureDevice.requestAccess(for: .audio) { granted in
          DispatchQueue.main.async {
            if granted {
              self.beginVoice()
            } else {
              self.voice(["error": "allow microphone access for Keystroke in System Settings"])
            }
          }
        }
      }
    }
  }

  private func beginVoice() {
    stopAudio()
    speechTask?.cancel()
    guard let speech, speech.isAvailable else {
      voice(["error": "speech recognition is unavailable right now"])
      return
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    if speech.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
    let input = audio.inputNode
    input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) {
      buffer, _ in request.append(buffer)
    }
    audio.prepare()
    do {
      try audio.start()
    } catch {
      input.removeTap(onBus: 0)
      voice(["error": "couldn't start the microphone: \(error.localizedDescription)"])
      return
    }
    speechRequest = request
    speechRun += 1
    let run = speechRun
    var heard = false
    speechTask = speech.recognitionTask(with: request) { result, error in
      DispatchQueue.main.async {
        guard run == self.speechRun else { return }
        if let result {
          heard = true
          self.voice(["text": result.bestTranscription.formattedString])
        }
        if error != nil || result?.isFinal == true {
          self.stopAudio()
          self.speechRequest = nil
          self.speechTask = nil
          self.voice(
            heard || error == nil
              ? ["ended": true] : ["ended": true, "error": "didn't catch that"])
        }
      }
    }
  }

  private func stopAudio() {
    guard audio.isRunning else { return }
    audio.stop()
    audio.inputNode.removeTap(onBus: 0)
  }

  private func copy(html: String, text: String) {
    let pasteboard = NSPasteboard.general
    pasteboard.clearContents()
    if !html.isEmpty {
      pasteboard.setString(
        "<meta charset=\"utf-8\">\(html)", forType: .html)
    }
    pasteboard.setString(text, forType: .string)
  }

  @objc func pickFolder(_ sender: Any?) {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = false
    panel.canCreateDirectories = true
    panel.allowsMultipleSelection = false
    panel.prompt = "Save Drafts Here"
    panel.beginSheetModal(for: window) { response in
      guard response == .OK, let path = panel.url?.path,
        let data = try? JSONSerialization.data(withJSONObject: [path]),
        let json = String(data: data, encoding: .utf8)
      else { return }
      self.webView.evaluateJavaScript("window.keystroke?.folderPicked(\(json)[0])")
    }
  }

  private func call(_ name: String) {
    webView.evaluateJavaScript("window.keystroke?.\(name)()")
  }

  @objc func newPost(_ sender: Any?) { call("newPost") }
  @objc func savePost(_ sender: Any?) { call("save") }
  @objc func closeTab(_ sender: Any?) { call("closeTab") }
  @objc func togglePreview(_ sender: Any?) { call("togglePreview") }
  @objc func nextTab(_ sender: Any?) { call("nextTab") }
  @objc func previousTab(_ sender: Any?) { call("previousTab") }
  @objc func toggleLeft(_ sender: Any?) { call("toggleLeft") }
  @objc func toggleRight(_ sender: Any?) { call("toggleRight") }
  @objc func askSelection(_ sender: Any?) { call("askSelection") }
  @objc func insertLink(_ sender: Any?) { call("insertLink") }
  @objc func copyForSubstack(_ sender: Any?) { call("copyForSubstack") }
  @objc func find(_ sender: Any?) { call("find") }
  @objc func findNext(_ sender: Any?) { call("findNext") }
  @objc func findPrevious(_ sender: Any?) { call("findPrevious") }
  @objc func reload(_ sender: Any?) { webView.load(URLRequest(url: url)) }
  @objc func revealDrafts(_ sender: Any?) {
    webView.evaluateJavaScript("window.keystroke?.draftsDir()") { result, _ in
      if let dir = result as? String {
        NSWorkspace.shared.open(URL(fileURLWithPath: dir))
      }
    }
  }

  private func buildMenu() {
    let main = NSMenu()
    let appItem = NSMenuItem()
    let appMenu = NSMenu()
    appMenu.addItem(withTitle: "Hide keystroke", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "Quit keystroke", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    appItem.submenu = appMenu
    main.addItem(appItem)

    let fileItem = NSMenuItem()
    let fileMenu = NSMenu(title: "File")
    fileMenu.addItem(withTitle: "New", action: #selector(newPost(_:)), keyEquivalent: "n")
    fileMenu.addItem(withTitle: "Save", action: #selector(savePost(_:)), keyEquivalent: "s")
    fileMenu.addItem(withTitle: "Show Drafts Folder", action: #selector(revealDrafts(_:)), keyEquivalent: "o")
    fileMenu.addItem(withTitle: "Add Save Folder…", action: #selector(pickFolder(_:)), keyEquivalent: "")
    fileMenu.addItem(.separator())
    fileMenu.addItem(withTitle: "Close Tab", action: #selector(closeTab(_:)), keyEquivalent: "w")
    fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "W")
    fileItem.submenu = fileMenu
    main.addItem(fileItem)

    let editItem = NSMenuItem()
    let editMenu = NSMenu(title: "Edit")
    editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
    editMenu.addItem(.separator())
    editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    editMenu.addItem(withTitle: "Copy for Substack", action: #selector(copyForSubstack(_:)), keyEquivalent: "C")
    editMenu.addItem(.separator())
    editMenu.addItem(withTitle: "Insert Link", action: #selector(insertLink(_:)), keyEquivalent: "k")
    editMenu.addItem(.separator())
    editMenu.addItem(withTitle: "Find…", action: #selector(find(_:)), keyEquivalent: "f")
    editMenu.addItem(withTitle: "Find Next", action: #selector(findNext(_:)), keyEquivalent: "g")
    editMenu.addItem(withTitle: "Find Previous", action: #selector(findPrevious(_:)), keyEquivalent: "G")
    editItem.submenu = editMenu
    main.addItem(editItem)

    let viewItem = NSMenuItem()
    let viewMenu = NSMenu(title: "View")
    viewMenu.addItem(withTitle: "Toggle Preview", action: #selector(togglePreview(_:)), keyEquivalent: "p")
    viewMenu.addItem(withTitle: "Toggle Folders and Ideas", action: #selector(toggleLeft(_:)), keyEquivalent: "b")
    viewMenu.addItem(withTitle: "Toggle Feedback", action: #selector(toggleRight(_:)), keyEquivalent: "l")
    viewMenu.addItem(withTitle: "Ask About Selection", action: #selector(askSelection(_:)), keyEquivalent: "K")
    viewMenu.addItem(.separator())
    let next = viewMenu.addItem(withTitle: "Next Tab", action: #selector(nextTab(_:)), keyEquivalent: "\t")
    next.keyEquivalentModifierMask = [.control]
    let previous = viewMenu.addItem(withTitle: "Previous Tab", action: #selector(previousTab(_:)), keyEquivalent: "\t")
    previous.keyEquivalentModifierMask = [.control, .shift]
    viewMenu.addItem(.separator())
    viewMenu.addItem(withTitle: "Reload", action: #selector(reload(_:)), keyEquivalent: "r")
    let fullScreen = viewMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
    fullScreen.keyEquivalentModifierMask = [.command, .control]
    viewItem.submenu = viewMenu
    main.addItem(viewItem)

    let windowItem = NSMenuItem()
    let windowMenu = NSMenu(title: "Window")
    windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windowItem.submenu = windowMenu
    main.addItem(windowItem)
    NSApp.windowsMenu = windowMenu

    NSApp.mainMenu = main
  }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
