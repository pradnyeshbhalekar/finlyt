// Salary month: Finlyt's month can run from the day your salary comes in instead of from the 1st,
// so what you spend on salary day counts in the month that salary pays for. You say when it came
// in (here, on Home when Finlyt asks, or by typing "got my salary"); a month with no salary day
// starts on its 1st. Each logged day can be changed or removed.
import { Banknote, CalendarDays } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, View } from "react-native";

import { Group, GroupItem, GroupLabel } from "@/components/group";
import { monthFor, monthName } from "@/components/salary-ask";
import { Button, Sheet, Txt } from "@/components/ui";
import { WhenSheet } from "@/components/when-sheet";
import { dayRange, isoDate, shortDay } from "@/lib/dates";
import { useForgetSalaryDay, useSalaryCameIn, useSalaryMonth } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { SalaryMonth } from "@/lib/types";

type PayDay = SalaryMonth["pay_days"][number];

export default function SalaryMonthScreen() {
  const { colors } = useTheme();
  const salary = useSalaryMonth();
  const cameIn = useSalaryCameIn();
  const forget = useForgetSalaryDay();
  // The day picker: for a new salary day, or to change the one of `open`.
  const [picking, setPicking] = useState<"new" | "change" | null>(null);
  const [open, setOpen] = useState<PayDay | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (salary.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  if (salary.error || !salary.data) {
    return (
      <View className="flex-1 bg-bg px-5 pt-6">
        <Txt tone="muted">
          Salary months need the latest Finlyt server. {salary.error?.message ?? ""}
        </Txt>
      </View>
    );
  }

  const data = salary.data;
  const now = data.current;
  const fail = (e: unknown) => setError((e as Error).message);

  async function pick(iso: string) {
    const day = isoDate(new Date(iso));
    const changing = picking === "change" ? open : null;
    setOpen(null);
    setError(null);
    try {
      // Moving a salary day far enough that it pays for another month: the old month lets go first.
      if (changing && monthFor(day) !== changing.month) await forget.mutateAsync(changing.month);
      await cameIn.mutateAsync(day);
    } catch (e) {
      fail(e);
    }
  }

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        contentContainerClassName="px-5 pb-12 pt-4"
        refreshControl={<RefreshControl refreshing={salary.isRefetching} onRefresh={() => void salary.refetch()} />}
      >
        <Txt tone="muted" className="text-sm">
          This month
        </Txt>
        <Txt weight="bold" className="mt-1 text-4xl" style={{ letterSpacing: -1 }}>
          {now.label}
        </Txt>
        <Txt tone="muted" className="mt-1 text-sm">
          {dayRange(now.start, now.end)}
          {now.salary ? " · from your salary day" : " · from the 1st"}
        </Txt>

        <Txt tone="muted" className="mt-5 text-base leading-6">
          If your salary lands a day or two before the month ends, tell Finlyt the day it came in. That month then
          starts on that day, so what you spend from it counts against the new month&apos;s budget, not the old
          one&apos;s. It ends the day before your next salary.
        </Txt>
        <Txt tone="muted" className="mt-3 text-base leading-6">
          Finlyt never guesses the day. Around the end of each month it asks on Home, or type “got my salary” in
          the box. A month you say nothing about starts on its 1st.
        </Txt>

        <Button
          label="My salary came in"
          icon={Banknote}
          onPress={() => {
            setOpen(null);
            setPicking("new");
          }}
          loading={cameIn.isPending}
          className="mt-6"
        />
        {error ? (
          <Txt tone="danger" className="mt-3 text-sm">
            {error}
          </Txt>
        ) : null}

        {data.pay_days.length ? (
          <>
            <GroupLabel>Salary days</GroupLabel>
            <Group>
              {data.pay_days.map((p, i) => (
                <GroupItem
                  key={p.month}
                  first={i === 0}
                  icon={CalendarDays}
                  title={`${monthName(p.month)} ${p.month.slice(0, 4)}`}
                  subtitle={`Salary on ${shortDay(p.day)} · ${dayRange(p.start, p.end)}`}
                  onPress={() => setOpen(p)}
                />
              ))}
            </Group>
          </>
        ) : null}
      </ScrollView>

      <Sheet visible={open !== null && picking === null} onClose={() => setOpen(null)}>
        {open ? (
          <>
            <Txt weight="semibold" className="text-lg">
              {monthName(open.month)} {open.month.slice(0, 4)}
            </Txt>
            <Txt tone="muted" className="mt-1 text-sm">
              Starts on {shortDay(open.day)}, the day your salary came in.
            </Txt>
            <Button label="Change the day" variant="secondary" onPress={() => setPicking("change")} className="mt-5" />
            <Button
              label="Start it on the 1st instead"
              variant="danger"
              loading={forget.isPending}
              onPress={() =>
                forget.mutate(open.month, {
                  onSuccess: () => setOpen(null),
                  onError: fail,
                })
              }
              className="mt-2"
            />
          </>
        ) : null}
      </Sheet>

      <WhenSheet
        visible={picking !== null}
        value={new Date(`${picking === "change" && open ? open.day : isoDate(new Date())}T00:00:00`).toISOString()}
        withTime={false}
        title="Which day did your salary come in?"
        onClose={() => {
          setPicking(null);
          if (picking === "new") setOpen(null);
        }}
        onPick={(iso) => void pick(iso)}
      />
    </View>
  );
}
