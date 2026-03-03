package ai.llamaclaw.android.node

import ai.llamaclaw.android.protocol.LlamaClawCalendarCommand
import ai.llamaclaw.android.protocol.LlamaClawCameraCommand
import ai.llamaclaw.android.protocol.LlamaClawCapability
import ai.llamaclaw.android.protocol.LlamaClawContactsCommand
import ai.llamaclaw.android.protocol.LlamaClawDeviceCommand
import ai.llamaclaw.android.protocol.LlamaClawLocationCommand
import ai.llamaclaw.android.protocol.LlamaClawMotionCommand
import ai.llamaclaw.android.protocol.LlamaClawNotificationsCommand
import ai.llamaclaw.android.protocol.LlamaClawPhotosCommand
import ai.llamaclaw.android.protocol.LlamaClawSmsCommand
import ai.llamaclaw.android.protocol.LlamaClawSystemCommand
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InvokeCommandRegistryTest {
  private val coreCapabilities =
    setOf(
      LlamaClawCapability.Canvas.rawValue,
      LlamaClawCapability.Screen.rawValue,
      LlamaClawCapability.Device.rawValue,
      LlamaClawCapability.Notifications.rawValue,
      LlamaClawCapability.System.rawValue,
      LlamaClawCapability.AppUpdate.rawValue,
      LlamaClawCapability.Photos.rawValue,
      LlamaClawCapability.Contacts.rawValue,
      LlamaClawCapability.Calendar.rawValue,
    )

  private val optionalCapabilities =
    setOf(
      LlamaClawCapability.Camera.rawValue,
      LlamaClawCapability.Location.rawValue,
      LlamaClawCapability.Sms.rawValue,
      LlamaClawCapability.VoiceWake.rawValue,
      LlamaClawCapability.Motion.rawValue,
    )

  private val coreCommands =
    setOf(
      LlamaClawDeviceCommand.Status.rawValue,
      LlamaClawDeviceCommand.Info.rawValue,
      LlamaClawDeviceCommand.Permissions.rawValue,
      LlamaClawDeviceCommand.Health.rawValue,
      LlamaClawNotificationsCommand.List.rawValue,
      LlamaClawNotificationsCommand.Actions.rawValue,
      LlamaClawSystemCommand.Notify.rawValue,
      LlamaClawPhotosCommand.Latest.rawValue,
      LlamaClawContactsCommand.Search.rawValue,
      LlamaClawContactsCommand.Add.rawValue,
      LlamaClawCalendarCommand.Events.rawValue,
      LlamaClawCalendarCommand.Add.rawValue,
      "app.update",
    )

  private val optionalCommands =
    setOf(
      LlamaClawCameraCommand.Snap.rawValue,
      LlamaClawCameraCommand.Clip.rawValue,
      LlamaClawCameraCommand.List.rawValue,
      LlamaClawLocationCommand.Get.rawValue,
      LlamaClawMotionCommand.Activity.rawValue,
      LlamaClawMotionCommand.Pedometer.rawValue,
      LlamaClawSmsCommand.Send.rawValue,
    )

  private val debugCommands = setOf("debug.logs", "debug.ed25519")

  @Test
  fun advertisedCapabilities_respectsFeatureAvailability() {
    val capabilities = InvokeCommandRegistry.advertisedCapabilities(defaultFlags())

    assertContainsAll(capabilities, coreCapabilities)
    assertMissingAll(capabilities, optionalCapabilities)
  }

  @Test
  fun advertisedCapabilities_includesFeatureCapabilitiesWhenEnabled() {
    val capabilities =
      InvokeCommandRegistry.advertisedCapabilities(
        defaultFlags(
          cameraEnabled = true,
          locationEnabled = true,
          smsAvailable = true,
          voiceWakeEnabled = true,
          motionActivityAvailable = true,
          motionPedometerAvailable = true,
        ),
      )

    assertContainsAll(capabilities, coreCapabilities + optionalCapabilities)
  }

  @Test
  fun advertisedCommands_respectsFeatureAvailability() {
    val commands = InvokeCommandRegistry.advertisedCommands(defaultFlags())

    assertContainsAll(commands, coreCommands)
    assertMissingAll(commands, optionalCommands + debugCommands)
  }

  @Test
  fun advertisedCommands_includesFeatureCommandsWhenEnabled() {
    val commands =
      InvokeCommandRegistry.advertisedCommands(
        defaultFlags(
          cameraEnabled = true,
          locationEnabled = true,
          smsAvailable = true,
          motionActivityAvailable = true,
          motionPedometerAvailable = true,
          debugBuild = true,
        ),
      )

    assertContainsAll(commands, coreCommands + optionalCommands + debugCommands)
  }

  @Test
  fun advertisedCommands_onlyIncludesSupportedMotionCommands() {
    val commands =
      InvokeCommandRegistry.advertisedCommands(
        NodeRuntimeFlags(
          cameraEnabled = false,
          locationEnabled = false,
          smsAvailable = false,
          voiceWakeEnabled = false,
          motionActivityAvailable = true,
          motionPedometerAvailable = false,
          debugBuild = false,
        ),
      )

    assertTrue(commands.contains(LlamaClawMotionCommand.Activity.rawValue))
    assertFalse(commands.contains(LlamaClawMotionCommand.Pedometer.rawValue))
  }

  private fun defaultFlags(
    cameraEnabled: Boolean = false,
    locationEnabled: Boolean = false,
    smsAvailable: Boolean = false,
    voiceWakeEnabled: Boolean = false,
    motionActivityAvailable: Boolean = false,
    motionPedometerAvailable: Boolean = false,
    debugBuild: Boolean = false,
  ): NodeRuntimeFlags =
    NodeRuntimeFlags(
      cameraEnabled = cameraEnabled,
      locationEnabled = locationEnabled,
      smsAvailable = smsAvailable,
      voiceWakeEnabled = voiceWakeEnabled,
      motionActivityAvailable = motionActivityAvailable,
      motionPedometerAvailable = motionPedometerAvailable,
      debugBuild = debugBuild,
    )

  private fun assertContainsAll(actual: List<String>, expected: Set<String>) {
    expected.forEach { value -> assertTrue(actual.contains(value)) }
  }

  private fun assertMissingAll(actual: List<String>, forbidden: Set<String>) {
    forbidden.forEach { value -> assertFalse(actual.contains(value)) }
  }
}
