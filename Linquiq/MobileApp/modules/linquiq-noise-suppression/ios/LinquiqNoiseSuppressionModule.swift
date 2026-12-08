
import ExpoModulesCore
import AVFoundation

public class LinquiqNoiseSuppressionModule: Module {
  private var engine: AVAudioEngine?
  private var recordingFile: AVAudioFile?
  private var recordingURL: URL?

  public func definition() -> ModuleDefinition {
    Name("LinquiqNoiseSuppression")

    AsyncFunction("startRecording") { () throws -> String in
      guard self.engine == nil else {
        throw NSError(
          domain: "LinquiqNoiseSuppression",
          code: 1,
          userInfo: [NSLocalizedDescriptionKey: "Already recording"]
        )
      }

      let session = AVAudioSession.sharedInstance()
      try session.setCategory(
        .playAndRecord,
        mode: .voiceChat,
        options: [.defaultToSpeaker]
      )
      try session.setActive(true)

      let audioEngine = AVAudioEngine()
      let input = audioEngine.inputNode

      // Enable Apple's built-in voice processing.
      try input.setVoiceProcessingEnabled(true)

      let inputFormat = input.outputFormat(forBus: 0)

      guard inputFormat.sampleRate > 0,
            let targetFormat = AVAudioFormat(
              commonFormat: .pcmFormatFloat32,
              sampleRate: 16000,
              channels: 1,
              interleaved: false
            ),
            let converter = AVAudioConverter(
              from: inputFormat,
              to: targetFormat
            ) else {
        throw NSError(
          domain: "LinquiqNoiseSuppression",
          code: 2,
          userInfo: [NSLocalizedDescriptionKey: "Unsupported audio format"]
        )
      }

      let url = FileManager.default.temporaryDirectory
        .appendingPathComponent("linquiq_\(UUID().uuidString).wav")

      let settings: [String: Any] = [
        AVFormatIDKey: Int(kAudioFormatLinearPCM),
        AVSampleRateKey: 16000.0,
        AVNumberOfChannelsKey: 1,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false
      ]

      let file = try AVAudioFile(
        forWriting: url,
        settings: settings,
        commonFormat: .pcmFormatFloat32,
        interleaved: false
      )

      input.installTap(
        onBus: 0,
        bufferSize: 2048,
        format: inputFormat
      ) { buffer, _ in

        let capacity = AVAudioFrameCount(
          ceil(
            Double(buffer.frameLength) *
            targetFormat.sampleRate /
            inputFormat.sampleRate
          ) + 256
        )

        guard let converted = AVAudioPCMBuffer(
          pcmFormat: targetFormat,
          frameCapacity: capacity
        ) else {
          return
        }

        var suppliedInput = false
        var conversionError: NSError?

        converter.convert(
          to: converted,
          error: &conversionError
        ) { _, status in
          if suppliedInput {
            status.pointee = .noDataNow
            return nil
          }

          suppliedInput = true
          status.pointee = .haveData
          return buffer
        }

        if let conversionError = conversionError {
          NSLog("Linquiq audio conversion error: \(conversionError)")
          return
        }

        if converted.frameLength > 0 {
          do {
            try file.write(from: converted)
          } catch {
            NSLog("Linquiq audio write error: \(error)")
          }
        }
      }

      do {
        audioEngine.prepare()
        try audioEngine.start()
      } catch {
        input.removeTap(onBus: 0)
        try? FileManager.default.removeItem(at: url)
        throw error
      }

      self.engine = audioEngine
      self.recordingFile = file
      self.recordingURL = url

      return url.absoluteString
    }

    AsyncFunction("stopRecording") { () throws -> String in
      guard let audioEngine = self.engine,
            let url = self.recordingURL else {
        throw NSError(
          domain: "LinquiqNoiseSuppression",
          code: 3,
          userInfo: [NSLocalizedDescriptionKey: "No active recording"]
        )
      }

      audioEngine.stop()
      audioEngine.inputNode.removeTap(onBus: 0)
      audioEngine.reset()

      self.engine = nil
      self.recordingFile = nil
      self.recordingURL = nil

      try? AVAudioSession.sharedInstance().setActive(
        false,
        options: .notifyOthersOnDeactivation
      )

      return url.absoluteString
    }
  }
}
