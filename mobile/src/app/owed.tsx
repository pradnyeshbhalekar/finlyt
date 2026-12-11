// Owed: who owes you, and whom you owe, with what each amount was for. Tap a person to settle up:
// paid back opens Home with the words already in the box ("Rahul gave 200 back"), ready to send or
// change; a treat instead of the money (either way round) is saved from here, asking whether a
// smaller treat clears it all or leaves the rest owed. A treat doesn't change spending.
import { router } from "expo-router";
import { ChevronRight, Gift, HandCoins } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { Coin } from "@/components/brand";
import { RupeeBox } from "@/components/savings-ask";
import { Button, Icon, Row, SectionLabel, Sheet, Txt } from "@/components/ui";
import { logDraft } from "@/lib/log-draft";
import { formatPaise } from "@/lib/money";
import { useBalances, useCommitLog } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { Balances } from "@/lib/types";

/** Puts the settling-up words in Home's box and goes there with the keyboard up. */
function settle(name: string, paise: number, theyPayMe: boolean) {
  const rupees = paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
  logDraft.setText(theyPayMe ? `${name} gave ${rupees} back` : `paid ${name} ${rupees} back`);
  router.dismissTo({ pathname: "/", params: { compose: "type" } });
}

type Picked = { row: Balances["owed_to_me"][number]; theyOweMe: boolean };

/** Paid back, or a treat instead; for a treat, what it was worth and whether it clears everything. */
function SettleSheet({ picked, onClose }: { picked: Picked | null; onClose: () => void }) {
  const commit = useCommitLog();
  const [treat, setTreat] = useState(false);
  const [worth, setWorth] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!picked) return null;
  const { row, theyOweMe } = picked;
  const owed = row.amount_paise;
  const worthPaise = (parseInt(worth, 10) || 0) * 100;
  const partial = worthPaise > 0 && worthPaise < owed;

  function close() {
    setTreat(false);
    setWorth("");
    setError(null);
    onClose();
  }

  function save(paise: number) {
    setError(null);
    const item = { person_name: row.name, amount_paise: paise, bank_txn_id: null, treat: true };
    commit.mutate(theyOweMe ? { settlements: [item], expenses: [], transfers: [], ignored: [] } : { repayments: [item], settlements: [], expenses: [], transfers: [], ignored: [] }, {
      onSuccess: close,
      onError: (e) => setError(e.message),
    });
  }

  return (
    <Sheet visible onClose={close}>
      <Txt weight="semibold" className="text-xl">
        {theyOweMe ? `${row.name} owes you ${formatPaise(owed)}` : `You owe ${row.name} ${formatPaise(owed)}`}
      </Txt>
      {!treat ? (
        <>
          <Button
            label={theyOweMe ? "They paid me back" : "I paid them back"}
            icon={HandCoins}
            onPress={() => {
              close();
              settle(row.name, owed, theyOweMe);
            }}
            className="mt-5"
          />
          <Button
            label={theyOweMe ? "They treated me instead" : "I treated them instead"}
            icon={Gift}
            variant="secondary"
            onPress={() => setTreat(true)}
            className="mt-2"
          />
        </>
      ) : (
        <>
          <Txt tone="muted" className="mt-2 text-sm leading-5">
            What was the treat worth? Leave it empty if it clears everything.
            {theyOweMe ? "" : " If you paid for it, log the treat on Home as usual."}
          </Txt>
          <RupeeBox value={worth} onChange={setWorth} label="What the treat was worth" autoFocus={false} />
          {partial ? (
            <>
              <Button label={`Clear all ${formatPaise(owed)}`} onPress={() => save(owed)} loading={commit.isPending} className="mt-4" />
              <Button
                label={`Clear ${formatPaise(worthPaise)}, keep ${formatPaise(owed - worthPaise)} owed`}
                variant="secondary"
                onPress={() => save(worthPaise)}
                disabled={commit.isPending}
                className="mt-2"
              />
            </>
          ) : (
            <Button label={`Clear the ${formatPaise(owed)}`} onPress={() => save(owed)} loading={commit.isPending} className="mt-4" />
          )}
          <Txt tone="faint" className="mt-3 text-xs">
            Your spending doesn&apos;t change: no money moved.
          </Txt>
        </>
      )}
      {error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {error}
        </Txt>
      ) : null}
    </Sheet>
  );
}

function Person({
  row,
  tone,
  onPick,
}: {
  row: Balances["owed_to_me"][number];
  tone: "accent" | "fg";
  onPick: (p: Picked) => void;
}) {
  return (
    <Row
      onPress={() => onPick({ row, theyOweMe: tone === "accent" })}
      leading={
        <View className="h-10 w-10 items-center justify-center rounded-full bg-surface">
          <Txt weight="semibold" tone="muted">
            {row.name.charAt(0).toUpperCase()}
          </Txt>
        </View>
      }
      title={row.name}
      subtitle={row.items.map((i) => i.description).join(", ")}
      trailing={
        <View className="flex-row items-center gap-1.5">
          <Txt weight="semibold" tone={tone}>
            {formatPaise(row.amount_paise)}
          </Txt>
          <Icon icon={ChevronRight} size={16} tone="faint" />
        </View>
      }
    />
  );
}

export default function Owed() {
  const { colors } = useTheme();
  const balances = useBalances();
  const data = balances.data;
  const [picked, setPicked] = useState<Picked | null>(null);

  if (!data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        {balances.error ? (
          <Txt tone="muted" className="text-center">
            {balances.error.message}
          </Txt>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  }

  const theyOwe = data.owed_to_me.reduce((sum, r) => sum + r.amount_paise, 0);
  const iOwe = data.i_owe.reduce((sum, r) => sum + r.amount_paise, 0);

  if (theyOwe === 0 && iOwe === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Coin size={56} variant="bare" mood="happy" />
        <Txt tone="muted" className="mt-3 text-center">
          All square. Nobody owes anybody.
        </Txt>
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-16">
      <Animated.View entering={FadeInDown.duration(380)}>
        <View className="mt-2 flex-row gap-3">
          <View className="flex-1 rounded-3xl bg-surface p-4">
            <Txt tone="muted" className="text-sm">
              Owed to you
            </Txt>
            <Txt weight="bold" tone="accent" className="mt-1 text-2xl">
              {formatPaise(theyOwe)}
            </Txt>
          </View>
          <View className="flex-1 rounded-3xl bg-surface p-4">
            <Txt tone="muted" className="text-sm">
              You owe
            </Txt>
            <Txt weight="bold" className="mt-1 text-2xl">
              {formatPaise(iOwe)}
            </Txt>
          </View>
        </View>
      </Animated.View>

      {data.owed_to_me.length > 0 ? (
        <Animated.View entering={FadeInDown.delay(80).duration(380)}>
          <SectionLabel className="mb-1 mt-8">They owe you</SectionLabel>
          <View className="-mx-3">
            {data.owed_to_me.map((row) => (
              <Person key={row.person_id} row={row} tone="accent" onPick={setPicked} />
            ))}
          </View>
        </Animated.View>
      ) : null}

      {data.i_owe.length > 0 ? (
        <Animated.View entering={FadeInDown.delay(160).duration(380)}>
          <SectionLabel className="mb-1 mt-8">You owe them</SectionLabel>
          <View className="-mx-3">
            {data.i_owe.map((row) => (
              <Person key={row.person_id} row={row} tone="fg" onPick={setPicked} />
            ))}
          </View>
        </Animated.View>
      ) : null}

      <Txt tone="muted" className="mt-8 text-sm leading-5">
        Paid back, or treated instead of the money? Tap the person.
      </Txt>
      <SettleSheet picked={picked} onClose={() => setPicked(null)} />
    </ScrollView>
  );
}
