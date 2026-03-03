import Foundation
import LlamaClawKit

extension NodeAppModel {
    static func normalizeWatchNotifyParams(_ params: LlamaClawWatchNotifyParams) -> LlamaClawWatchNotifyParams {
        var normalized = params
        normalized.title = params.title.trimmingCharacters(in: .whitespacesAndNewlines)
        normalized.body = params.body.trimmingCharacters(in: .whitespacesAndNewlines)
        normalized.promptId = self.trimmedOrNil(params.promptId)
        normalized.sessionKey = self.trimmedOrNil(params.sessionKey)
        normalized.kind = self.trimmedOrNil(params.kind)
        normalized.details = self.trimmedOrNil(params.details)
        normalized.priority = self.normalizedWatchPriority(params.priority, risk: params.risk)
        normalized.risk = self.normalizedWatchRisk(params.risk, priority: normalized.priority)

        let normalizedActions = self.normalizeWatchActions(
            params.actions,
            kind: normalized.kind,
            promptId: normalized.promptId)
        normalized.actions = normalizedActions.isEmpty ? nil : normalizedActions
        return normalized
    }

    static func normalizeWatchActions(
        _ actions: [LlamaClawWatchAction]?,
        kind: String?,
        promptId: String?) -> [LlamaClawWatchAction]
    {
        let provided = (actions ?? []).compactMap { action -> LlamaClawWatchAction? in
            let id = action.id.trimmingCharacters(in: .whitespacesAndNewlines)
            let label = action.label.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !id.isEmpty, !label.isEmpty else { return nil }
            return LlamaClawWatchAction(
                id: id,
                label: label,
                style: self.trimmedOrNil(action.style))
        }
        if !provided.isEmpty {
            return Array(provided.prefix(4))
        }

        // Only auto-insert quick actions when this is a prompt/decision flow.
        guard promptId?.isEmpty == false else {
            return []
        }

        let normalizedKind = kind?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        if normalizedKind.contains("approval") || normalizedKind.contains("approve") {
            return [
                LlamaClawWatchAction(id: "approve", label: "Approve"),
                LlamaClawWatchAction(id: "decline", label: "Decline", style: "destructive"),
                LlamaClawWatchAction(id: "open_phone", label: "Open iPhone"),
                LlamaClawWatchAction(id: "escalate", label: "Escalate"),
            ]
        }

        return [
            LlamaClawWatchAction(id: "done", label: "Done"),
            LlamaClawWatchAction(id: "snooze_10m", label: "Snooze 10m"),
            LlamaClawWatchAction(id: "open_phone", label: "Open iPhone"),
            LlamaClawWatchAction(id: "escalate", label: "Escalate"),
        ]
    }

    static func normalizedWatchRisk(
        _ risk: LlamaClawWatchRisk?,
        priority: LlamaClawNotificationPriority?) -> LlamaClawWatchRisk?
    {
        if let risk { return risk }
        switch priority {
        case .passive:
            return .low
        case .active:
            return .medium
        case .timeSensitive:
            return .high
        case nil:
            return nil
        }
    }

    static func normalizedWatchPriority(
        _ priority: LlamaClawNotificationPriority?,
        risk: LlamaClawWatchRisk?) -> LlamaClawNotificationPriority?
    {
        if let priority { return priority }
        switch risk {
        case .low:
            return .passive
        case .medium:
            return .active
        case .high:
            return .timeSensitive
        case nil:
            return nil
        }
    }

    static func trimmedOrNil(_ value: String?) -> String? {
        let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }
}
