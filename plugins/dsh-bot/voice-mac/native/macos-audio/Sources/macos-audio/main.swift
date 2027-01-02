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

/// Downmix multi-channel capture to mono. Voice processing on Apple Silicon
/// commonly delivers 3 channels; feeding that buffer to a mono converter
/// zeroes the samples. Prefer channel 0 when it has energy, otherwise mix
/// the live channels.
func downmixToMono(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    let frames = Int(buffer.frameLength)
    let channels = Int(buffer.format.channelCount)
    guard frames > 0, channels > 0 else { return nil }
    guard let format = AVAudioFormat(
        commonFormat: .pcmFormatFloat32,
        sampleRate: buffer.format.sampleRate,
        channels: 1,
        interleaved: false
    ), let mono = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength) else {
        return nil
    }
    mono.frameLength = buffer.frameLength
    guard let dst = mono.floatChannelData?[0] else { return nil }

    var planes: [[Float]] = Array(repeating: [Float](repeating: 0, count: frames), count: channels)
    if let floats = buffer.floatChannelData {
        if buffer.format.isInterleaved {
            let src = floats[0]
            for frame in 0..<frames {
                for channel in 0..<channels {
                    planes[channel][frame] = src[frame * channels + channel]
                }
            }
        } else {
            for channel in 0..<channels {
                let src = floats[channel]
                for frame in 0..<frames { planes[channel][frame] = src[frame] }
            }
        }
    } else if let ints = buffer.int16ChannelData {
        if buffer.format.isInterleaved {
            let src = ints[0]
            for frame in 0..<frames {
                for channel in 0..<channels {
                    planes[channel][frame] = Float(src[frame * channels + channel]) / 32768
                }
            }
        } else {
            for channel in 0..<channels {
                let src = ints[channel]
                for frame in 0..<frames { planes[channel][frame] = Float(src[frame]) / 32768 }
            }
        }
    } else {
        return nil
    }

    func rms(_ samples: [Float]) -> Float {
        guard !samples.isEmpty else { return 0 }
        var sum: Float = 0
        for sample in samples { sum += sample * sample }
        return sqrt(sum / Float(samples.count))
    }

    let silence: Float = 1e-4
    let energies = planes.map(rms)
    var live: [Int] = []
    for (index, energy) in energies.enumerated() where energy > silence {
        live.append(index)
    }
    let pick: [Int]
    if live.isEmpty {
        pick = [0]
    } else if energies[0] > silence {
        pick = [0]
    } else {
        pick = live
    }
    if pick.count == 1 {
        let src = planes[pick[0]]
        for frame in 0..<frames { dst[frame] = src[frame] }
    } else {
        let scale = 1 / Float(pick.count)
        for frame in 0..<frames {
            var sum: Float = 0
            for index in pick { sum += planes[index][frame] }
            dst[frame] = sum * scale
        }
    }
    return mono
}

func peak(of buffer: AVAudioPCMBuffer) -> Float {
    let frames = Int(buffer.frameLength)
    let channels = Int(buffer.format.channelCount)
    var peak: Float = 0
    if let floats = buffer.floatChannelData {
        if buffer.format.isInterleaved {
            let src = floats[0]
            for i in 0..<(frames * channels) { peak = max(peak, abs(src[i])) }
        } else {
            for channel in 0..<channels {
                let src = floats[channel]
                for frame in 0..<frames { peak = max(peak, abs(src[frame])) }
            }
        }
    } else if let ints = buffer.int16ChannelData {
        if buffer.format.isInterleaved {
            let src = ints[0]
            for i in 0..<(frames * channels) { peak = max(peak, abs(Float(src[i]) / 32768)) }
        } else {
            for channel in 0..<channels {
                let src = ints[channel]
                for frame in 0..<frames { peak = max(peak, abs(Float(src[frame]) / 32768)) }
            }
        }
    }
    return peak
}

func makeThreeChannelFormat() -> AVAudioFormat? {
    // AVAudioFormat(commonFormat:sampleRate:channels:interleaved:) returns nil
    // for 3 channels because macOS has no standard 3-channel layout.
    if let layout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | 3) {
        return AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48000, interleaved: false, channelLayout: layout)
    }
    return AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: 3, interleaved: true)
}

func makeThreeChannelFixture() -> AVAudioPCMBuffer? {
    guard let format = makeThreeChannelFormat(),
          let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 480) else {
        return nil
    }
    buffer.frameLength = 480
    if format.isInterleaved, let data = buffer.floatChannelData?[0] {
        for frame in 0..<480 {
            data[frame * 3] = sin(Float(frame) * 0.1) * 0.4
            data[frame * 3 + 1] = 0
            data[frame * 3 + 2] = 0
        }
        return buffer
    }
    guard let data = buffer.floatChannelData else { return nil }
    for frame in 0..<480 {
        data[0][frame] = sin(Float(frame) * 0.1) * 0.4
        data[1][frame] = 0
        data[2][frame] = 0
    }
    return buffer
}

final class DuplexEngine: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let sampleRate: Double
    private let targetFormat: AVAudioFormat
    private var converter: AVAudioConverter?
    private var converterInput: AVAudioFormat?
    private let playQueue = DispatchQueue(label: "dsh.macos-audio.play")
    private var playing = false
    private var sawInputSignal = false
    private var sawOutputSignal = false
    private var silentConvertedFrames = 0

    init(sampleRate: Double) throws {
        self.sampleRate = sampleRate
        guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true) else {
            throw AudioHelperError.message("unable to create 16-bit mono format")
        }
        self.targetFormat = format
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        if ProcessInfo.processInfo.environment["DSH_AUDIO_VOICE_PROCESSING"] == "1" {
            try engine.inputNode.setVoiceProcessingEnabled(true)
            if ProcessInfo.processInfo.environment["DSH_AUDIO_AGC"] == "0" {
                engine.inputNode.isVoiceProcessingAGCEnabled = false
            }
            FileHandle.standardError.write(Data("macos-audio voice processing enabled=\(engine.inputNode.isVoiceProcessingEnabled) agc=\(engine.inputNode.isVoiceProcessingAGCEnabled)\n".utf8))
        } else {
            // On split input/output setups (USB mic + Bluetooth speaker) the
            // system voice unit adds AGC gain and its echo filter only
            // converges slowly, making TTS echo louder than the raw mic.
            FileHandle.standardError.write(Data("macos-audio voice processing off (raw mic)\n".utf8))
        }
        let input = engine.inputNode
        let inputFormat = input.outputFormat(forBus: 0)
        FileHandle.standardError.write(Data("macos-audio input format channels=\(inputFormat.channelCount) rate=\(inputFormat.sampleRate) interleaved=\(inputFormat.isInterleaved)\n".utf8))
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

    private func converter(for format: AVAudioFormat) -> AVAudioConverter? {
        if let converter, let converterInput, converterInput == format { return converter }
        converter = AVAudioConverter(from: format, to: targetFormat)
        converterInput = format
        return converter
    }

    private func emit(_ buffer: AVAudioPCMBuffer) {
        let rawPeak = peak(of: buffer)
        if rawPeak >= 0.01 { sawInputSignal = true }
        guard let mono = downmixToMono(buffer) else {
            failCapture("macos-audio could not downmix \(buffer.format.channelCount)-channel input")
        }
        let monoPeak = peak(of: mono)
        if rawPeak >= 0.01 && monoPeak < 1e-6 {
            silentConvertedFrames += 1
            if silentConvertedFrames >= 8 {
                failCapture("macos-audio capture conversion produced silence while the microphone had signal (\(buffer.format.channelCount) channels)")
            }
            return
        }
        silentConvertedFrames = 0
        guard let converter = converter(for: mono.format) else { return }
        let ratio = targetFormat.sampleRate / mono.format.sampleRate
        let capacity = AVAudioFrameCount(Double(mono.frameLength) * ratio) + 32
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
            return mono
        }
        guard error == nil, converted.frameLength > 0, let channel = converted.int16ChannelData?[0] else { return }
        // Widen before abs(): abs(Int16.min) traps with arithmetic overflow
        // in Swift and used to crash the whole duplex helper on a clipped
        // microphone sample (SIGTRAP / EXC_BREAKPOINT).
        var outputPeak = 0
        for i in 0..<Int(converted.frameLength) {
            outputPeak = max(outputPeak, abs(Int(channel[i])))
        }
        if outputPeak > 32 { sawOutputSignal = true }
        if sawInputSignal && !sawOutputSignal && rawPeak >= 0.01 && outputPeak == 0 {
            silentConvertedFrames += 1
            if silentConvertedFrames >= 8 {
                failCapture("macos-audio resampled capture is silent while the microphone had signal")
            }
        }
        let data = Data(bytes: channel, count: Int(converted.frameLength) * 2)
        FileHandle.standardOutput.write(data)
    }
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(2)
}

func failCapture(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(3)
}

let args = CommandLine.arguments
let command = args.count > 1 ? args[1] : "duplex"
let sampleRate = args.count > 2 ? (Double(args[2]) ?? 16000) : 16000

if command == "downmix-self-test" {
    guard let fixture = makeThreeChannelFixture(), let mono = downmixToMono(fixture) else {
        fail("macos-audio downmix-self-test could not build a 3-channel buffer")
    }
    let monoPeak = peak(of: mono)
    if monoPeak < 0.1 {
        failCapture("macos-audio 3-channel downmix produced silence (peak \(monoPeak))")
    }
    FileHandle.standardError.write(Data("macos-audio 3-channel downmix ok peak=\(monoPeak)\n".utf8))
    exit(0)
}

if command == "peak-self-test" {
    let samples: [Int16] = [-32768, 32767, -5, 0]
    var peak = 0
    for sample in samples { peak = max(peak, abs(Int(sample))) }
    if peak != 32768 {
        fail("macos-audio Int16 peak self-test failed peak=\(peak)")
    }
    FileHandle.standardError.write(Data("macos-audio Int16 peak self-test ok peak=\(peak)\n".utf8))
    exit(0)
}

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
    fail("usage: macos-audio <duplex|capture|check|downmix-self-test> [sampleRate]")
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
