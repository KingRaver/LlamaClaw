import Foundation

public enum LlamaClawChatTransportEvent: Sendable {
    case health(ok: Bool)
    case tick
    case chat(LlamaClawChatEventPayload)
    case agent(LlamaClawAgentEventPayload)
    case seqGap
}

public protocol LlamaClawChatTransport: Sendable {
    func requestHistory(sessionKey: String) async throws -> LlamaClawChatHistoryPayload
    func sendMessage(
        sessionKey: String,
        message: String,
        thinking: String,
        idempotencyKey: String,
        attachments: [LlamaClawChatAttachmentPayload]) async throws -> LlamaClawChatSendResponse

    func abortRun(sessionKey: String, runId: String) async throws
    func listSessions(limit: Int?) async throws -> LlamaClawChatSessionsListResponse

    func requestHealth(timeoutMs: Int) async throws -> Bool
    func events() -> AsyncStream<LlamaClawChatTransportEvent>

    func setActiveSessionKey(_ sessionKey: String) async throws
}

extension LlamaClawChatTransport {
    public func setActiveSessionKey(_: String) async throws {}

    public func abortRun(sessionKey _: String, runId _: String) async throws {
        throw NSError(
            domain: "LlamaClawChatTransport",
            code: 0,
            userInfo: [NSLocalizedDescriptionKey: "chat.abort not supported by this transport"])
    }

    public func listSessions(limit _: Int?) async throws -> LlamaClawChatSessionsListResponse {
        throw NSError(
            domain: "LlamaClawChatTransport",
            code: 0,
            userInfo: [NSLocalizedDescriptionKey: "sessions.list not supported by this transport"])
    }
}
