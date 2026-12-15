import SwiftUI
import WebKit

// Add this view to an iOS app target; configure NSLocationWhenInUseUsageDescription.
// Install/trust the project's public CA on the device. TLS failures are never bypassed.
struct NhipWebView: UIViewRepresentable {
    let server: URL
    func makeCoordinator() -> Coordinator { Coordinator(server: server) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        let script = "window.NhipNative=Object.freeze({getIdentity:async()=>await window.webkit.messageHandlers.nhipIdentity.postMessage({})});"
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "nhipIdentity")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: server))
        return web
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "nhipIdentity", contentWorld: .page)
    }
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
        let server: URL
        init(server: URL) { self.server = server }
        func allowed(_ url: URL?) -> Bool {
            guard let url = url else { return false }
            return url.scheme == "https" && url.host == server.host && url.port == 15443
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, allowed(message.frameInfo.request.url), let id = UIDevice.current.identifierForVendor else {
                replyHandler(nil, "Identity unavailable"); return
            }
            let data = try? JSONSerialization.data(withJSONObject: ["kind": "idfv", "id": id.uuidString, "model": UIDevice.current.model])
            replyHandler(data.flatMap { String(data: $0, encoding: .utf8) }, nil)
        }
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(allowed(navigationAction.request.url) ? .allow : .cancel)
        }
    }
}
