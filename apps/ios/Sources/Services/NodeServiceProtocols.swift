import CoreLocation
import Foundation
import LlamaClawKit
import UIKit

typealias LlamaClawCameraSnapResult = (format: String, base64: String, width: Int, height: Int)
typealias LlamaClawCameraClipResult = (format: String, base64: String, durationMs: Int, hasAudio: Bool)

protocol CameraServicing: Sendable {
    func listDevices() async -> [CameraController.CameraDeviceInfo]
    func snap(params: LlamaClawCameraSnapParams) async throws -> LlamaClawCameraSnapResult
    func clip(params: LlamaClawCameraClipParams) async throws -> LlamaClawCameraClipResult
}

protocol ScreenRecordingServicing: Sendable {
    func record(
        screenIndex: Int?,
        durationMs: Int?,
        fps: Double?,
        includeAudio: Bool?,
        outPath: String?) async throws -> String
}

@MainActor
protocol LocationServicing: Sendable {
    func authorizationStatus() -> CLAuthorizationStatus
    func accuracyAuthorization() -> CLAccuracyAuthorization
    func ensureAuthorization(mode: LlamaClawLocationMode) async -> CLAuthorizationStatus
    func currentLocation(
        params: LlamaClawLocationGetParams,
        desiredAccuracy: LlamaClawLocationAccuracy,
        maxAgeMs: Int?,
        timeoutMs: Int?) async throws -> CLLocation
    func startLocationUpdates(
        desiredAccuracy: LlamaClawLocationAccuracy,
        significantChangesOnly: Bool) -> AsyncStream<CLLocation>
    func stopLocationUpdates()
    func startMonitoringSignificantLocationChanges(onUpdate: @escaping @Sendable (CLLocation) -> Void)
    func stopMonitoringSignificantLocationChanges()
}

@MainActor
protocol DeviceStatusServicing: Sendable {
    func status() async throws -> LlamaClawDeviceStatusPayload
    func info() -> LlamaClawDeviceInfoPayload
}

protocol PhotosServicing: Sendable {
    func latest(params: LlamaClawPhotosLatestParams) async throws -> LlamaClawPhotosLatestPayload
}

protocol ContactsServicing: Sendable {
    func search(params: LlamaClawContactsSearchParams) async throws -> LlamaClawContactsSearchPayload
    func add(params: LlamaClawContactsAddParams) async throws -> LlamaClawContactsAddPayload
}

protocol CalendarServicing: Sendable {
    func events(params: LlamaClawCalendarEventsParams) async throws -> LlamaClawCalendarEventsPayload
    func add(params: LlamaClawCalendarAddParams) async throws -> LlamaClawCalendarAddPayload
}

protocol RemindersServicing: Sendable {
    func list(params: LlamaClawRemindersListParams) async throws -> LlamaClawRemindersListPayload
    func add(params: LlamaClawRemindersAddParams) async throws -> LlamaClawRemindersAddPayload
}

protocol MotionServicing: Sendable {
    func activities(params: LlamaClawMotionActivityParams) async throws -> LlamaClawMotionActivityPayload
    func pedometer(params: LlamaClawPedometerParams) async throws -> LlamaClawPedometerPayload
}

struct WatchMessagingStatus: Sendable, Equatable {
    var supported: Bool
    var paired: Bool
    var appInstalled: Bool
    var reachable: Bool
    var activationState: String
}

struct WatchQuickReplyEvent: Sendable, Equatable {
    var replyId: String
    var promptId: String
    var actionId: String
    var actionLabel: String?
    var sessionKey: String?
    var note: String?
    var sentAtMs: Int?
    var transport: String
}

struct WatchNotificationSendResult: Sendable, Equatable {
    var deliveredImmediately: Bool
    var queuedForDelivery: Bool
    var transport: String
}

protocol WatchMessagingServicing: AnyObject, Sendable {
    func status() async -> WatchMessagingStatus
    func setReplyHandler(_ handler: (@Sendable (WatchQuickReplyEvent) -> Void)?)
    func sendNotification(
        id: String,
        params: LlamaClawWatchNotifyParams) async throws -> WatchNotificationSendResult
}

extension CameraController: CameraServicing {}
extension ScreenRecordService: ScreenRecordingServicing {}
extension LocationService: LocationServicing {}
