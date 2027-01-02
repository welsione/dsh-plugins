import AppKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSPanel?
    private var orbView: OrbView?
    private let client = OrbClient()

    func applicationDidFinishLaunching(_ notification: Notification) {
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

        let view = OrbView(frame: NSRect(x: 0, y: 0, width: 168, height: 168))
        view.client = client
        panel.contentView = view
        if let screen = NSScreen.main {
            let frame = screen.visibleFrame
            panel.setFrameOrigin(NSPoint(x: frame.maxX - 200, y: frame.minY + 80))
        }
        panel.orderFrontRegardless()
        window = panel
        orbView = view
        client.onChange = { [weak view] in
            view?.needsDisplay = true
        }
        client.connect()
        view.startAnimating()
    }
}
