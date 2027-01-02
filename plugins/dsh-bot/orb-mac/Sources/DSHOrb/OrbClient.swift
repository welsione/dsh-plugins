import Foundation

struct BotMeta: Equatable {
    var id: String = "root"
    var name: String = "Root"
    var tier: String = "root"
    var themeColor: String = "#4D6BFE"
    var voiceId: String = "default"
    var avatarId: String = "orb"
}

struct PendingConfirm: Equatable {
    var id: String
    var text: String
}

@MainActor
final class OrbClient: ObservableObject {
    @Published var state: String = "idle"
    @Published var bot = BotMeta()
    @Published var bots: [BotMeta] = []
    @Published var amplitude: Double = 0.35
    @Published var connected = false
    @Published var pending: PendingConfirm?
    @Published var lastEvent: String = ""

    private var task: URLSessionWebSocketTask?
    private let url: URL

    init(url: URL = URL(string: "ws://127.0.0.1:17890")!) {
        self.url = url
    }

    func connect() {
        disconnect()
        Task { await connectAuthorized() }
    }

    private func connectAuthorized() async {
        do {
            var bootstrap = URLComponents()
            bootstrap.scheme = "http"
            bootstrap.host = url.host ?? "127.0.0.1"
            bootstrap.port = url.port ?? 17890
            bootstrap.path = "/api/dsh-bot/session"
            let (data, response) = try await URLSession.shared.data(from: bootstrap.url!)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                  let payload = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let token = payload["token"] as? String, !token.isEmpty else {
                connected = false
                return
            }
            var socket = URLComponents()
            socket.scheme = "ws"
            socket.host = url.host ?? "127.0.0.1"
            socket.port = url.port ?? 17890
            socket.path = "/"
            socket.queryItems = [URLQueryItem(name: "token", value: token)]
            let session = URLSession(configuration: .default)
            let task = session.webSocketTask(with: socket.url!)
            self.task = task
            task.resume()
            connected = true
            listen()
            send(["type": "status"])
        } catch {
            connected = false
        }
    }

    func disconnect() {
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        connected = false
    }

    func send(_ payload: [String: Any]) {
        guard let task else { return }
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let text = String(data: data, encoding: .utf8) else { return }
        task.send(.string(text)) { _ in }
    }

    func switchBot(_ id: String) { send(["type": "switch_bot", "target": id]) }
    func returnRoot() { send(["type": "return_root"]) }
    func sendText(_ text: String) { send(["type": "user_input", "text": text, "source": "orb"]) }
    func bargeIn() { send(["type": "barge_in"]) }
    func confirm(_ decision: String) {
        guard let pending else { return }
        send(["type": "confirm_action", "id": pending.id, "decision": decision])
    }

    private func listen() {
        task?.receive { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                switch result {
                case .failure:
                    self.connected = false
                case .success(let message):
                    if case .string(let text) = message {
                        self.handle(text)
                    }
                    self.listen()
                }
            }
        }
    }

    private func handle(_ text: String) {
        lastEvent = text
        guard let data = text.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = json["type"] as? String else { return }
        if let state = json["state"] as? String { self.state = state }
        if let bot = json["bot"] as? [String: Any] { self.bot = Self.parseBot(bot) }
        if type == "hello" || type == "status" || type == "pong",
           let status = json["status"] as? [String: Any] {
            if let state = status["state"] as? String { self.state = state }
            if let active = status["activeBot"] as? [String: Any] { self.bot = Self.parseBot(active) }
            if let list = status["bots"] as? [[String: Any]] { self.bots = list.map(Self.parseBot) }
            if let pendingList = status["pendingConfirmations"] as? [[String: Any]],
               let first = pendingList.first,
               let id = first["id"] as? String {
                let action = first["action"] as? [String: Any]
                pending = PendingConfirm(id: id, text: action?["text"] as? String ?? "")
            } else if type != "pong" {
                pending = nil
            }
        }
        if type == "confirm_request",
           let confirmation = json["confirmation"] as? [String: Any],
           let id = confirmation["id"] as? String {
            let action = confirmation["action"] as? [String: Any]
            pending = PendingConfirm(id: id, text: action?["text"] as? String ?? "")
            state = "confirming"
        }
        if type == "confirm_resolved" { pending = nil }
        if type == "audio_level" {
            let input = json["inputLevel"] as? Double ?? 0
            let output = json["outputLevel"] as? Double ?? 0
            amplitude = min(1, max(0.08, max(input, output)))
        }
        if type == "interrupt", let kind = json["kind"] as? String {
            if kind == "user_barge_in" { state = "interrupted" }
            if kind == "ai_interrupt" { state = "ai_interrupting" }
        }
        if type == "text_delta" { amplitude = min(1, amplitude + 0.08) }
        if type == "text_done" { amplitude = 0.35 }
    }

    private static func parseBot(_ raw: [String: Any]) -> BotMeta {
        BotMeta(
            id: raw["id"] as? String ?? "root",
            name: raw["name"] as? String ?? "Root",
            tier: raw["tier"] as? String ?? "workspace",
            themeColor: raw["themeColor"] as? String ?? "#4D6BFE",
            voiceId: raw["voiceId"] as? String ?? "default",
            avatarId: raw["avatarId"] as? String ?? "orb"
        )
    }
}
