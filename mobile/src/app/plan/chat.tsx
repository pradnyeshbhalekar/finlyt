// The weekly check-in, on the day you chose: a short chat with Finlyt about the week ahead.
// When Finlyt asks something it offers answers to tap (or you type your own). It ends in a plan
// (monthly budget, bigger planned spends, a usual-day limit and optional bigger days) whose
// numbers you can change before confirming. The conversation lives in lib/plan-chat, so leaving
// the screen keeps it (and a slow reply can notify you); the header's button starts it over.
import { router, useNavigation } from "expo-router";
import { ArrowUp, Mic, RotateCcw, Square } from "lucide-react-native";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";

import { FinlytSays, YouSay } from "@/components/chat-bubbles";
import { Choices } from "@/components/choices";
import { MemoryUpdates } from "@/components/memory-updates";
import { PlanCard } from "@/components/plan-card";
import { KeyboardAware } from "@/components/keyboard";
import { Button, IconButton, Txt } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { formatPaise } from "@/lib/money";
import { getCheckIn, WEEKDAYS } from "@/lib/notifications";
import { planChat, usePlanChatState } from "@/lib/plan-chat";
import { fetchHabitQuestion, useDecideHabit, useMeta, useSavePlan } from "@/lib/queries";
import { useQueryClient } from "@tanstack/react-query";

import { SLOW_NOTE, useSlow } from "@/lib/reply-alert";
import { useDictation } from "@/lib/speech";
import { BRAND, fonts, useTheme, WHITE } from "@/lib/theme";
import type { HabitDecision, ProposedPlan } from "@/lib/types";

/** What Finlyt says once you've answered the habit question. */
function habitReply(d: HabitDecision): string {
  if (d.status === "keep") return "Fair enough. I won't bring it up for a while.";
  if (d.status === "need") return "Noted: that's a need, not a habit.";
  if (d.status === "later") return "Sure, another time.";
  if (d.paise_per_week) return `Got it: ${formatPaise(d.paise_per_week)} a week. I'll say after logging if a week goes over.`;
  if (d.times_per_week === 0) return "Got it. If you log it again, I'll say so after saving.";
  return `Got it: at most ${d.times_per_week} a week. I'll say after logging if you go past it.`;
}

export default function PlanChat() {
  const { colors } = useTheme();
  const meta = useMeta();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const save = useSavePlan();
  const { messages, plan, planRound, options, pending, error: chatError, saved, habit } = usePlanChatState();
  const decideHabit = useDecideHabit();
  const slow = useSlow(pending);
  const [checkInDay, setCheckInDay] = useState(6);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [input, setInput] = useState("");
  const [localError, setError] = useState<string | null>(null);
  const error = localError ?? chatError;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const dictation = useDictation(setInput, setError);

  const categories = new Map((meta.data?.categories ?? []).map((c) => [c.id, c]));
  const hints = [
    ...(meta.data?.categories ?? []).filter((c) => !c.hidden).map((c) => c.name),
    ...(meta.data?.accounts ?? []).map((a) => a.name),
    "budget", "rent", "lakh", "trip", "EMI",
  ];

  // Pick up the chat where it was left, or let Finlyt open a new one. While this screen is open
  // the chat asks it whether it's being looked at, to decide if a reply needs a notification.
  const userId = user?.id ?? null;
  useEffect(() => {
    planChat.enter(userId);
    planChat.watch(() => navigation.isFocused());
    void getCheckIn().then((c) => setCheckInDay(c.weekday));
    return () => planChat.watch(null);
  }, [userId, navigation]);

  // Something Finlyt was told to remember shows up on the memory screen.
  const remembered = messages.reduce((n, m) => n + (m.memory?.length ?? 0), 0);
  useEffect(() => {
    if (remembered > 0) void queryClient.invalidateQueries({ queryKey: ["memory"] });
  }, [remembered, queryClient]);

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
              planChat.startOver();
            }}
          />
        ) : null,
    });
  }, [navigation, messages.length, saved]);

  /** Send what's in the box, or a tapped answer. */
  function send(answer?: string) {
    const text = (answer ?? input).trim();
    if (!text || pending) return;
    if (answer === undefined) setInput("");
    setError(null);
    planChat.send(text);
  }

  async function use(chosen: ProposedPlan) {
    try {
      await save.mutateAsync(chosen);
      const limits =
        chosen.big_days_per_week > 0 && chosen.big_day_limit_paise
          ? `${formatPaise(chosen.daily_limit_paise)} on usual days, and up to ${chosen.big_days_per_week} bigger ${
              chosen.big_days_per_week === 1 ? "day" : "days"
            } a week at ${formatPaise(chosen.big_day_limit_paise)}`
          : `${formatPaise(chosen.daily_limit_paise)} a day`;
      planChat.finish(`Done. ${limits} from today. See you on ${WEEKDAYS[checkInDay]}.`);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    // Then one small habit worth a look, if there is one. An older server just doesn't ask.
    const question = await fetchHabitQuestion().catch(() => null);
    if (question) planChat.askHabit(question);
  }

  /** An answer to the habit question: saved as a decision straight away, no AI involved. */
  async function answerHabit(label: string) {
    const question = habit;
    const option = question?.options.find((o) => o.label === label);
    if (!question || !option) return;
    const decision: HabitDecision = {
      status: option.status,
      times_per_week: option.times_per_week,
      paise_per_week: option.paise_per_week,
      note: option.note,
    };
    try {
      const result = await decideHabit.mutateAsync({ key: question.key, ...decision });
      planChat.answeredHabit(label, habitReply(decision), result.update ? [result.update] : undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function toggleMic() {
    if (dictation.listening) {
      dictation.stop();
      return;
    }
    const started = await dictation.start(input, hints);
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
            <View key={i}>
              <FinlytSays mood={saved && i === messages.length - 1 ? "happy" : "default"}>
                <Txt className="text-base leading-6">{m.text}</Txt>
              </FinlytSays>
              <MemoryUpdates updates={m.memory} />
            </View>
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
        {plan && !saved && !pending ? (
          <PlanCard
            key={planRound}
            plan={plan}
            categories={categories}
            saving={save.isPending}
            onUse={(chosen) => void use(chosen)}
          />
        ) : null}
        {saved && habit ? (
          <Choices
            options={habit.options.map((o) => o.label)}
            onPick={(answer) => void answerHabit(answer)}
            disabled={decideHabit.isPending}
          />
        ) : null}
        {saved ? (
          <View className="ml-9 mt-1">
            <Button label="Back to Home" variant="secondary" onPress={() => router.back()} />
          </View>
        ) : null}
        {error ? (
          <View className="ml-9 mt-1">
            <Txt tone="danger" className="text-sm">
              {error}
            </Txt>
            {messages.length === 0 && !pending ? (
              <Button label="Try again" variant="secondary" onPress={planChat.retry} className="mt-3 self-start" />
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
              placeholder={dictation.listening ? "Listening…" : options.length ? "Or type your own answer" : "Tell Finlyt about your week"}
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
