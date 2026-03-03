import Foundation

public enum LlamaClawRemindersCommand: String, Codable, Sendable {
    case list = "reminders.list"
    case add = "reminders.add"
}

public enum LlamaClawReminderStatusFilter: String, Codable, Sendable {
    case incomplete
    case completed
    case all
}

public struct LlamaClawRemindersListParams: Codable, Sendable, Equatable {
    public var status: LlamaClawReminderStatusFilter?
    public var limit: Int?

    public init(status: LlamaClawReminderStatusFilter? = nil, limit: Int? = nil) {
        self.status = status
        self.limit = limit
    }
}

public struct LlamaClawRemindersAddParams: Codable, Sendable, Equatable {
    public var title: String
    public var dueISO: String?
    public var notes: String?
    public var listId: String?
    public var listName: String?

    public init(
        title: String,
        dueISO: String? = nil,
        notes: String? = nil,
        listId: String? = nil,
        listName: String? = nil)
    {
        self.title = title
        self.dueISO = dueISO
        self.notes = notes
        self.listId = listId
        self.listName = listName
    }
}

public struct LlamaClawReminderPayload: Codable, Sendable, Equatable {
    public var identifier: String
    public var title: String
    public var dueISO: String?
    public var completed: Bool
    public var listName: String?

    public init(
        identifier: String,
        title: String,
        dueISO: String? = nil,
        completed: Bool,
        listName: String? = nil)
    {
        self.identifier = identifier
        self.title = title
        self.dueISO = dueISO
        self.completed = completed
        self.listName = listName
    }
}

public struct LlamaClawRemindersListPayload: Codable, Sendable, Equatable {
    public var reminders: [LlamaClawReminderPayload]

    public init(reminders: [LlamaClawReminderPayload]) {
        self.reminders = reminders
    }
}

public struct LlamaClawRemindersAddPayload: Codable, Sendable, Equatable {
    public var reminder: LlamaClawReminderPayload

    public init(reminder: LlamaClawReminderPayload) {
        self.reminder = reminder
    }
}
