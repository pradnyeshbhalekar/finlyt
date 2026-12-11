// "Your week ahead" on the Plan tab: two predictions for the check-in week, worked out by AI once a
// week and kept (lib/forecast.ts): everyday spending from the plan and how you really spend, and
// extras for things you mentioned in notes and chats. If it comes to more than the week's limits it
// says by how much and suggests; nothing changes until you tap one. An extra without an amount is
// asked about, never guessed.
import { CalendarRange, Gauge, PiggyBank, RefreshCw, Sparkles } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { dateTimeLabel, dayRange, shortDay } from "@/lib/dates";
import { useForecast, useMakeForecast, type ForecastExtra } from "@/lib/forecast";
import { formatPaise } from "@/lib/money";
import { useTheme } from "@/lib/theme";

import { Chip, Icon, Txt } from "./ui";

export type SetAsideDraft = { description: string; amount_paise: number | null; due_on: string | null };

function Line({ label, value, note, strong = false }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <View className="mt-3">
      <View className="flex-row items-baseline justify-between gap-3">
        <Txt weight={strong ? "semibold" : "regular"} className="flex-1">
          {label}
        </Txt>
        <Txt weight="semibold" className={strong ? "text-lg" : ""}>
          {value}
        </Txt>
      </View>
      {note ? (
        <Txt tone="muted" className="mt-0.5 text-sm leading-5">
          {note}
        </Txt>
      ) : null}
    </View>
  );
}

function extraNote(x: ForecastExtra): string {
  return [x.day ? shortDay(x.day) : null, `“${x.said}”`].filter(Boolean).join(" · ");
}

export function WeekAhead({
  onSetAside,
  onLimits,
  onDays,
}: {
  onSetAside: (draft: SetAsideDraft) => void;
  onLimits: () => void;
  onDays: () => void;
}) {
  const { colors } = useTheme();
  const state = useForecast();
  const make = useMakeForecast();
  const asked = useRef<string | null>(null);
  const data = state.data;

  // None for this week yet: work it out once (the server keeps it, so this is once a week).
  useEffect(() => {
    if (!data || data.forecast || !data.has_plan || asked.current === data.week_start) return;
    asked.current = data.week_start;
    make.mutate();
  }, [data, make]);

  if (!data || !data.has_plan) return null;
  const f = data.forecast;

  return (
    <View className="mt-3 rounded-3xl border border-line px-4 py-4">
      <View className="flex-row items-center gap-2">
        <Icon icon={Sparkles} size={18} tone="accent" />
        <Txt weight="semibold" className="flex-1 text-base">
          Your week ahead
        </Txt>
        {f ? (
          <Txt tone="muted" className="text-sm">
            {dayRange(f.start, f.end)}
          </Txt>
        ) : null}
      </View>

      {!f ? (
        make.isError ? (
          <View className="mt-3">
            <Txt tone="muted" className="text-sm">
              {make.error.message}
            </Txt>
            <View className="mt-2 flex-row">
              <Chip label="Try again" selected={false} icon={RefreshCw} onPress={() => make.mutate()} />
            </View>
          </View>
        ) : (
          <View className="mt-3 flex-row items-center gap-2">
            <ActivityIndicator color={colors.muted} size="small" />
            <Txt tone="muted" className="text-sm">
              Working out your week…
            </Txt>
          </View>
        )
      ) : (
        <>
          <Line label="Everyday spending" value={`≈ ${formatPaise(f.usual_paise)}`} note={f.usual_reason} />

          {f.extras.length ? (
            <View className="mt-3">
              <View className="flex-row items-baseline justify-between gap-3">
                <Txt className="flex-1">Extras you mentioned</Txt>
                <Txt weight="semibold">{f.extras_paise ? formatPaise(f.extras_paise) : "—"}</Txt>
              </View>
              {f.extras.map((x, i) => (
                <View key={i} className="mt-1.5 flex-row items-start gap-3 pl-3">
                  <View className="flex-1">
                    <Txt className="text-sm">{x.what}</Txt>
                    <Txt tone="faint" className="text-xs" numberOfLines={2}>
                      {extraNote(x)}
                    </Txt>
                  </View>
                  {x.amount_paise != null ? (
                    <Txt className="text-sm">{formatPaise(x.amount_paise)}</Txt>
                  ) : (
                    <Pressable
                      onPress={() => onSetAside({ description: x.what, amount_paise: null, due_on: x.day })}
                      accessibilityRole="button"
                      hitSlop={8}
                    >
                      <Txt weight="medium" tone="accent" className="text-sm">
                        How much?
                      </Txt>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          ) : (
            <Line label="Extras you mentioned" value="None" />
          )}

          <View className="mt-3 border-t border-line pt-1">
            <Line
              strong
              label="This week, about"
              value={formatPaise(f.total_paise)}
              note={
                f.unknown_extras
                  ? `Plus ${f.unknown_extras === 1 ? "one thing" : `${f.unknown_extras} things`} with no amount yet.`
                  : undefined
              }
            />
            {f.limits_paise ? (
              <Txt tone={f.over_paise ? "warn" : "muted"} className="mt-1 text-sm leading-5">
                {f.over_paise
                  ? `${formatPaise(f.over_paise)} more than this week's limits (${formatPaise(f.limits_paise)}).`
                  : `Within this week's limits (${formatPaise(f.limits_paise)}).`}
              </Txt>
            ) : null}
          </View>

          {f.over_paise ? (
            <View className="mt-3 flex-row flex-wrap">
              {f.extras
                .filter((x) => x.amount_paise != null)
                .map((x, i) => (
                  <Chip
                    key={`x${i}`}
                    label={`Set ${formatPaise(x.amount_paise ?? 0)} aside for ${x.what}`}
                    selected={false}
                    icon={PiggyBank}
                    onPress={() => onSetAside({ description: x.what, amount_paise: x.amount_paise, due_on: x.day })}
                  />
                ))}
              {f.usual_over_paise && f.up_to_paise > f.limits_paise ? (
                <Chip label="Choose bigger days" selected={false} icon={CalendarRange} onPress={onDays} />
              ) : null}
              {f.usual_over_paise ? <Chip label="Change the daily limit" selected={false} icon={Gauge} onPress={onLimits} /> : null}
            </View>
          ) : null}

          <View className="mt-3 flex-row items-center justify-between">
            <Txt tone="faint" className="text-xs">
              Worked out {dateTimeLabel(f.made_at)}
            </Txt>
            <Pressable
              onPress={() => make.mutate()}
              disabled={make.isPending}
              accessibilityRole="button"
              hitSlop={8}
              className="flex-row items-center gap-1 active:opacity-60"
            >
              {make.isPending ? <ActivityIndicator color={colors.muted} size="small" /> : <Icon icon={RefreshCw} size={13} tone="muted" />}
              <Txt tone="muted" className="text-xs">
                Work it out again
              </Txt>
            </Pressable>
          </View>
          {make.isError ? (
            <Txt tone="danger" className="mt-1 text-xs">
              {make.error.message}
            </Txt>
          ) : null}
        </>
      )}
    </View>
  );
}
