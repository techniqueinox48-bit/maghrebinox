import UIKit
import WebKit
import AVFoundation
import UserNotifications

private final class A4PdfRenderer: UIPrintPageRenderer {
    let pageSize = CGSize(width: 595.2, height: 841.8) // ISO A4 @ 72 DPI
    override var paperRect: CGRect { CGRect(origin: .zero, size: pageSize) }
    override var printableRect: CGRect { paperRect.insetBy(dx: 14, dy: 14) }

    func makePDFData() -> Data {
        let count = max(1, numberOfPages)
        prepare(forDrawingPages: NSRange(location: 0, length: count))
        let bounds = paperRect
        let renderer = UIGraphicsPDFRenderer(bounds: bounds)
        return renderer.pdfData { ctx in
            for i in 0..<count {
                ctx.beginPage()
                drawPage(at: i, in: bounds)
            }
        }
    }
}

final class MainViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    private var hiddenRenderWebView: WKWebView?
    private var pendingRenderJob: ((Data?) -> Void)?
    private var isLightTheme = false

    override var preferredStatusBarStyle: UIStatusBarStyle {
        isLightTheme ? .darkContent : .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 8.0 / 255.0, green: 13.0 / 255.0, blue: 24.0 / 255.0, alpha: 1.0)
        setupWebView()
        loadBundledApp()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    private func detectWhatsAppStatus() -> String {
        let hasWa = URL(string: "whatsapp://send").map { UIApplication.shared.canOpenURL($0) } ?? false
        let hasW4b = URL(string: "whatsapp-business://send").map { UIApplication.shared.canOpenURL($0) } ?? false
        if hasWa && hasW4b { return "both" }
        if hasW4b { return "w4b" }
        if hasWa { return "wa" }
        return "none"
    }

    private func detectInstalledAppsJson() -> String {
        let catalog: [(String, String, String, String, String)] = [
            ("wa", "WhatsApp", "com.whatsapp", "msg", "whatsapp://send"),
            ("w4b", "WhatsApp Business", "com.whatsapp.w4b", "msg", "whatsapp-business://send"),
            ("tg", "Telegram", "org.telegram.messenger", "msg", "tg://"),
            ("viber", "Viber", "com.viber.voip", "msg", "viber://"),
            ("gmail", "Gmail", "com.google.android.gm", "mail", "googlegmail://"),
            ("outlook", "Microsoft Outlook", "com.microsoft.office.outlook", "mail", "ms-outlook://"),
            ("gdrive", "Google Drive", "com.google.android.apps.docs", "cloud", "googledrive://"),
            ("gsheets", "Google Sheets", "com.google.android.apps.docs.editors.sheets", "office", "googlesheets://"),
            ("gdocs", "Google Docs", "com.google.android.apps.docs.editors.docs", "office", "googledocs://"),
            ("excel", "Microsoft Excel", "com.microsoft.office.excel", "office", "ms-excel://"),
            ("maps", "Google Maps", "com.google.android.apps.maps", "tools", "comgooglemaps://")
        ]
        var parts: [String] = []
        for (id, name, pkg, cat, scheme) in catalog {
            let inst = URL(string: scheme).map { UIApplication.shared.canOpenURL($0) } ?? false
            parts.append("{\"id\":\"\(id)\",\"name\":\"\(name)\",\"pkg\":\"\(pkg)\",\"cat\":\"\(cat)\",\"installed\":\(inst ? "true" : "false"),\"pdf\":true}")
        }
        return "[" + parts.joined(separator: ",") + "]"
    }

    private func buildIosBridgeScript() -> String {
        let waStatus = detectWhatsAppStatus()
        let appsJson = detectInstalledAppsJson().replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
        let appVer = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0.44"
        let buildNum = Int((Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "45") ?? 45
        return """
        (function(){
          if(window.AndroidBridge) return;
          const post = (action, payload) => {
            try { window.webkit.messageHandlers.iosBridge.postMessage(Object.assign({action}, payload || {})); } catch(e) {}
          };
          window.isIOSApp = true;
          window.AndroidBridge = {
            getAppVersion: function(){ return JSON.stringify({version:'\(appVer)',build:\(buildNum),platform:'ios'}); },
            getNotificationPermissionStatus: function(){ return window._iosNotifPerm || 'default'; },
            requestNotificationPermission: function(){ post('requestNotificationPermission', {}); },
            showSystemNotification: function(title, body, tag){ post('showSystemNotification', {title: String(title||'Maghreb Inox'), body: String(body||''), tag: String(tag||'')}); },
            printHtml: function(html, jobName){ post('printHtml', {html: String(html||''), jobName: String(jobName||'MaghrebInox')}); },
            sharePdf: function(html, fileName, mode, target, subject, bodyText){ post('sharePdf', {html: String(html||''), fileName: String(fileName||'Document.pdf'), mode: String(mode||'share'), target: String(target||''), subject: String(subject||''), bodyText: String(bodyText||'')}); },
            sharePdfToPackage: function(html, fileName, pkgName, subject, bodyText){ post('sharePdf', {html: String(html||''), fileName: String(fileName||'Document.pdf'), mode: 'share', target: '', subject: String(subject||''), bodyText: String(bodyText||'')}); },
            shareTextToPackage: function(pkgName, subject, text){ post('shareText', {subject: String(subject||''), text: String(text||'')}); },
            getInstalledApps: function(){ return '\(appsJson)'; },
            launchApp: function(pkg, fallbackUrl){ post('launchApp', {pkg: String(pkg||''), fallbackUrl: String(fallbackUrl||'')}); return true; },
            openExternalAction: function(type, target, subject, body){ post('openExternalAction', {type: String(type||''), target: String(target||''), subject: String(subject||''), body: String(body||'')}); },
            renderPdfBase64: function(html, fileName){ post('renderPdfBase64', {html: String(html||''), fileName: String(fileName||'Document.pdf')}); },
            saveAndShareFile: function(content, fileName, mimeType){ post('saveAndShareFile', {content: String(content||''), fileName: String(fileName||'export.txt'), mimeType: String(mimeType||'text/plain')}); },
            shareText: function(subject, text){ post('shareText', {subject: String(subject||''), text: String(text||'')}); },
            openUri: function(url){ post('openUri', {url: String(url||'')}); },
            openWhatsAppChat: function(phone, text, appPref){ post('openWhatsAppChat', {phone: String(phone||''), text: String(text||''), appPref: String(appPref||'auto')}); },
            getWhatsAppStatus: function(){ return '\(waStatus)'; },
            requestCameraPermission: function(){ post('requestCameraPermission', {}); }
          };
        })();
        """
    }

    private func setupWebView() {
        let ucc = WKUserContentController()
        ucc.add(self, name: "iosBridge")
        let bridgeScript = WKUserScript(source: buildIosBridgeScript(), injectionTime: .atDocumentStart, forMainFrameOnly: true)
        ucc.addUserScript(bridgeScript)

        let cfg = WKWebViewConfiguration()
        cfg.userContentController = ucc
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.defaultWebpagePreferences.allowsContentJavaScript = true
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        cfg.setValue(true, forKey: "allowUniversalAccessFromFileURLs")

        webView = WKWebView(frame: .zero, configuration: cfg)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.bounces = false
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.minimumZoomScale = 1.0
        webView.scrollView.maximumZoomScale = 1.0
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        let edgeSwipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(handleEdgeBack(_:)))
        edgeSwipe.edges = .left
        webView.addGestureRecognizer(edgeSwipe)
    }

    private func loadBundledApp() {
        if let webDir = Bundle.main.resourceURL?.appendingPathComponent("WebAssets", isDirectory: true) {
            let indexUrl = webDir.appendingPathComponent("index.html")
            if FileManager.default.fileExists(atPath: indexUrl.path) {
                webView.loadFileURL(indexUrl, allowingReadAccessTo: webDir)
                return
            }
        }
        if let url = URL(string: "https://techniqueinox48-bit.github.io/maghrebinox/") {
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func handleDidBecomeActive() {
        webView?.evaluateJavaScript("if(window.miAppResume)window.miAppResume();", completionHandler: nil)
    }

    @objc private func handleEdgeBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        if gesture.state == .ended {
            webView?.evaluateJavaScript("if(window.miBack)window.miBack();", completionHandler: nil)
        }
    }

    // MARK: - WKScriptMessageHandler
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "iosBridge", let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "setTheme":
            let light = (body["theme"] as? String) == "light"
            isLightTheme = light
            let bg = light
                ? UIColor(red: 244.0 / 255.0, green: 246.0 / 255.0, blue: 249.0 / 255.0, alpha: 1.0)
                : UIColor(red: 8.0 / 255.0, green: 13.0 / 255.0, blue: 24.0 / 255.0, alpha: 1.0)
            view.backgroundColor = bg
            webView?.backgroundColor = bg
            webView?.scrollView.backgroundColor = bg
            setNeedsStatusBarAppearanceUpdate()
        case "printHtml":
            let html = body["html"] as? String ?? ""
            let job = body["jobName"] as? String ?? "MaghrebInox"
            handlePrintHtml(html, jobName: job)
        case "sharePdf":
            let html = body["html"] as? String ?? ""
            let fileName = body["fileName"] as? String ?? "Document_MaghrebInox.pdf"
            let mode = body["mode"] as? String ?? "share"
            let subject = body["subject"] as? String ?? ""
            let bodyText = body["bodyText"] as? String ?? ""
            handleSharePdf(html: html, fileName: fileName, mode: mode, subject: subject, bodyText: bodyText)
        case "renderPdfBase64":
            let html = body["html"] as? String ?? ""
            handleRenderPdfBase64(html: html)
        case "saveAndShareFile":
            let content = body["content"] as? String ?? ""
            let fileName = body["fileName"] as? String ?? "export_maghrebinox.txt"
            handleSaveAndShareFile(content: content, fileName: fileName)
        case "shareText":
            let text = body["text"] as? String ?? ""
            presentShareSheet(items: [text])
        case "openUri":
            if let str = body["url"] as? String, let url = URL(string: str) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        case "launchApp":
            let pkg = (body["pkg"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let fb = (body["fallbackUrl"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let schemeMap: [String: String] = [
                "com.whatsapp": "whatsapp://",
                "com.whatsapp.w4b": "whatsapp-business://",
                "org.telegram.messenger": "tg://",
                "com.viber.voip": "viber://",
                "com.google.android.gm": "googlegmail://",
                "com.microsoft.office.outlook": "ms-outlook://",
                "com.google.android.apps.docs": "googledrive://",
                "com.google.android.apps.docs.editors.sheets": "googlesheets://",
                "com.google.android.apps.docs.editors.docs": "googledocs://",
                "com.microsoft.office.excel": "ms-excel://",
                "com.google.android.apps.maps": "comgooglemaps://",
                "com.google.android.calendar": "calshow://"
            ]
            if let sc = schemeMap[pkg], let u = URL(string: sc), UIApplication.shared.canOpenURL(u) {
                UIApplication.shared.open(u, options: [:], completionHandler: nil)
            } else if let u = URL(string: fb), !fb.isEmpty {
                UIApplication.shared.open(u, options: [:], completionHandler: nil)
            }
        case "openExternalAction":
            let t = (body["type"] as? String ?? "").lowercased()
            let tgt = (body["target"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let subj = (body["subject"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
            let btxt = (body["body"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
            var raw = tgt
            if t == "tel" { raw = "tel:\(tgt)" }
            else if t == "sms" { raw = "sms:\(tgt)\(btxt.isEmpty ? "" : "&body=\(btxt)")" }
            else if t == "mailto" { raw = "mailto:\(tgt)?subject=\(subj)&body=\(btxt)" }
            else if t == "maps" || t == "geo" {
                let q = (tgt.isEmpty ? "Zone Industrielle Sidi Khettab, Relizane, Algeria" : tgt).addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                raw = "https://maps.google.com/?q=\(q)"
            }
            if let u = URL(string: raw) {
                UIApplication.shared.open(u, options: [:], completionHandler: nil)
            }
        case "openWhatsAppChat":
            let phone = (body["phone"] as? String ?? "").filter { $0.isNumber }
            let text = body["text"] as? String ?? ""
            let encoded = text.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
            let urlStr = "https://api.whatsapp.com/send?\(phone.isEmpty ? "" : "phone=\(phone)&")text=\(encoded)"
            if let url = URL(string: urlStr) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        case "requestCameraPermission":
            AVCaptureDevice.requestAccess(for: .video) { _ in }
        case "requestNotificationPermission":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] granted, _ in
                let st = granted ? "granted" : "denied"
                DispatchQueue.main.async {
                    self?.webView?.evaluateJavaScript("window._iosNotifPerm='\(st)';if(window.miNotifPermResult)window.miNotifPermResult('\(st)');", completionHandler: nil)
                }
            }
        case "showSystemNotification":
            let content = UNMutableNotificationContent()
            content.title = (body["title"] as? String) ?? "Maghreb Inox"
            content.body = (body["body"] as? String) ?? ""
            content.sound = .default
            let reqId = (body["tag"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? UUID().uuidString
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 0.2, repeats: false)
            let req = UNNotificationRequest(identifier: reqId, content: content, trigger: trigger)
            UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
        default:
            break
        }
    }

    // MARK: - Native PDF & Print Engine
    private func renderHtmlToPdfData(_ html: String, completion: @escaping (Data?) -> Void) {
        cleanupHiddenRenderWebView()
        let cfg = WKWebViewConfiguration()
        cfg.defaultWebpagePreferences.allowsContentJavaScript = false
        let offscreen = WKWebView(frame: CGRect(x: 0, y: 0, width: 794, height: 1123), configuration: cfg)
        offscreen.alpha = 0.01
        offscreen.isUserInteractionEnabled = false
        offscreen.navigationDelegate = self
        view.addSubview(offscreen)
        self.hiddenRenderWebView = offscreen
        self.pendingRenderJob = completion
        let baseUrl = Bundle.main.resourceURL?.appendingPathComponent("WebAssets", isDirectory: true)
        offscreen.loadHTMLString(html, baseURL: baseUrl)
    }

    private func cleanupHiddenRenderWebView() {
        hiddenRenderWebView?.navigationDelegate = nil
        hiddenRenderWebView?.removeFromSuperview()
        hiddenRenderWebView = nil
        pendingRenderJob = nil
    }

    private func handlePrintHtml(_ html: String, jobName: String) {
        renderHtmlToPdfData(html) { [weak self] data in
            guard let self = self, let pdfData = data else { return }
            let controller = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = jobName
            controller.printInfo = info
            controller.printingItem = pdfData
            controller.present(animated: true, completionHandler: nil)
        }
    }

    private func sanitizeFileName(_ raw: String, ensurePdf: Bool) -> String {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        var clean = String(raw.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" })
        if clean.isEmpty { clean = ensurePdf ? "Document_MaghrebInox.pdf" : "export_maghrebinox.txt" }
        if ensurePdf && !clean.lowercased().hasSuffix(".pdf") { clean += ".pdf" }
        return clean
    }

    private func handleSharePdf(html: String, fileName: String, mode: String, subject: String, bodyText: String) {
        if mode.hasPrefix("whatsapp") && !bodyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            UIPasteboard.general.string = bodyText
        }
        renderHtmlToPdfData(html) { [weak self] data in
            guard let self = self, let pdfData = data else { return }
            let safeName = self.sanitizeFileName(fileName, ensurePdf: true)
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)
            do {
                try pdfData.write(to: url, options: .atomic)
                var items: [Any] = [url]
                if !bodyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && mode != "view" && mode != "open" {
                    items.append(bodyText)
                }
                self.presentShareSheet(items: items, subject: subject)
            } catch {
                self.showAlert(title: "Erreur PDF", message: error.localizedDescription)
            }
        }
    }

    private func handleRenderPdfBase64(html: String) {
        renderHtmlToPdfData(html) { [weak self] data in
            guard let self = self else { return }
            if let pdfData = data {
                let b64 = pdfData.base64EncodedString()
                self.webView.evaluateJavaScript("if(window._onAndroidPdfReady)window._onAndroidPdfReady('\(b64)',null);", completionHandler: nil)
            } else {
                self.webView.evaluateJavaScript("if(window._onAndroidPdfReady)window._onAndroidPdfReady(null,'Erreur PDF iOS');", completionHandler: nil)
            }
        }
    }

    private func handleSaveAndShareFile(content: String, fileName: String) {
        let safeName = sanitizeFileName(fileName, ensurePdf: false)
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)
        do {
            try content.write(to: url, atomically: true, encoding: .utf8)
            presentShareSheet(items: [url], subject: safeName)
        } catch {
            showAlert(title: "Erreur Export", message: error.localizedDescription)
        }
    }

    private func presentShareSheet(items: [Any], subject: String = "") {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if !subject.isEmpty { vc.setValue(subject, forKey: "subject") }
        if let pop = vc.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        present(vc, animated: true)
    }

    private func showAlert(title: String, message: String) {
        let ac = UIAlertController(title: title, message: message, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "OK", style: .default))
        present(ac, animated: true)
    }

    // MARK: - WKNavigationDelegate
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === hiddenRenderWebView, let job = pendingRenderJob {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                guard let self = self, let rv = self.hiddenRenderWebView else { return }
                let renderer = A4PdfRenderer()
                renderer.addPrintFormatter(rv.viewPrintFormatter(), startingAtPageAt: 0)
                let pdfData = renderer.makePDFData()
                self.cleanupHiddenRenderWebView()
                job(pdfData)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if webView === hiddenRenderWebView {
            decisionHandler(.allow)
            return
        }
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let scheme = (url.scheme ?? "").lowercased()
        if scheme == "file" || scheme == "about" || scheme == "data" || scheme == "blob" {
            decisionHandler(.allow)
            return
        }
        if (scheme == "http" || scheme == "https"), let host = url.host, host.contains("techniqueinox48-bit.github.io") {
            decisionHandler(.allow)
            return
        }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
        decisionHandler(.cancel)
    }

    // MARK: - WKUIDelegate
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return nil
    }

    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let ac = UIAlertController(title: "Maghreb Inox", message: message, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(ac, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let ac = UIAlertController(title: "Maghreb Inox", message: message, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(ac, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let ac = UIAlertController(title: "Maghreb Inox", message: prompt, preferredStyle: .alert)
        ac.addTextField { $0.text = defaultText }
        ac.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(nil) })
        ac.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(ac.textFields?.first?.text) })
        present(ac, animated: true)
    }
}
