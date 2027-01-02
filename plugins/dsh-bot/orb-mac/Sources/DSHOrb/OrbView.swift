import SwiftUI

struct OrbView: View {
    @ObservedObject var client: OrbClient
    @State private var pulse = false

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: false)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { context, size in
                drawOrb(context: &context, size: size, time: t)
            }
        }
        .frame(width: 168, height: 168)
        .contentShape(Circle())
        .onAppear { pulse = true }
    }

    private func drawOrb(context: inout GraphicsContext, size: CGSize, time: TimeInterval) {
        let color = Color(hex: client.bot.themeColor)
        let center = CGPoint(x: size.width / 2, y: size.height / 2)
        let base = min(size.width, size.height) * 0.28
        let state = client.state
        let breath = 1 + 0.045 * sin(time * 1.4)
        let listen = state == "listening" ? 0.86 + 0.08 * sin(time * 8) * client.amplitude : 1
        let speak = (state == "speaking" || state == "ai_interrupting") ? 1 + 0.10 * sin(time * 10) * max(0.35, client.amplitude) : 1
        let interrupted = state == "interrupted" ? 0.82 + 0.06 * sin(time * 18) : 1
        let radius = base * breath * listen * speak * interrupted

        let auraRadius = radius * (state == "confirming" ? 2.15 : (state == "ai_interrupting" ? 2.05 : 1.85))
        let auraColor = state == "confirming" ? Color.orange : (state == "interrupted" ? Color.white : (state == "ai_interrupting" ? Color.cyan : color))
        context.fill(
            Path(ellipseIn: CGRect(x: center.x - auraRadius, y: center.y - auraRadius, width: auraRadius * 2, height: auraRadius * 2)),
            with: .radialGradient(
                Gradient(colors: [auraColor.opacity(state == "confirming" ? 0.55 : 0.32), .clear]),
                center: center,
                startRadius: radius * 0.2,
                endRadius: auraRadius
            )
        )

        if state == "thinking" || state == "working" {
            for i in 0..<3 {
                let angle = time * (state == "working" ? 2.4 : 1.6) + Double(i) * (.pi * 2 / 3)
                let orbit = radius * 1.45
                let px = center.x + cos(angle) * orbit
                let py = center.y + sin(angle) * orbit
                let pr = radius * 0.16
                context.fill(Path(ellipseIn: CGRect(x: px - pr, y: py - pr, width: pr * 2, height: pr * 2)), with: .color(color.opacity(0.9)))
            }
        }

        if state == "listening" {
            for i in 0..<3 {
                let ring = radius * (1.15 + CGFloat(i) * 0.18) * listen
                var path = Path()
                path.addEllipse(in: CGRect(x: center.x - ring, y: center.y - ring, width: ring * 2, height: ring * 2))
                context.stroke(path, with: .color(color.opacity(0.35 - Double(i) * 0.08)), lineWidth: 1.4)
            }
        }

        let confirming = state == "confirming"
        let coreColor = confirming ? Color.orange : color
        let core = Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
        context.fill(
            core,
            with: .radialGradient(
                Gradient(colors: [.white.opacity(0.95), coreColor, coreColor.opacity(0.75)]),
                center: CGPoint(x: center.x - radius * 0.28, y: center.y - radius * 0.32),
                startRadius: 1,
                endRadius: radius * 1.15
            )
        )

        if client.bot.tier == "root" || confirming {
            var ring = Path()
            ring.addEllipse(in: CGRect(x: center.x - radius * 1.18, y: center.y - radius * 1.18, width: radius * 2.36, height: radius * 2.36))
            context.stroke(ring, with: .color(confirming ? Color.orange.opacity(0.95) : color.opacity(0.7)), lineWidth: confirming ? 2.4 : 1.6)
        } else {
            let diamond = radius * 0.22
            var path = Path()
            path.move(to: CGPoint(x: center.x, y: center.y - diamond))
            path.addLine(to: CGPoint(x: center.x + diamond, y: center.y))
            path.addLine(to: CGPoint(x: center.x, y: center.y + diamond))
            path.addLine(to: CGPoint(x: center.x - diamond, y: center.y))
            path.closeSubpath()
            context.fill(path, with: .color(.white.opacity(0.55)))
        }
    }
}

extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        let r = Double((value >> 16) & 0xFF) / 255
        let g = Double((value >> 8) & 0xFF) / 255
        let b = Double(value & 0xFF) / 255
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1)
    }
}
