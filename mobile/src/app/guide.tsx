// Quick guides as a half-height sheet of cards over the screen underneath: one step to a card, a
// drawn phone on the left and a few words beside it, then a card of things worth knowing. Swipe,
// or tap Next; when several guides are shown, one follows the other. It opens by itself once at
// launch for guides not seen yet (`from=launch`, after the welcome and the tour), and from
// Settings → More or "How it works". Tapping above the sheet closes it, like Skip.
import { router, useLocalSearchParams } from "expo-router";
import { X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Extrapolation,
  FadeIn,
  interpolate,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GUIDES, guidesFor, type Guide, type GuideCard } from "@/components/guides";
import { Phone } from "@/components/phone";
import { Button, Icon, IconButton, Txt } from "@/components/ui";
import { usePrefs } from "@/lib/prefs";

type Page = { guide: Guide; card: GuideCard; step: number; steps: number };

function pagesOf(guides: Guide[]): Page[] {
  return guides.flatMap((guide) => {
    const steps = guide.cards.filter((c) => c.kind === "step").length;
    let step = 0;
    return guide.cards.map((card) => {
      if (card.kind === "step") step += 1;
      return { guide, card, step, steps };
    });
  });
}

/** The sheet takes about half the screen, within these bounds (the phone's own inset is added). */
const SHEET_SHARE = 0.56;
const SHEET_MIN = 460;
const SHEET_MAX = 600;
/** The grabber, the title row, and the dots and buttons at the bottom. */
const GRABBER = 18;
const TOP_BAR = 48;
const BOTTOM_BAR = 92;

/** One card. Cards either side of the one in front shrink and fade a little as they're swiped. */
function Card({
  page,
  index,
  width,
  height,
  scrollX,
}: {
  page: Page;
  index: number;
  width: number;
  height: number;
  scrollX: SharedValue<number>;
}) {
  // The card is 8 shorter than the page, and the phone has 12 above and below it.
  const phoneHeight = height - 8 - 24;
  const style = useAnimatedStyle(() => {
    const at = scrollX.get() / width;
    const range = [index - 1, index, index + 1];
    return {
      opacity: interpolate(at, range, [0.4, 1, 0.4], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(at, range, [0.92, 1, 0.92], Extrapolation.CLAMP) }],
    };
  });
  const { card } = page;
  return (
    <View style={{ width, height }} className="px-5 py-1">
      <Animated.View style={[{ flex: 1 }, style]}>
        {card.kind === "step" ? (
          <View className="flex-1 flex-row items-center gap-4 overflow-hidden rounded-[28px] bg-surface py-3 pl-4 pr-5">
            <Phone height={phoneHeight} dark={card.dark}>
              {card.screen}
            </Phone>
            <View className="flex-1">
              <Txt weight="semibold" tone="accent" className="text-xs uppercase" style={{ letterSpacing: 0.8 }}>
                Step {page.step} of {page.steps}
              </Txt>
              <Txt weight="semibold" className="mt-1.5 text-lg leading-6">
                {card.title}
              </Txt>
              <Txt tone="muted" className="mt-2 text-sm leading-5">
                {card.text}
              </Txt>
            </View>
          </View>
        ) : (
          <View className="flex-1 overflow-hidden rounded-[28px] bg-surface">
            <ScrollView contentContainerClassName="px-5 py-5" showsVerticalScrollIndicator={false}>
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-full bg-accent-soft">
                  <Icon icon={page.guide.icon} size={20} tone="accent" />
                </View>
                <Txt weight="semibold" className="text-xl">
                  {card.title}
                </Txt>
              </View>
              {card.tips.map((tip, i) => (
                <View key={i} className="mt-4 flex-row gap-3">
                  <View className="mt-0.5">
                    <Icon icon={tip.icon} size={18} tone="accent" />
                  </View>
                  <Txt tone="muted" className="flex-1 text-sm leading-5">
                    {tip.text}
                  </Txt>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

export default function GuideDeck() {
  const { ids, from } = useLocalSearchParams<{ ids?: string; from?: string }>();
  const launch = from === "launch";
  const guides = useMemo(() => {
    const named = guidesFor(ids);
    return named.length ? named : GUIDES;
  }, [ids]);
  const pages = useMemo(() => pagesOf(guides), [guides]);
  const prefs = usePrefs();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetHeight = Math.round(Math.min(SHEET_MAX, Math.max(SHEET_MIN, height * SHEET_SHARE))) + insets.bottom;
  const pageHeight = sheetHeight - insets.bottom - GRABBER - TOP_BAR - BOTTOM_BAR;
  const list = useRef<FlatList<Page>>(null);
  const scrollX = useSharedValue(0);
  const [index, setIndex] = useState(0);

  // Shown at launch, the guides count as seen once the sheet closes, however it's closed (Done,
  // Skip, a tap above it, Android's back). Closed by a restart instead, they come back next launch.
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  });
  useEffect(() => {
    if (!launch) return;
    return () => {
      const seen = new Set([...prefsRef.current.guidesSeen, ...guides.map((g) => g.id)]);
      prefsRef.current.update({ guidesSeen: [...seen] });
    };
  }, [launch, guides]);

  const page = pages[Math.min(index, pages.length - 1)];
  const next = pages[index + 1];
  const ofGuide = pages.filter((p) => p.guide === page.guide);
  const at = ofGuide.indexOf(page);

  function go(to: number) {
    const target = Math.max(0, Math.min(pages.length - 1, to));
    setIndex(target);
    list.current?.scrollToOffset({ offset: target * width, animated: true });
  }

  const close = () => router.back();
  const label = !next ? "Done" : next.guide !== page.guide ? `Next: ${next.guide.title}` : "Next";

  return (
    <View className="flex-1 justify-end">
      <Animated.View entering={FadeIn.duration(220)} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.5)" }]}>
        <Pressable onPress={close} accessibilityLabel="Close" className="flex-1" />
      </Animated.View>

      <Animated.View entering={SlideInDown.duration(320)} style={{ height: sheetHeight }}>
        <View className="flex-1 rounded-t-[28px] bg-bg" style={{ paddingBottom: insets.bottom }}>
          <View className="items-center" style={{ height: GRABBER }}>
            <View className="mt-2 h-1 w-10 rounded-full bg-line" />
          </View>

          <View className="flex-row items-center justify-between pl-5 pr-2" style={{ height: TOP_BAR }}>
            <View className="flex-1 flex-row items-center gap-2.5">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-soft">
                <Icon icon={page.guide.icon} size={16} tone="accent" />
              </View>
              <Txt weight="semibold" className="text-base" numberOfLines={1}>
                {page.guide.title}
              </Txt>
              {launch ? (
                <View className="rounded-full bg-brand px-2 py-0.5">
                  <Txt weight="semibold" tone="onBrand" className="text-xs">
                    New
                  </Txt>
                </View>
              ) : null}
            </View>
            {launch ? (
              <Pressable
                onPress={close}
                accessibilityRole="button"
                hitSlop={8}
                className="h-11 justify-center px-3 active:opacity-60"
              >
                <Txt weight="medium" tone="muted" className="text-base">
                  Skip
                </Txt>
              </Pressable>
            ) : (
              <IconButton icon={X} label="Close" onPress={close} tone="muted" />
            )}
          </View>

          <View style={{ height: pageHeight }}>
            <FlatList
              ref={list}
              data={pages}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(p, i) => `${p.guide.id}-${i}`}
              renderItem={({ item, index: i }) => (
                <Card page={item} index={i} width={width} height={pageHeight} scrollX={scrollX} />
              )}
              onScroll={(e) => scrollX.set(e.nativeEvent.contentOffset.x)}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              initialNumToRender={2}
              windowSize={3}
            />
          </View>

          <View className="px-5 pt-3" style={{ height: BOTTOM_BAR }}>
            <View className="flex-row justify-center gap-1.5" accessibilityLabel={`Card ${at + 1} of ${ofGuide.length}`}>
              {ofGuide.map((p, i) => (
                <View key={i} className={`h-2 rounded-full ${i === at ? "w-6 bg-brand" : "w-2 bg-line"}`} />
              ))}
            </View>
            <View className="mt-3 flex-row gap-3">
              {index > 0 ? <Button label="Back" variant="secondary" onPress={() => go(index - 1)} className="flex-1" /> : null}
              <Button label={label} onPress={() => (next ? go(index + 1) : close())} className="flex-1" />
            </View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}
