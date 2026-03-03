import Foundation

public enum LlamaClawCameraCommand: String, Codable, Sendable {
    case list = "camera.list"
    case snap = "camera.snap"
    case clip = "camera.clip"
}

public enum LlamaClawCameraFacing: String, Codable, Sendable {
    case back
    case front
}

public enum LlamaClawCameraImageFormat: String, Codable, Sendable {
    case jpg
    case jpeg
}

public enum LlamaClawCameraVideoFormat: String, Codable, Sendable {
    case mp4
}

public struct LlamaClawCameraSnapParams: Codable, Sendable, Equatable {
    public var facing: LlamaClawCameraFacing?
    public var maxWidth: Int?
    public var quality: Double?
    public var format: LlamaClawCameraImageFormat?
    public var deviceId: String?
    public var delayMs: Int?

    public init(
        facing: LlamaClawCameraFacing? = nil,
        maxWidth: Int? = nil,
        quality: Double? = nil,
        format: LlamaClawCameraImageFormat? = nil,
        deviceId: String? = nil,
        delayMs: Int? = nil)
    {
        self.facing = facing
        self.maxWidth = maxWidth
        self.quality = quality
        self.format = format
        self.deviceId = deviceId
        self.delayMs = delayMs
    }
}

public struct LlamaClawCameraClipParams: Codable, Sendable, Equatable {
    public var facing: LlamaClawCameraFacing?
    public var durationMs: Int?
    public var includeAudio: Bool?
    public var format: LlamaClawCameraVideoFormat?
    public var deviceId: String?

    public init(
        facing: LlamaClawCameraFacing? = nil,
        durationMs: Int? = nil,
        includeAudio: Bool? = nil,
        format: LlamaClawCameraVideoFormat? = nil,
        deviceId: String? = nil)
    {
        self.facing = facing
        self.durationMs = durationMs
        self.includeAudio = includeAudio
        self.format = format
        self.deviceId = deviceId
    }
}
