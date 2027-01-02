import AppKit
import QuartzCore

@MainActor
final class OrbView: NSView {
    weak var client: OrbClient?
    private var timer: Timer?
    private var startedAt = Date()

    override var isOpaque: Bool { false }

    func startAnimating() {
        timer?.invalidate()
        startedAt = Date()
        timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.needsDisplay = true
            }
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        let time = Date().timeIntervalSince(startedAt)
        let state = client?.state ?? "idle"
        let amplitude = client?.amplitude ?? 0.35
        let tier = client?.bot.tier ?? "root"
        let baseColor = NSColor(hex: client?.bot.themeColor ?? "#4D6BFE")
        let confirming = state == "confirming"
        let interrupted = state == "interrupted"
        let aiInterrupting = state == "ai_interrupting"
        let color: NSColor
        if confirming {
            color = NSColor.systemOrange
        } else if interrupted {
            color = NSColor.white
        } else if aiInterrupting {
            color = NSColor.cyan
        } else {
            color = baseColor
        }

        let center = CGPoint(x: bounds.midX, y: bounds.midY)
        let base = min(bounds.width, bounds.height) * 0.28
        let breath = 1 + 0.045 * sin(time * 1.4)
        let listen = state == "listening" ? 0.86 + 0.08 * sin(time * 8) * amplitude : 1
        let speak = (state == "speaking" || aiInterrupting) ? 1 + 0.10 * sin(time * 10) * max(0.35, amplitude) : 1
        let interruptScale = interrupted ? 0.82 + 0.06 * sin(time * 18) : 1
        let radius = base * breath * listen * speak * interruptScale
        let auraRadius = radius * (confirming ? 2.15 : (aiInterrupting ? 2.05 : 1.85))

        drawRadial(
            context: context,
            center: center,
            radius: auraRadius,
            colors: [color.withAlphaComponent(confirming ? 0.55 : 0.32).cgColor, NSColor.clear.cgColor]
        )

        if state == "thinking" || state == "working" {
            let speed = state == "working" ? 2.4 : 1.6
            for index in 0..<3 {
                let angle = time * speed + Double(index) * (.pi * 2 / 3)
                let orbit = radius * 1.45
                let point = CGPoint(x: center.x + cos(angle) * orbit, y: center.y + sin(angle) * orbit)
                let particle = radius * 0.16
                context.setFillColor(color.withAlphaComponent(0.9).cgColor)
                context.fillEllipse(in: CGRect(x: point.x - particle, y: point.y - particle, width: particle * 2, height: particle * 2))
            }
        }

        if state == "listening" {
            for index in 0..<3 {
                let ring = radius * (1.15 + CGFloat(index) * 0.18) * listen
                context.setStrokeColor(color.withAlphaComponent(0.35 - Double(index) * 0.08).cgColor)
                context.setLineWidth(1.4)
                context.strokeEllipse(in: CGRect(x: center.x - ring, y: center.y - ring, width: ring * 2, height: ring * 2))
            }
        }

        context.saveGState()
        context.addEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
        context.clip()
        drawRadial(
            context: context,
            center: CGPoint(x: center.x - radius * 0.28, y: center.y + radius * 0.32),
            radius: radius * 1.15,
            colors: [
                NSColor.white.withAlphaComponent(0.95).cgColor,
                color.cgColor,
                color.withAlphaComponent(0.75).cgColor,
            ]
        )
        context.restoreGState()

        if tier == "root" || confirming {
            context.setStrokeColor((confirming ? NSColor.systemOrange : color).withAlphaComponent(confirming ? 0.95 : 0.7).cgColor)
            context.setLineWidth(confirming ? 2.4 : 1.6)
            let ring = radius * 1.18
            context.strokeEllipse(in: CGRect(x: center.x - ring, y: center.y - ring, width: ring * 2, height: ring * 2))
        } else {
            let diamond = radius * 0.22
            context.beginPath()
            context.move(to: CGPoint(x: center.x, y: center.y + diamond))
            context.addLine(to: CGPoint(x: center.x + diamond, y: center.y))
            context.addLine(to: CGPoint(x: center.x, y: center.y - diamond))
            context.addLine(to: CGPoint(x: center.x - diamond, y: center.y))
            context.closePath()
            context.setFillColor(NSColor.white.withAlphaComponent(0.55).cgColor)
            context.fillPath()
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        let menu = NSMenu()
        let connected = client?.connected == true
        menu.addItem(withTitle: connected ? "Reconnect" : "Connect", action: #selector(reconnect), keyEquivalent: "")
        menu.addItem(withTitle: "Return to Root", action: #selector(returnRoot), keyEquivalent: "")
        let switchItem = NSMenuItem(title: "Switch Bot", action: nil, keyEquivalent: "")
        let switchMenu = NSMenu()
        for bot in client?.bots ?? [] {
            let item = NSMenuItem(title: bot.name, action: #selector(switchBot(_:)), keyEquivalent: "")
            item.representedObject = bot.id
            item.target = self
            switchMenu.addItem(item)
        }
        switchItem.submenu = switchMenu
        menu.addItem(switchItem)
        menu.addItem(withTitle: "Send test input", action: #selector(sendTest), keyEquivalent: "")
        menu.addItem(withTitle: "Barge in", action: #selector(bargeIn), keyEquivalent: "")
        menu.addItem(withTitle: "Open Settings…", action: #selector(openSettings), keyEquivalent: "")
        if client?.pending != nil {
            menu.addItem(withTitle: "Approve confirmation", action: #selector(approve), keyEquivalent: "")
            menu.addItem(withTitle: "Reject confirmation", action: #selector(reject), keyEquivalent: "")
        }
        let simulate = NSMenuItem(title: "Simulate state", action: nil, keyEquivalent: "")
        let simulateMenu = NSMenu()
        for state in ["idle", "listening", "thinking", "working", "speaking", "confirming", "interrupted", "ai_interrupting"] {
            let item = NSMenuItem(title: state, action: #selector(simulateState(_:)), keyEquivalent: "")
            item.representedObject = state
            item.target = self
            simulateMenu.addItem(item)
        }
        simulate.submenu = simulateMenu
        menu.addItem(simulate)
        menu.addItem(withTitle: "Amplitude up", action: #selector(amplitudeUp), keyEquivalent: "")
        menu.addItem(withTitle: "Amplitude down", action: #selector(amplitudeDown), keyEquivalent: "")
        menu.addItem(.separator())
        let eventText = client?.lastEvent ?? ""
        menu.addItem(withTitle: eventText.isEmpty ? "No events yet" : String(eventText.prefix(180)), action: nil, keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit", action: #selector(quit), keyEquivalent: "")
        for item in menu.items where item.action != nil { item.target = self }
        NSMenu.popUpContextMenu(menu, with: event, for: self)
    }

    @objc private func reconnect() { client?.connect() }
    @objc private func returnRoot() { client?.returnRoot() }
    @objc private func switchBot(_ sender: NSMenuItem) {
        if let id = sender.representedObject as? String { client?.switchBot(id) }
    }
    @objc private func sendTest() { client?.sendText("Hello from the orb") }
    @objc private func bargeIn() { client?.bargeIn() }
    @objc private func openSettings() { client?.openSettings() }
    @objc private func approve() { client?.confirm("approve") }
    @objc private func reject() { client?.confirm("reject") }
    @objc private func simulateState(_ sender: NSMenuItem) {
        if let state = sender.representedObject as? String { client?.state = state }
    }
    @objc private func amplitudeUp() { client?.amplitude = min(1, (client?.amplitude ?? 0.35) + 0.15) }
    @objc private func amplitudeDown() { client?.amplitude = max(0.1, (client?.amplitude ?? 0.35) - 0.15) }
    @objc private func quit() { NSApp.terminate(nil) }

    private func drawRadial(context: CGContext, center: CGPoint, radius: CGFloat, colors: [CGColor]) {
        guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: nil) else { return }
        context.drawRadialGradient(gradient, startCenter: center, startRadius: 1, endCenter: center, endRadius: radius, options: [.drawsAfterEndLocation])
    }
}

private extension NSColor {
    convenience init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        self.init(
            srgbRed: CGFloat((value >> 16) & 0xFF) / 255,
            green: CGFloat((value >> 8) & 0xFF) / 255,
            blue: CGFloat(value & 0xFF) / 255,
            alpha: 1
        )
    }
}
