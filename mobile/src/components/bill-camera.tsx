// Scan a bill with Finlyt's own camera, full screen, in the style of Scan & pay's scanner: the bill
// fits a tall frame, the shutter takes it, then Retake or Use this (and up to three pages for a
// long bill). Google's document scanner is still one tap away for its auto-cropping. Mounted once
// by the root layout; lib/bill-camera opens it and hears back.
import type { CameraView as CameraViewType } from "expo-camera";
import { Image } from "expo-image";
import { Flashlight, FlashlightOff, Receipt, X } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { billCamera, MAX_PAGES, useBillCameraOpen } from "@/lib/bill-camera";
import { camera } from "@/lib/camera";
import { BRAND, WHITE } from "@/lib/theme";

import { DocScanner } from "../../modules/doc-scanner";
import { Button, Icon, Txt, type IconType } from "./ui";

const DIM = "rgba(0,0,0,0.62)";
const SOFT_WHITE = "rgba(255,255,255,0.78)";

function RoundButton({ icon, label, onPress }: { icon: IconType; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
      style={{ backgroundColor: "rgba(255,255,255,0.16)" }}
    >
      <Icon icon={icon} size={22} color={WHITE} />
    </Pressable>
  );
}

export function BillCameraHost() {
  const open = useBillCameraOpen();
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={() => billCamera.finish(null)}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* Only while it's up, so the camera is let go as soon as it closes. */}
      {open ? <BillCamera /> : <View className="flex-1 bg-black" />}
    </Modal>
  );
}

function BillCamera() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const ref = useRef<ComponentRef<typeof CameraViewType>>(null);
  const permission = camera?.useCameraPermissions();
  const [status, ask] = permission ?? [null, null];
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pages kept so far, and the photo just taken (waiting for Retake or Use this).
  const [pages, setPages] = useState<string[]>([]);
  const [shot, setShot] = useState<string | null>(null);

  // A bill is tall: the frame is as wide as the screen allows, a little taller than wide.
  const frameW = width - 48;
  const frameH = Math.round(Math.min(height * 0.56, frameW * 1.4));

  useEffect(() => {
    if (status && !status.granted && status.canAskAgain) void ask?.();
  }, [status, ask]);

  if (!camera) return null;
  const { CameraView } = camera;
  const granted = status?.granted === true;
  const denied = status !== null && !status.granted && !status.canAskAgain;

  async function take() {
    if (!ref.current || !ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const picture = await ref.current.takePictureAsync({ quality: 0.8 });
      setShot(picture.uri);
    } catch (e) {
      setError((e as Error).message || "The photo didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  /** The photo taken, smaller (as a shared picture is), so the upload is quick. */
  async function keep(uri: string): Promise<string> {
    try {
      return DocScanner ? await DocScanner.shrink(uri) : uri;
    } catch {
      return uri;
    }
  }

  async function use(another: boolean) {
    if (!shot) return;
    setBusy(true);
    const next = [...pages, await keep(shot)];
    setBusy(false);
    setShot(null);
    if (another && next.length < MAX_PAGES) setPages(next);
    else billCamera.finish(next);
  }

  const pageNote = pages.length ? `Page ${pages.length + 1} of up to ${MAX_PAGES}` : null;

  return (
    <View className="flex-1 bg-black">
      {granted ? (
        <CameraView
          ref={ref}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          onCameraReady={() => setReady(true)}
          onMountError={({ message }) => setError(message)}
        />
      ) : null}

      {/* The dimmed frame around the bill, what to do above it, the shutter below. */}
      <View style={StyleSheet.absoluteFill}>
        <View className="flex-1 items-center justify-end px-8 pb-5" style={{ backgroundColor: DIM }}>
          <Txt weight="semibold" tone="onBrand" className="text-center text-xl">
            {shot ? "Can you read it?" : "Fit the bill inside the frame"}
          </Txt>
          <Txt className="mt-1 text-center text-sm leading-5" style={{ color: SOFT_WHITE }}>
            {shot
              ? "The total and the items should be sharp."
              : (pageNote ?? "Lay it flat, in good light. A long bill can take a few photos.")}
          </Txt>
        </View>
        <View className="flex-row" style={{ height: frameH }}>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
          <View style={{ width: frameW }} className="items-center justify-center overflow-hidden rounded-3xl">
            {shot ? (
              <Image source={{ uri: shot }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : granted ? (
              [
                { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 24 },
                { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 24 },
                { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 24 },
                { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 24 },
              ].map((corner, i) => (
                <View key={i} pointerEvents="none" style={{ position: "absolute", width: 44, height: 44, borderColor: WHITE, ...corner }} />
              ))
            ) : (
              <View className="items-center px-8">
                <Icon icon={Receipt} size={36} color={WHITE} />
                <Txt tone="onBrand" className="mt-3 text-center text-sm leading-5">
                  {denied
                    ? "Finlyt can't use the camera. Allow it in settings, or use Google's scanner."
                    : "Allow the camera to scan a bill."}
                </Txt>
                {denied ? (
                  <Button label="Open settings" variant="secondary" onPress={() => void Linking.openSettings()} className="mt-4 self-stretch" />
                ) : null}
              </View>
            )}
          </View>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
        </View>

        <View className="flex-1 justify-end px-6" style={{ backgroundColor: DIM, paddingBottom: insets.bottom + 16 }}>
          {error ? (
            <Txt className="mb-3 text-center text-sm" style={{ color: "#FF8A80" }}>
              {error}
            </Txt>
          ) : null}

          {shot ? (
            <View>
              <View className="flex-row gap-3">
                <Pressable
                  onPress={() => setShot(null)}
                  disabled={busy}
                  accessibilityRole="button"
                  className="h-14 flex-1 items-center justify-center rounded-full border-2 active:opacity-70"
                  style={{ borderColor: "rgba(255,255,255,0.5)" }}
                >
                  <Txt weight="semibold" tone="onBrand" className="text-base">
                    Retake
                  </Txt>
                </Pressable>
                <Pressable
                  onPress={() => void use(false)}
                  disabled={busy}
                  accessibilityRole="button"
                  className="h-14 flex-1 items-center justify-center rounded-full active:opacity-80"
                  style={{ backgroundColor: BRAND }}
                >
                  {busy ? (
                    <ActivityIndicator color={WHITE} />
                  ) : (
                    <Txt weight="semibold" tone="onBrand" className="text-base">
                      {pages.length ? `Use ${pages.length + 1} photos` : "Use this"}
                    </Txt>
                  )}
                </Pressable>
              </View>
              {pages.length + 1 < MAX_PAGES ? (
                <Pressable onPress={() => void use(true)} disabled={busy} accessibilityRole="button" className="mt-3 self-center px-2 py-1 active:opacity-70">
                  <Txt weight="medium" className="text-sm" style={{ color: SOFT_WHITE }}>
                    + Add another page
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View>
              <View className="flex-row items-center justify-between">
                {/* The pages kept so far: the last one, with how many. */}
                <View style={{ width: 64 }}>
                  {pages.length ? (
                    <View>
                      <Image source={{ uri: pages[pages.length - 1] }} style={{ width: 48, height: 64, borderRadius: 8 }} contentFit="cover" />
                      <View className="absolute h-6 w-6 items-center justify-center rounded-full bg-brand" style={{ right: 4, top: -8 }}>
                        <Txt weight="bold" tone="onBrand" className="text-xs">
                          {pages.length}
                        </Txt>
                      </View>
                    </View>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => void take()}
                  disabled={!granted || !ready || busy}
                  accessibilityRole="button"
                  accessibilityLabel="Take the photo"
                  className="h-20 w-20 items-center justify-center rounded-full active:opacity-80"
                  style={{ borderWidth: 4, borderColor: WHITE, opacity: granted && ready ? 1 : 0.4 }}
                >
                  <View className="h-16 w-16 items-center justify-center rounded-full bg-white">
                    {busy ? <ActivityIndicator color={BRAND} /> : null}
                  </View>
                </Pressable>
                <View style={{ width: 64 }} className="items-end">
                  {pages.length ? (
                    <Pressable onPress={() => billCamera.finish(pages)} accessibilityRole="button" hitSlop={8} className="px-1 py-2 active:opacity-70">
                      <Txt weight="semibold" tone="onBrand" className="text-base">
                        Done
                      </Txt>
                    </Pressable>
                  ) : null}
                </View>
              </View>
              {DocScanner ? (
                <Pressable onPress={() => billCamera.finish("google")} accessibilityRole="button" className="mt-4 self-center px-2 py-1 active:opacity-70">
                  <Txt weight="medium" className="text-sm" style={{ color: SOFT_WHITE }}>
                    Use Google&apos;s scanner
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      </View>

      {/* Close and the torch, over the top. */}
      <View className="absolute flex-row justify-between" style={{ top: insets.top + 8, left: 16, right: 16 }}>
        <RoundButton icon={X} label="Close the camera" onPress={() => billCamera.finish(null)} />
        {granted && !shot ? (
          <RoundButton
            icon={torch ? FlashlightOff : Flashlight}
            label={torch ? "Turn the torch off" : "Turn the torch on"}
            onPress={() => setTorch((on) => !on)}
          />
        ) : null}
      </View>
    </View>
  );
}
