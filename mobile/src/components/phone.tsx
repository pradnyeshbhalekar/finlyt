// A drawn Android phone for the quick guides (app/guide.tsx). The screen inside is laid out at a
// real phone's size (392 × 850, like most Android phones) with the app's own type and components, and then the whole phone,
// bezel, punch-hole camera, side keys and all, is scaled down to fit the card, so it reads like a
// photo of the phone. Nothing in it can be tapped, and screen readers skip it: the card's words
// say the same thing.
import { BatteryFull, Pointer, Signal, Wifi } from "lucide-react-native";
import { useEffect, type ReactNode } from "react";
import { Image, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { BRAND, useTheme } from "@/lib/theme";

import { Txt } from "./ui";

export const SCREEN_W = 392;
export const SCREEN_H = 850;
/** The status bar's height; a screen's content starts under it. */
export const STATUS_H = 36;

const BEZEL = 10;
const EDGE = 1.5;
const BODY_W = SCREEN_W + 2 * BEZEL;
const BODY_H = SCREEN_H + 2 * BEZEL;
/** How far the power and volume keys stand out on the right. */
const KEYS = 4;
const FRAME = "#0E0F12";
const METAL = "#3B3D44";

/** Lays `children` out at `width` × `height` and shows them `scale` times the size. */
function Scaled({ scale, width, height, children }: { scale: number; width: number; height: number; children: ReactNode }) {
  return (
    <View style={{ width: width * scale, height: height * scale }}>
      <View
        style={{
          width,
          height,
          transform: [{ scale }],
          transformOrigin: "top left",
        }}
      >
        {children}
      </View>
    </View>
  );
}

/** The width of a phone drawn `height` tall. */
export function phoneWidth(height: number) {
  return ((BODY_W + KEYS) * height) / BODY_H;
}

/** The time, a punch-hole camera in the middle, and signal, wifi and battery. */
function StatusBar({ ink }: { ink: string }) {
  return (
    <>
      <View className="absolute left-0 right-0 top-0 flex-row items-center justify-between px-6" style={{ height: STATUS_H }}>
        <Txt weight="semibold" style={{ color: ink, fontSize: 14 }}>
          9:41
        </Txt>
        <View className="flex-row items-center gap-1.5">
          <Signal size={15} color={ink} strokeWidth={2.2} />
          <Wifi size={15} color={ink} strokeWidth={2.2} />
          <BatteryFull size={19} color={ink} strokeWidth={1.9} />
        </View>
      </View>
      <View
        style={{
          position: "absolute",
          top: 11,
          left: SCREEN_W / 2 - 7,
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: "#050505",
          borderWidth: 2,
          borderColor: "#1C1C1F",
        }}
      />
    </>
  );
}

/**
 * A screen without the phone around it: the status bar, the screen and the gesture bar. `dark`
 * keeps it black whatever the theme (a camera). The screen's content starts under the status bar;
 * something that covers the whole screen (a share menu's shade) can reach up with top: -STATUS_H.
 */
export function ScreenShot({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  const { colors } = useTheme();
  const ink = dark ? "#FFFFFF" : colors.fg;
  return (
    <View
      style={{
        width: SCREEN_W,
        height: SCREEN_H,
        overflow: "hidden",
        backgroundColor: dark ? "#000000" : colors.bg,
      }}
    >
      <View
        style={{
          position: "absolute",
          top: STATUS_H,
          left: 0,
          right: 0,
          bottom: 0,
        }}
      >
        {children}
      </View>
      <StatusBar ink={ink} />
      <View
        style={{
          position: "absolute",
          bottom: 8,
          left: SCREEN_W / 2 - 60,
          width: 120,
          height: 5,
          borderRadius: 3,
          backgroundColor: ink,
          opacity: 0.45,
        }}
      />
    </View>
  );
}

/** A phone, `height` tall, showing `children` on its screen. */
export function Phone({ height, dark = false, children }: { height: number; dark?: boolean; children: ReactNode }) {
  const scale = height / BODY_H;
  const key = (top: number, length: number) => (
    <View
      style={{
        position: "absolute",
        left: BODY_W - 2,
        top,
        width: KEYS + 2,
        height: length,
        borderTopRightRadius: 3,
        borderBottomRightRadius: 3,
        backgroundColor: METAL,
      }}
    />
  );
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <Scaled scale={scale} width={BODY_W + KEYS} height={BODY_H}>
        {key(160, 70)}
        {key(270, 126)}
        <View
          style={{
            width: BODY_W,
            height: BODY_H,
            borderRadius: 52,
            backgroundColor: FRAME,
            borderWidth: EDGE,
            borderColor: METAL,
            padding: BEZEL - EDGE,
          }}
        >
          <View style={{ flex: 1, borderRadius: 43, overflow: "hidden" }}>
            <ScreenShot dark={dark}>{children}</ScreenShot>
          </View>
        </View>
      </Scaled>
    </View>
  );
}

/** A screenshot of a screen, `width` wide, as a share menu or Finlyt's receipt screen shows it. */
export function Shot({ width, radius = 10, children }: { width: number; radius?: number; children: ReactNode }) {
  const scale = width / SCREEN_W;
  return (
    <View
      className="border border-line"
      style={{
        width,
        height: SCREEN_H * scale,
        borderRadius: radius,
        overflow: "hidden",
      }}
    >
      <Scaled scale={scale} width={SCREEN_W} height={SCREEN_H}>
        <ScreenShot>{children}</ScreenShot>
      </Scaled>
    </View>
  );
}

const FOREGROUND = require("../../assets/images/android-icon-foreground.png") as number;

/**
 * Finlyt's launcher icon as Android draws it in a share menu or on the home screen: the adaptive
 * icon's coin on brand blue, in a circle. Android shows the middle two thirds of the foreground.
 */
export function FinlytIcon({ size }: { size: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: BRAND,
      }}
    >
      <Image
        source={FOREGROUND}
        style={{
          position: "absolute",
          width: size * 1.5,
          height: size * 1.5,
          left: -size * 0.25,
          top: -size * 0.25,
        }}
      />
    </View>
  );
}

const HAND_AT = {
  corner: { right: -20, bottom: -30 },
  side: { right: -22, bottom: -8 },
};

/**
 * Marks the thing to tap on a drawn screen: a ring in the brand colour just outside it that softly
 * pulses outward, and a pointing hand at its corner ("side" keeps the hand clear of a name under an
 * icon). It doesn't move anything: the screen lays out as it really does. No pulse when the phone
 * asks for less motion. `radius` is the ring's.
 */
export function Tap({
  children,
  radius = 999,
  hand = "corner",
  gap = 7,
}: {
  children: ReactNode;
  radius?: number;
  hand?: "corner" | "side" | false;
  /** How far the ring sits outside the thing to tap. */
  gap?: number;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    pulse.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) }), -1));
  }, [reduced, pulse]);

  const wave = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - pulse.get()),
    transform: [{ scale: 1 + 0.12 * pulse.get() }],
  }));

  const ring = {
    position: "absolute" as const,
    top: -gap,
    left: -gap,
    right: -gap,
    bottom: -gap,
    borderRadius: radius,
    borderWidth: 3,
    borderColor: colors.accent,
  };
  return (
    <View style={{ zIndex: 10 }}>
      {children}
      <View pointerEvents="none" style={ring} />
      {reduced ? null : <Animated.View pointerEvents="none" style={[ring, wave]} />}
      {hand ? (
        <View pointerEvents="none" style={{ position: "absolute", ...HAND_AT[hand] }}>
          <Pointer size={36} color={colors.fg} fill={colors.bg} strokeWidth={1.6} />
        </View>
      ) : null}
    </View>
  );
}

/** A grey bar standing in for text that doesn't matter here. */
export function Bar({ width, height = 8, className = "" }: { width: number; height?: number; className?: string }) {
  return <View className={`rounded-full bg-line ${className}`} style={{ width, height }} />;
}
