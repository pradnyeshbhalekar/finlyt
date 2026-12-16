// Quick guides (Settings → More): numbered steps, each with a small drawn phone showing what the
// screen looks like. The pictures are made up, with no real payment, bank or person in them, and
// follow the app's theme. The one thing to tap has a brand-coloured ring and a pointing hand.
import { BatteryFull, Pointer, Signal, Wifi, type LucideIcon } from "lucide-react-native";
import { useEffect, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useTheme } from "@/lib/theme";

import { Icon, Txt } from "./ui";

/** The phone's outer width. Its screen is PHONE_W - 14 wide. */
export const PHONE_W = 236;
export const SCREEN_W = PHONE_W - 14;

export function GuideIntro({ children }: { children: ReactNode }) {
  return (
    <Txt tone="muted" className="text-base leading-6">
      {children}
    </Txt>
  );
}

/** One numbered step: a title, a line or two, and the picture under it. */
export function GuideStep({
  n,
  title,
  text,
  children,
}: {
  n: number;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <Animated.View entering={FadeInDown.delay(60 * n).duration(320)} className="mt-9">
      <View className="flex-row items-center gap-3">
        <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-soft">
          <Txt weight="semibold" tone="accent" className="text-base">
            {n}
          </Txt>
        </View>
        <Txt weight="semibold" className="flex-1 text-lg">
          {title}
        </Txt>
      </View>
      <Txt tone="muted" className="ml-11 mt-1 text-base leading-6">
        {text}
      </Txt>
      {children}
    </Animated.View>
  );
}

/** "Good to know": short lines with an icon each, in a card under the steps. */
export function GuideNotes({ items }: { items: { icon: LucideIcon; text: string }[] }) {
  return (
    <View className="mt-10 rounded-3xl bg-surface p-5">
      <Txt weight="semibold" className="text-base">
        Good to know
      </Txt>
      {items.map((item, i) => (
        <View key={i} className="mt-3 flex-row gap-3">
          <View className="mt-0.5">
            <Icon icon={item.icon} size={18} tone="accent" />
          </View>
          <Txt tone="muted" className="flex-1 text-sm" style={{ lineHeight: 20 }}>
            {item.text}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** Small text inside a drawn screen. */
export function MockText({
  children,
  size = 10,
  weight = "regular",
  tone = "fg",
  color,
  center = false,
  lines = 1,
  style,
}: {
  children: ReactNode;
  size?: number;
  weight?: "regular" | "medium" | "semibold" | "bold";
  tone?: "fg" | "muted" | "faint" | "accent" | "onBrand";
  color?: string;
  center?: boolean;
  lines?: number;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Txt
      weight={weight}
      tone={tone}
      numberOfLines={lines}
      style={[{ fontSize: size, lineHeight: Math.round(size * 1.3) }, center && { textAlign: "center" }, color ? { color } : null, style]}
    >
      {children}
    </Txt>
  );
}

/** A grey bar standing in for text that doesn't matter here. */
export function MockLine({ width, height = 5, className = "" }: { width: number; height?: number; className?: string }) {
  return <View className={`rounded-full bg-line ${className}`} style={{ width, height }} />;
}

/**
 * A drawn phone: frame, status bar, screen and the gesture bar. `dark` paints the screen black
 * whatever the theme, for screens that are always dark (a camera). Hidden from screen readers:
 * the step's words say the same thing.
 */
export function Phone({ children, height = 360, dark = false }: { children: ReactNode; height?: number; dark?: boolean }) {
  const { colors } = useTheme();
  const ink = dark ? "#FFFFFF" : colors.fg;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="mt-5 self-center rounded-[34px] border border-line bg-surface"
      style={{ width: PHONE_W, padding: 6 }}
    >
      <View className="overflow-hidden rounded-[28px]" style={{ height, backgroundColor: dark ? "#0A0A0A" : colors.bg }}>
        <View className="flex-row items-center justify-between px-5 pb-1 pt-2.5">
          <MockText size={10} weight="semibold" color={ink}>
            9:41
          </MockText>
          <View className="flex-row items-center gap-1">
            <Signal size={10} color={ink} strokeWidth={2.2} />
            <Wifi size={10} color={ink} strokeWidth={2.2} />
            <BatteryFull size={12} color={ink} strokeWidth={2} />
          </View>
        </View>
        <View className="flex-1">{children}</View>
        <View className="items-center pb-2 pt-1">
          <View className="h-1 w-16 rounded-full" style={{ backgroundColor: dark ? "#3A3A3A" : colors.line }} />
        </View>
      </View>
    </View>
  );
}

const HAND_AT = { corner: { right: -9, bottom: -15 }, side: { right: -16, bottom: -8 } };

/**
 * Marks the thing to tap: a ring in the brand colour that softly pulses outward, and a pointing
 * hand at its corner. No pulse when the phone asks for less motion.
 */
export function Tap({
  children,
  radius = 999,
  hand = "corner",
}: {
  children: ReactNode;
  radius?: number;
  /** Where the hand points from: the bottom-right corner, further to the side (clear of a name under an icon), or none. */
  hand?: "corner" | "side" | false;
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
    transform: [{ scale: 1 + 0.16 * pulse.get() }],
  }));

  const ring = { borderRadius: radius, borderWidth: 2, borderColor: colors.accent };
  return (
    <View>
      <View style={[ring, { padding: 2 }]}>{children}</View>
      {reduced ? null : <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, ring, wave]} />}
      {hand ? (
        <View pointerEvents="none" style={{ position: "absolute", ...HAND_AT[hand] }}>
          <Pointer size={22} color={colors.fg} fill={colors.bg} strokeWidth={1.6} />
        </View>
      ) : null}
    </View>
  );
}
