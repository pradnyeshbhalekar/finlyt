// "Reading that…" on Home while Finlyt reads a note: the coin in the middle of a plain card,
// happily jumping (the user asked for it centred and hopping), with the words under it. It slides
// in, and the answer card takes its place.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { SLOW_NOTE } from "@/lib/reply-alert";

import { Coin } from "./brand";
import { Txt } from "./ui";

const COIN = 56;
const HEIGHT = 18; // how high it jumps
const UP_MS = 260;
const DOWN_MS = 220;
const REST_MS = 140;

/** A happy coin that hops, squashes a little as it lands, and casts a shadow that shrinks as it rises. */
export function JumpingCoin() {
  const reduced = useReducedMotion();
  const lift = useSharedValue(0); // 0 on the ground, 1 at the top
  const squash = useSharedValue(0); // 1 just as it lands

  useEffect(() => {
    if (reduced) return;
    lift.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: UP_MS, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: DOWN_MS, easing: Easing.in(Easing.quad) }),
          withTiming(0, { duration: REST_MS }),
        ),
        -1,
      ),
    );
    squash.set(
      withRepeat(
        withSequence(
          withDelay(UP_MS + DOWN_MS, withTiming(1, { duration: 70 })),
          withTiming(0, { duration: REST_MS - 70 }),
        ),
        -1,
      ),
    );
  }, [reduced, lift, squash]);

  const coin = useAnimatedStyle(() => ({
    transform: [
      { translateY: -lift.get() * HEIGHT + squash.get() * 3 },
      { scaleX: 1 + squash.get() * 0.12 },
      { scaleY: 1 - squash.get() * 0.12 },
      // A little tilt on the way up, like a happy bounce.
      { rotate: `${lift.get() * -8}deg` },
    ],
  }));
  const shadow = useAnimatedStyle(() => ({
    opacity: 0.18 - lift.get() * 0.1,
    transform: [{ scaleX: 1 - lift.get() * 0.35 }],
  }));

  return (
    <View className="items-center" style={{ paddingTop: HEIGHT }}>
      <Animated.View style={coin}>
        <Coin size={COIN} mood="happy" variant="bare" />
      </Animated.View>
      <Animated.View className="mt-1 rounded-full bg-fg" style={[{ width: COIN * 0.6, height: 6 }, shadow]} />
    </View>
  );
}

export function ReadingCard({ slow, label = "Reading that…" }: { slow: boolean; label?: string }) {
  return (
    <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOut.duration(150)} className="mt-6 rounded-3xl bg-surface">
      <View className="items-center px-4 py-5">
        <JumpingCoin />
        <Txt tone="muted" className="mt-3 text-center">
          {label}
        </Txt>
        {slow ? (
          <Txt tone="faint" className="mt-0.5 text-center text-sm">
            {SLOW_NOTE}
          </Txt>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Just after a save: the same coin, hopping in the middle, with what was saved under it. */
export function SavedCard({ message }: { message: string }) {
  return (
    <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOut.duration(250)} className="mt-6 rounded-3xl bg-surface">
      <View className="items-center px-4 py-5">
        <JumpingCoin />
        <Txt weight="semibold" className="mt-3 text-center">
          {message}
        </Txt>
      </View>
    </Animated.View>
  );
}
