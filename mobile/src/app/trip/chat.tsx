// Planning a trip's budget: a chat where Finlyt asks about every part of the trip it wasn't told
// about (it never assumes), then a card with a limit for each part. Every number on the card is
// yours to change; anything still unknown is listed, not filled in. The conversation lives in
// lib/trip-chat, so leaving the screen keeps it.
import { router, useNavigation } from "expo-router";
import { ArrowUp, Check, Mic, RotateCcw, Square } from "lucide-react-native";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";

import { FinlytSays, YouSay } from "@/components/chat-bubbles";
import { Choices } from "@/components/choices";
import { KeyboardAware } from "@/components/keyboard";
import { AmountStepper } from "@/components/steppers";
import { Button, IconButton, Txt } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { formatPaise } from "@/lib/money";
import { useSaveTrip } from "@/lib/queries";
import { SLOW_NOTE, useSlow } from "@/lib/reply-alert";
import { useDictation } from "@/lib/speech";
import { BRAND, fonts, useTheme, WHITE } from "@/lib/theme";
import { tripChat, useTripChatState } from "@/lib/trip-chat";
import { groupItems, tripDates, tripDay } from "@/lib/trips";
import type { ProposedTrip } from "@/lib/types";

/** Finlyt's budget for the trip, with each limit yours to change before you use it. */
function TripCard({ trip, saving, onUse }: { trip: ProposedTrip; saving: boolean; onUse: (trip: ProposedTrip) => void }) {
  // The parent remounts the card (new key) when Finlyt proposes a new budget, so this seeds once.
  const [limits, setLimits] = useState(() => trip.items.map((i) => i.limit_paise));
  const items = trip.items.map((item, i) => ({
    ...item,
    limit_paise: limits[i],
    // A number I changed myself is no longer Finlyt's estimate.
    estimate: item.estimate && limits[i] === item.limit_paise,
    index: i,
  }));
  const total = items.reduce((sum, i) => sum + (i.status === "to_spend" ? i.limit_paise : 0), 0);
  const toPay = total - trip.paid_paise;
  const month = trip.month ? trip.month.available_paise - toPay : null;

  return (
    <View className="mb-3 ml-9 rounded-3xl border border-line p-4">
      <Txt weight="semibold" className="text-lg">
        {trip.name}
      </Txt>
      <Txt tone="muted" className="text-sm">
        {tripDates(trip.starts_on, trip.ends_on)}
        {trip.people_known ? ` · ${trip.people} ${trip.people === 1 ? "person" : "people"}` : ""} · limits are your share
      </Txt>
      {groupItems(items).map((group) => (
        <View key={group.day ?? "trip"} className="mt-4">
          <Txt weight="medium" tone="muted" className="text-xs uppercase" style={{ letterSpacing: 0.6 }}>
            {group.day ? tripDay(group.day) : "The whole trip"}
          </Txt>
          {group.items.map((item) =>
            item.status === "sorted" ? (
              <View key={item.index} className="flex-row items-center py-2">
                <Txt className="flex-1">{item.label}</Txt>
                <Txt tone="muted" className="text-sm">
                  Sorted
                </Txt>
              </View>
            ) : (
              <AmountStepper
                key={item.index}
                label={item.label}
                hint={
                  [
                    item.estimate ? "Finlyt's estimate" : null,
                    item.paid_paise > 0 ? `${formatPaise(item.paid_paise)} already paid` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
                paise={item.limit_paise}
                min={0}
                step={5000}
                exact
                onChange={(paise) => setLimits((old) => old.map((v, i) => (i === item.index ? paise : v)))}
              />
            ),
          )}
        </View>
      ))}
      <Txt weight="medium" className="mt-4 text-sm leading-5">
        {formatPaise(total)} in all
        {trip.paid_paise > 0 ? `, ${formatPaise(trip.paid_paise)} already paid: ${formatPaise(toPay)} still to pay` : ""}.
      </Txt>
      {month !== null ? (
        <Txt tone={month < 0 ? "warn" : "muted"} className="mt-1 text-sm leading-5">
          {month >= 0
            ? `It comes out of this month's budget, which leaves ${formatPaise(month)} for everything else.`
            : `That's ${formatPaise(-month)} more than this month's budget has left.`}
        </Txt>
      ) : null}
      {trip.issues.length > 0 ? (
        <View className="mt-3">
          <Txt weight="medium" tone="warn" className="text-sm">
            Still not known
          </Txt>
          {trip.issues.map((issue, i) => (
            <Txt key={i} tone="warn" className="mt-1 text-sm leading-5">
              {issue}
            </Txt>
          ))}
          <Txt tone="muted" className="mt-1 text-xs leading-4">
            Tell Finlyt below, or use the budget and fill these in on the trip&apos;s screen. Nothing is guessed for you.
          </Txt>
        </View>
      ) : null}
      <Button
        label="Use this budget"
        icon={Check}
        onPress={() => onUse({ ...trip, items: items.map(({ index: _index, ...item }) => item) })}
        loading={saving}
        className="mt-4"
      />
      <Txt tone="faint" className="mt-2 text-center text-xs">
        Change the numbers here, or keep chatting to change the budget.
      </Txt>
    </View>
  );
}

export default function TripChat() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { user } = useAuth();
  const save = useSaveTrip();
  const { messages, trip, round, options, pending, error: chatError, savedId } = useTripChatState();
  const slow = useSlow(pending);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [input, setInput] = useState("");
  const [localError, setError] = useState<string | null>(null);
  const error = localError ?? chatError;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const dictation = useDictation(setInput, setError);
  const saved = savedId !== null;

  const userId = user?.id ?? null;
  useEffect(() => {
    tripChat.enter(userId);
    tripChat.watch(() => navigation.isFocused());
    return () => tripChat.watch(null);
  }, [userId, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        messages.length > 1 && !saved ? (
          <IconButton
            icon={RotateCcw}
            label="Start over"
            tone="muted"
            onPress={() => {
              setError(null);
              tripChat.startOver();
            }}
          />
        ) : null,
    });
  }, [navigation, messages.length, saved]);

  function send(answer?: string) {
    const text = (answer ?? input).trim();
    if (!text || pending) return;
    if (answer === undefined) setInput("");
    setError(null);
    tripChat.send(text);
  }

  async function use(chosen: ProposedTrip) {
    try {
      const created = await save.mutateAsync(chosen);
      const open = created.questions.length;
      tripChat.finish(
        open > 0
          ? `Saved. ${open === 1 ? "One thing is" : `${open} things are`} still to confirm on the trip's screen. Log as usual on the trip and I'll say how each part is going.`
          : "Saved. Log as usual on the trip and I'll say how each part is going.",
        created.id,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function toggleMic() {
    if (dictation.listening) {
      dictation.stop();
      return;
    }
    const started = await dictation.start(input, ["trip", "ferry", "stay", "villa", "breakfast", "lunch", "dinner", "snacks"]);
    if (!started) setError("Voice input isn't available on this phone. You can type instead.");
  }

  const canSend = input.trim().length > 0 && !pending && !dictation.listening;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        ref={scroll}
        className="flex-1"
        contentContainerClassName="px-4 pb-4 pt-2"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
      >
        {messages.map((m, i) =>
          m.role === "finlyt" ? (
            <FinlytSays key={i} mood={saved && i === messages.length - 1 ? "happy" : "default"}>
              <Txt className="text-base leading-6">{m.text}</Txt>
            </FinlytSays>
          ) : (
            <YouSay key={i} text={m.text} />
          ),
        )}
        {pending ? (
          <FinlytSays mood="thinking">
            <ActivityIndicator color={colors.muted} />
            {slow ? (
              <Txt tone="muted" className="mt-2 text-sm">
                {SLOW_NOTE}
              </Txt>
            ) : null}
          </FinlytSays>
        ) : null}
        {!pending && !saved ? (
          <Choices options={options} onPick={(answer) => send(answer)} onOther={() => inputRef.current?.focus()} />
        ) : null}
        {trip && !saved && !pending ? (
          <TripCard key={round} trip={trip} saving={save.isPending} onUse={(chosen) => void use(chosen)} />
        ) : null}
        {saved ? (
          <View className="ml-9 mt-1">
            <Button
              label="Open the trip"
              onPress={() => router.replace({ pathname: "/trip/[id]", params: { id: String(savedId) } })}
            />
          </View>
        ) : null}
        {error ? (
          <View className="ml-9 mt-1">
            <Txt tone="danger" className="text-sm">
              {error}
            </Txt>
            {messages.length === 0 && !pending ? (
              <Button label="Try again" variant="secondary" onPress={tripChat.retry} className="mt-3 self-start" />
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {!saved ? (
        <KeyboardAware>
          <View className="mx-4 mt-2 flex-row items-end rounded-[28px] bg-surface p-1.5">
            <TextInput
              ref={inputRef}
              value={input}
              onChangeText={setInput}
              placeholder={dictation.listening ? "Listening…" : options.length ? "Or type your own answer" : "Tell Finlyt about the trip"}
              placeholderTextColor={colors.faint}
              multiline
              editable={!dictation.listening}
              className="max-h-32 min-h-11 flex-1 px-3 py-2.5 text-base text-fg"
              style={{ fontFamily: fonts.regular }}
            />
            <IconButton
              icon={dictation.listening ? Square : Mic}
              label={dictation.listening ? "Stop" : "Talk"}
              onPress={() => void toggleMic()}
              tone={dictation.listening ? "danger" : "muted"}
            />
            <Pressable
              onPress={() => send()}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send"
              className="h-11 w-11 items-center justify-center rounded-full"
              style={{ backgroundColor: BRAND, opacity: canSend ? 1 : 0.3 }}
            >
              <ArrowUp size={22} color={WHITE} strokeWidth={2} />
            </Pressable>
          </View>
        </KeyboardAware>
      ) : null}
    </View>
  );
}
