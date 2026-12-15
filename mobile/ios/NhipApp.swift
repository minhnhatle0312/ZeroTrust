import SwiftUI

@main
struct NhipApp: App {
    @AppStorage("nhipServer") private var server = ""
    @State private var draft = ""
    @State private var changing = false
    private var target: URL? {
        guard let url=URL(string:server),url.scheme=="https",url.port==15443,url.user==nil,url.password==nil else {return nil}
        return url
    }
    var body: some Scene {
        WindowGroup {
            VStack {
                Button("Đổi địa chỉ máy chủ") { draft=server;changing=true }
                if let target=target {NhipWebView(server:target).id(server)}
                else {Text("Nhập địa chỉ HTTPS máy chính, ví dụ https://10.0.0.10:15443");Button("Kết nối") {changing=true}}
            }.sheet(isPresented:$changing){
                VStack {Text("Địa chỉ HTTPS máy chính");TextField("https://IP:15443",text:$draft).textInputAutocapitalization(.never).disableAutocorrection(true);Button("Lưu"){server=draft.trimmingCharacters(in:.whitespacesAndNewlines);changing=false}}.padding()
            }
        }
    }
}
