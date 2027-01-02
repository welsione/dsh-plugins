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
final class OrbClient {
    var state: String = "idle" { didSet { onChange?() } }
    var bot = BotMeta() { didSet { onChange?() } }
    var bots: [BotMeta] = [] { didSet { onChange?() } }
    var amplitude: Double = 0.35 { didSet { onChange?() } }
    var connected = false { didSet { onChange?() } }
    var pending: PendingConfirm? { didSet { onChange?() } }
    var lastEvent: String = "" { didSet { onChange?() } }
    var onChange: (() -> Void)?

    private var task: URLSessionWebSocketTask?

    func connect() {
        disconnect()
        Task { await connectAuthorized() }
    }

    private func connectAuthorized() async {
        do {
            let endpoint = Self.resolveEndpoint()
            var bootstrap = URLComponents()
            bootstrap.scheme = "http"
            bootstrap.host = endpoint.host
            bootstrap.port = endpoint.port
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
            socket.host = endpoint.host
            socket.port = endpoint.port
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

    private static func resolveEndpoint() -> (host: String, port: Int) {
        let env = ProcessInfo.processInfo.environment
        if let raw = env["DSH_BOT_PORT"], let port = Int(raw) {
            return ("127.0.0.1", port)
        }
        let home = env["DSH_HOME"].flatMap { $0.isEmpty ? nil : $0 }
            ?? (NSHomeDirectory() as NSString).appendingPathComponent(".dsh")
        let file = (home as NSString).appendingPathComponent("dsh-bot/local-host.json")
        if let data = try? Data(contentsOf: URL(fileURLWithPath: file)),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let port = json["port"] as? Int {
            let host = json["host"] as? String ?? "127.0.0.1"
            return (host, port)
        }
        return ("127.0.0.1", 17890)
    }
}
