package ai.llamaclaw.android.protocol

import org.junit.Assert.assertEquals
import org.junit.Test

class LlamaClawProtocolConstantsTest {
  @Test
  fun canvasCommandsUseStableStrings() {
    assertEquals("canvas.present", LlamaClawCanvasCommand.Present.rawValue)
    assertEquals("canvas.hide", LlamaClawCanvasCommand.Hide.rawValue)
    assertEquals("canvas.navigate", LlamaClawCanvasCommand.Navigate.rawValue)
    assertEquals("canvas.eval", LlamaClawCanvasCommand.Eval.rawValue)
    assertEquals("canvas.snapshot", LlamaClawCanvasCommand.Snapshot.rawValue)
  }

  @Test
  fun a2uiCommandsUseStableStrings() {
    assertEquals("canvas.a2ui.push", LlamaClawCanvasA2UICommand.Push.rawValue)
    assertEquals("canvas.a2ui.pushJSONL", LlamaClawCanvasA2UICommand.PushJSONL.rawValue)
    assertEquals("canvas.a2ui.reset", LlamaClawCanvasA2UICommand.Reset.rawValue)
  }

  @Test
  fun capabilitiesUseStableStrings() {
    assertEquals("canvas", LlamaClawCapability.Canvas.rawValue)
    assertEquals("camera", LlamaClawCapability.Camera.rawValue)
    assertEquals("screen", LlamaClawCapability.Screen.rawValue)
    assertEquals("voiceWake", LlamaClawCapability.VoiceWake.rawValue)
    assertEquals("location", LlamaClawCapability.Location.rawValue)
    assertEquals("sms", LlamaClawCapability.Sms.rawValue)
    assertEquals("device", LlamaClawCapability.Device.rawValue)
    assertEquals("notifications", LlamaClawCapability.Notifications.rawValue)
    assertEquals("system", LlamaClawCapability.System.rawValue)
    assertEquals("appUpdate", LlamaClawCapability.AppUpdate.rawValue)
    assertEquals("photos", LlamaClawCapability.Photos.rawValue)
    assertEquals("contacts", LlamaClawCapability.Contacts.rawValue)
    assertEquals("calendar", LlamaClawCapability.Calendar.rawValue)
    assertEquals("motion", LlamaClawCapability.Motion.rawValue)
  }

  @Test
  fun cameraCommandsUseStableStrings() {
    assertEquals("camera.list", LlamaClawCameraCommand.List.rawValue)
    assertEquals("camera.snap", LlamaClawCameraCommand.Snap.rawValue)
    assertEquals("camera.clip", LlamaClawCameraCommand.Clip.rawValue)
  }

  @Test
  fun screenCommandsUseStableStrings() {
    assertEquals("screen.record", LlamaClawScreenCommand.Record.rawValue)
  }

  @Test
  fun notificationsCommandsUseStableStrings() {
    assertEquals("notifications.list", LlamaClawNotificationsCommand.List.rawValue)
    assertEquals("notifications.actions", LlamaClawNotificationsCommand.Actions.rawValue)
  }

  @Test
  fun deviceCommandsUseStableStrings() {
    assertEquals("device.status", LlamaClawDeviceCommand.Status.rawValue)
    assertEquals("device.info", LlamaClawDeviceCommand.Info.rawValue)
    assertEquals("device.permissions", LlamaClawDeviceCommand.Permissions.rawValue)
    assertEquals("device.health", LlamaClawDeviceCommand.Health.rawValue)
  }

  @Test
  fun systemCommandsUseStableStrings() {
    assertEquals("system.notify", LlamaClawSystemCommand.Notify.rawValue)
  }

  @Test
  fun photosCommandsUseStableStrings() {
    assertEquals("photos.latest", LlamaClawPhotosCommand.Latest.rawValue)
  }

  @Test
  fun contactsCommandsUseStableStrings() {
    assertEquals("contacts.search", LlamaClawContactsCommand.Search.rawValue)
    assertEquals("contacts.add", LlamaClawContactsCommand.Add.rawValue)
  }

  @Test
  fun calendarCommandsUseStableStrings() {
    assertEquals("calendar.events", LlamaClawCalendarCommand.Events.rawValue)
    assertEquals("calendar.add", LlamaClawCalendarCommand.Add.rawValue)
  }

  @Test
  fun motionCommandsUseStableStrings() {
    assertEquals("motion.activity", LlamaClawMotionCommand.Activity.rawValue)
    assertEquals("motion.pedometer", LlamaClawMotionCommand.Pedometer.rawValue)
  }
}
