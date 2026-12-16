// Quick guides as a deck of cards: one step to a card, a drawn phone showing the screen and a few
// words under it, then a card of things worth knowing. Swipe, or tap Next; when several guides
// are shown, one follows the other. It opens by itself once at launch for guides not seen yet
// (`from=launch`, after the welcome and the tour), and from Settings → More or "How it works".
import { router, useLocalSearchParams } from "expo-router";
import { X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, useWindowDimensions, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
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

/** The tallest the phone gets, on a big screen. */
const PHONE_MAX = 560;
/** Room on a card for the step's words under the phone: a label, a title, up to four lines. */
const WORDS = 196;
/** The bar at the top, and the dots and buttons at the bottom. */
const TOP_BAR = 56;
const BOTTOM_BAR = 88;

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
  // The card is 8 shorter than the page, the phone sits 20 down, and the words go under it.
  const phoneHeight = Math.min(PHONE_MAX, height - 8 - 20 - WORDS);
  const style = useAnimatedStyle(() => {
    const at = scrollX.get() / width;
    const range = [index - 1, index, index + 1];
    return {
      opacity: interpolate(at, range, [0.4, 1, 0.4], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(at, range, [0.9, 1, 0.9], Extrapolation.CLAMP) }],
    };
  });
  const { card } = page;
  return (
    <View style={{ width, height }} className="px-5 py-1">
      <Animated.View style={[{ flex: 1 }, style]}>
        <View className="flex-1 overflow-hidden rounded-[32px] bg-surface">
          {card.kind === "step" ? (
            <>
              <View className="flex-1 items-center justify-center pt-5">
                <Phone height={phoneHeight} dark={card.dark}>
                  {card.screen}
                </Phone>
              </View>
              <View className="px-6 pb-6 pt-4">
                <Txt weight="semibold" tone="accent" className="text-xs uppercase" style={{ letterSpacing: 0.8 }}>
                  Step {page.step} of {page.steps}
                </Txt>
                <Txt weight="semibold" className="mt-1.5 text-xl">
                  {card.title}
                </Txt>
                <Txt tone="muted" className="mt-1.5 text-base leading-6">
                  {card.text}
                </Txt>
              </View>
            </>
          ) : (
            <View className="flex-1 justify-center px-6 py-8">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-accent-soft">
                <Icon icon={page.guide.icon} size={26} tone="accent" />
              </View>
              <Txt weight="semibold" className="mt-5 text-2xl">
                {card.title}
              </Txt>
              {card.tips.map((tip, i) => (
                <View key={i} className="mt-5 flex-row gap-3.5">
                  <View className="mt-0.5">
                    <Icon icon={tip.icon} size={20} tone="accent" />
                  </View>
                  <Txt tone="muted" className="flex-1 text-base leading-6">
                    {tip.text}
                  </Txt>
                </View>
              ))}
            </View>
          )}
        </View>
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
  const pageHeight = Math.floor(height - insets.top - insets.bottom - 12 - TOP_BAR - BOTTOM_BAR);
  const list = useRef<FlatList<Page>>(null);
  const scrollX = useSharedValue(0);
  const [index, setIndex] = useState(0);

  // Shown at launch, the guides count as seen once the deck closes, however it's closed (Done,
  // Skip, Android's back). Closed by a restart instead, they come back next launch.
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
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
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
          renderItem={({ item, index: i }) => <Card page={item} index={i} width={width} height={pageHeight} scrollX={scrollX} />}
          onScroll={(e) => scrollX.set(e.nativeEvent.contentOffset.x)}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          getItemLayout={(_, i) => ({
            length: width,
            offset: width * i,
            index: i,
          })}
          initialNumToRender={2}
          windowSize={3}
        />
      </View>

      <View className="px-5 pt-4" style={{ height: BOTTOM_BAR }}>
        <View className="flex-row justify-center gap-1.5" accessibilityLabel={`Card ${at + 1} of ${ofGuide.length}`}>
          {ofGuide.map((p, i) => (
            <View key={i} className={`h-2 rounded-full ${i === at ? "w-6 bg-brand" : "w-2 bg-line"}`} />
          ))}
        </View>
        <View className="mt-4 flex-row gap-3">
          {index > 0 ? <Button label="Back" variant="secondary" onPress={() => go(index - 1)} className="flex-1" /> : null}
          <Button label={label} onPress={() => (next ? go(index + 1) : close())} className="flex-1" />
        </View>
      </View>
    </View>
  );
}
