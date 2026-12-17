// The in-app camera (expo-camera), only in builds that have it (0.1.10 on). Loaded only then:
// importing expo-camera on a phone without its native side would crash the app.
import { requireOptionalNativeModule } from "expo";

type CameraModule = typeof import("expo-camera");

export const camera: CameraModule | null = requireOptionalNativeModule("ExpoCamera")
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("expo-camera") as CameraModule)
  : null;
