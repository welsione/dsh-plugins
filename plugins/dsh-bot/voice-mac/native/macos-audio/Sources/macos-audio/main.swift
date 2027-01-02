import AVFoundation
import Foundation

enum AudioHelperError: Error, CustomStringConvertible {
    case message(String)
    var description: String {
        switch self {
        case .message(let text): return text
        }
    }
}

final class DuplexEngine: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let sampleRate: Double
    private let targetFormat: AVAudioFormat
    private var converter: AVAudioConverter?
    private let playQueue = DispatchQueue(label: "dsh.macos-audio.play")
    private var playing = false

    init(sampleRate: Double) throws {
        self.sampleRate = sampleRate
        guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true) else {
            throw AudioHelperError.message("unable to create 16-bit mono format")
        }
        self.targetFormat = format
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        try engine.inputNode.setVoiceProcessingEnabled(true)
        let input = engine.inputNode
        let inputFormat = input.outputFormat(forBus: 0)
        converter = AVAudioConverter(from: inputFormat, to: format)
        input.installTap(onBus: 0, bufferSize: 320, format: inputFormat) { [weak self] buffer, _ in
            self?.emit(buffer)
        }
    }

    func start() throws {
        try engine.start()
        player.play()
    }

    func stop() {
        player.stop()
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    func flush() {
        playQueue.sync {
            player.stop()
            player.play()
            playing = false
        }
    }

    func play(pcm: Data) {
        playQueue.sync {
            let frames = pcm.count / 2
            guard frames > 0,
                  let buffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: AVAudioFrameCount(frames)) else { return }
            buffer.frameLength = AVAudioFrameCount(frames)
            pcm.withUnsafeBytes { raw in
                guard let src = raw.bindMemory(to: Int16.self).baseAddress,
                      let dst = buffer.int16ChannelData?[0] else { return }
                dst.update(from: src, count: frames)
            }
            player.scheduleBuffer(buffer, completionHandler: nil)
            playing = true
        }
    }

    private func emit(_ buffer: AVAudioPCMBuffer) {
        guard let converter else { return }
        let ratio = targetFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let converted = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: capacity) else { return }
        var error: NSError?
        var consumed = false
        converter.convert(to: converted, error: &error) { _, status in
            if consumed {
                status.pointee = .noDataNow
                return nil
            }
            consumed = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, converted.frameLength > 0, let channel = converted.int16ChannelData?[0] else { return }
        let data = Data(bytes: channel, count: Int(converted.frameLength) * 2)
        FileHandle.standardOutput.write(data)
    }
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(2)
}

let args = CommandLine.arguments
let command = args.count > 1 ? args[1] : "duplex"
let sampleRate = args.count > 2 ? (Double(args[2]) ?? 16000) : 16000

if command == "check" {
    do {
        let engine = try DuplexEngine(sampleRate: sampleRate)
        try engine.start()
        engine.stop()
        FileHandle.standardError.write(Data("macos-audio ready\n".utf8))
        exit(0)
    } catch {
        fail("macos-audio check failed: \(error)")
    }
}

if command != "duplex" && command != "capture" {
    fail("usage: macos-audio <duplex|capture|check> [sampleRate]")
}

let engine: DuplexEngine
do {
    engine = try DuplexEngine(sampleRate: sampleRate)
    try engine.start()
} catch {
    fail("macos-audio failed to start microphone/engine: \(error)")
}

let stdin = FileHandle.standardInput
var pending = Data()
while true {
    let chunk = stdin.availableData
    if chunk.isEmpty { break }
    pending.append(chunk)
    while true {
        guard let newline = pending.firstIndex(of: 0x0A) else { break }
        let lineData = pending.subdata(in: 0..<newline)
        pending.removeSubrange(0...newline)
        guard let line = String(data: lineData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) else { continue }
        if line == "FLUSH" || line == "STOP" {
            engine.flush()
            if line == "STOP" {
                engine.stop()
                exit(0)
            }
            continue
        }
        if line.hasPrefix("PLAY ") {
            let count = Int(line.dropFirst(5)) ?? 0
            while pending.count < count {
                let more = stdin.availableData
                if more.isEmpty { break }
                pending.append(more)
            }
            if pending.count < count { fail("macos-audio PLAY truncated") }
            let pcm = pending.subdata(in: 0..<count)
            pending.removeSubrange(0..<count)
            engine.play(pcm: pcm)
        }
    }
}

engine.stop()
