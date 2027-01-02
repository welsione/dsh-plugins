import AppKit
import SwiftUI

@main
struct DSHOrbApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        Settings { EmptyView() }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSPanel?
    private let client = OrbClient()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        let panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 168, height: 168),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isMovableByWindowBackground = true
        panel.hidesOnDeactivate = false
        panel.contentView = NSHostingView(rootView: OrbRootView(client: client))
        if let screen = NSScreen.main {
            let frame = screen.visibleFrame
            panel.setFrameOrigin(NSPoint(x: frame.maxX - 200, y: frame.minY + 80))
        }
        panel.orderFrontRegardless()
        window = panel
        client.connect()
    }
}

struct OrbRootView: View {
    @ObservedObject var client: OrbClient

    var body: some View {
        OrbView(client: client)
            .background(Color.clear)
            .contextMenu { menu }
    }

    @ViewBuilder
    private var menu: some View {
        Button(client.connected ? "Reconnect" : "Connect") { client.connect() }
        Button("Return to Root") { client.returnRoot() }
        Menu("Switch Bot") {
            ForEach(client.bots, id: \.id) { bot in
                Button(bot.name) { client.switchBot(bot.id) }
            }
        }
        Button("Send test input") { client.sendText("Hello from the orb") }
        Button("Barge in") { client.bargeIn() }
        if client.pending != nil {
            Button("Approve confirmation") { client.confirm("approve") }
            Button("Reject confirmation") { client.confirm("reject") }
        }
        Menu("Simulate state") {
            ForEach(["idle", "listening", "thinking", "working", "speaking", "confirming", "interrupted", "ai_interrupting"], id: \.self) { state in
                Button(state) { client.state = state }
            }
        }
        Button("Amplitude up") { client.amplitude = min(1, client.amplitude + 0.15) }
        Button("Amplitude down") { client.amplitude = max(0.1, client.amplitude - 0.15) }
        Divider()
        Text(client.lastEvent.isEmpty ? "No events yet" : String(client.lastEvent.prefix(180)))
        Divider()
        Button("Quit") { NSApp.terminate(nil) }
    }
}
