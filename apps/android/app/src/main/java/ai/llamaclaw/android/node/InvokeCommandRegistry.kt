package ai.llamaclaw.android.node

import ai.llamaclaw.android.protocol.LlamaClawCalendarCommand
import ai.llamaclaw.android.protocol.LlamaClawCanvasA2UICommand
import ai.llamaclaw.android.protocol.LlamaClawCanvasCommand
import ai.llamaclaw.android.protocol.LlamaClawCameraCommand
import ai.llamaclaw.android.protocol.LlamaClawCapability
import ai.llamaclaw.android.protocol.LlamaClawContactsCommand
import ai.llamaclaw.android.protocol.LlamaClawDeviceCommand
import ai.llamaclaw.android.protocol.LlamaClawLocationCommand
import ai.llamaclaw.android.protocol.LlamaClawMotionCommand
import ai.llamaclaw.android.protocol.LlamaClawNotificationsCommand
import ai.llamaclaw.android.protocol.LlamaClawPhotosCommand
import ai.llamaclaw.android.protocol.LlamaClawScreenCommand
import ai.llamaclaw.android.protocol.LlamaClawSmsCommand
import ai.llamaclaw.android.protocol.LlamaClawSystemCommand

data class NodeRuntimeFlags(
  val cameraEnabled: Boolean,
  val locationEnabled: Boolean,
  val smsAvailable: Boolean,
  val voiceWakeEnabled: Boolean,
  val motionActivityAvailable: Boolean,
  val motionPedometerAvailable: Boolean,
  val debugBuild: Boolean,
)

enum class InvokeCommandAvailability {
  Always,
  CameraEnabled,
  LocationEnabled,
  SmsAvailable,
  MotionActivityAvailable,
  MotionPedometerAvailable,
  DebugBuild,
}

enum class NodeCapabilityAvailability {
  Always,
  CameraEnabled,
  LocationEnabled,
  SmsAvailable,
  VoiceWakeEnabled,
  MotionAvailable,
}

data class NodeCapabilitySpec(
  val name: String,
  val availability: NodeCapabilityAvailability = NodeCapabilityAvailability.Always,
)

data class InvokeCommandSpec(
  val name: String,
  val requiresForeground: Boolean = false,
  val availability: InvokeCommandAvailability = InvokeCommandAvailability.Always,
)

object InvokeCommandRegistry {
  val capabilityManifest: List<NodeCapabilitySpec> =
    listOf(
      NodeCapabilitySpec(name = LlamaClawCapability.Canvas.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.Screen.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.Device.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.Notifications.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.System.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.AppUpdate.rawValue),
      NodeCapabilitySpec(
        name = LlamaClawCapability.Camera.rawValue,
        availability = NodeCapabilityAvailability.CameraEnabled,
      ),
      NodeCapabilitySpec(
        name = LlamaClawCapability.Sms.rawValue,
        availability = NodeCapabilityAvailability.SmsAvailable,
      ),
      NodeCapabilitySpec(
        name = LlamaClawCapability.VoiceWake.rawValue,
        availability = NodeCapabilityAvailability.VoiceWakeEnabled,
      ),
      NodeCapabilitySpec(
        name = LlamaClawCapability.Location.rawValue,
        availability = NodeCapabilityAvailability.LocationEnabled,
      ),
      NodeCapabilitySpec(name = LlamaClawCapability.Photos.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.Contacts.rawValue),
      NodeCapabilitySpec(name = LlamaClawCapability.Calendar.rawValue),
      NodeCapabilitySpec(
        name = LlamaClawCapability.Motion.rawValue,
        availability = NodeCapabilityAvailability.MotionAvailable,
      ),
    )

  val all: List<InvokeCommandSpec> =
    listOf(
      InvokeCommandSpec(
        name = LlamaClawCanvasCommand.Present.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasCommand.Hide.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasCommand.Navigate.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasCommand.Eval.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasCommand.Snapshot.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasA2UICommand.Push.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasA2UICommand.PushJSONL.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawCanvasA2UICommand.Reset.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawScreenCommand.Record.rawValue,
        requiresForeground = true,
      ),
      InvokeCommandSpec(
        name = LlamaClawSystemCommand.Notify.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawCameraCommand.List.rawValue,
        requiresForeground = true,
        availability = InvokeCommandAvailability.CameraEnabled,
      ),
      InvokeCommandSpec(
        name = LlamaClawCameraCommand.Snap.rawValue,
        requiresForeground = true,
        availability = InvokeCommandAvailability.CameraEnabled,
      ),
      InvokeCommandSpec(
        name = LlamaClawCameraCommand.Clip.rawValue,
        requiresForeground = true,
        availability = InvokeCommandAvailability.CameraEnabled,
      ),
      InvokeCommandSpec(
        name = LlamaClawLocationCommand.Get.rawValue,
        availability = InvokeCommandAvailability.LocationEnabled,
      ),
      InvokeCommandSpec(
        name = LlamaClawDeviceCommand.Status.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawDeviceCommand.Info.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawDeviceCommand.Permissions.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawDeviceCommand.Health.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawNotificationsCommand.List.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawNotificationsCommand.Actions.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawPhotosCommand.Latest.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawContactsCommand.Search.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawContactsCommand.Add.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawCalendarCommand.Events.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawCalendarCommand.Add.rawValue,
      ),
      InvokeCommandSpec(
        name = LlamaClawMotionCommand.Activity.rawValue,
        availability = InvokeCommandAvailability.MotionActivityAvailable,
      ),
      InvokeCommandSpec(
        name = LlamaClawMotionCommand.Pedometer.rawValue,
        availability = InvokeCommandAvailability.MotionPedometerAvailable,
      ),
      InvokeCommandSpec(
        name = LlamaClawSmsCommand.Send.rawValue,
        availability = InvokeCommandAvailability.SmsAvailable,
      ),
      InvokeCommandSpec(
        name = "debug.logs",
        availability = InvokeCommandAvailability.DebugBuild,
      ),
      InvokeCommandSpec(
        name = "debug.ed25519",
        availability = InvokeCommandAvailability.DebugBuild,
      ),
      InvokeCommandSpec(name = "app.update"),
    )

  private val byNameInternal: Map<String, InvokeCommandSpec> = all.associateBy { it.name }

  fun find(command: String): InvokeCommandSpec? = byNameInternal[command]

  fun advertisedCapabilities(flags: NodeRuntimeFlags): List<String> {
    return capabilityManifest
      .filter { spec ->
        when (spec.availability) {
          NodeCapabilityAvailability.Always -> true
          NodeCapabilityAvailability.CameraEnabled -> flags.cameraEnabled
          NodeCapabilityAvailability.LocationEnabled -> flags.locationEnabled
          NodeCapabilityAvailability.SmsAvailable -> flags.smsAvailable
          NodeCapabilityAvailability.VoiceWakeEnabled -> flags.voiceWakeEnabled
          NodeCapabilityAvailability.MotionAvailable -> flags.motionActivityAvailable || flags.motionPedometerAvailable
        }
      }
      .map { it.name }
  }

  fun advertisedCommands(flags: NodeRuntimeFlags): List<String> {
    return all
      .filter { spec ->
        when (spec.availability) {
          InvokeCommandAvailability.Always -> true
          InvokeCommandAvailability.CameraEnabled -> flags.cameraEnabled
          InvokeCommandAvailability.LocationEnabled -> flags.locationEnabled
          InvokeCommandAvailability.SmsAvailable -> flags.smsAvailable
          InvokeCommandAvailability.MotionActivityAvailable -> flags.motionActivityAvailable
          InvokeCommandAvailability.MotionPedometerAvailable -> flags.motionPedometerAvailable
          InvokeCommandAvailability.DebugBuild -> flags.debugBuild
        }
      }
      .map { it.name }
  }
}
