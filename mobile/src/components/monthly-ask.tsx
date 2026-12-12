// "Is Recharge ₹299 a monthly thing?": asked once when an entry repeats about a month apart. Yes
// adds it (kept off the day limits from then on); no means Finlyt doesn't ask about it again.
import { Repeat } from "lucide-react-native";
import { View } from "react-native";

import { formatPaise } from "@/lib/money";
import { useAnswerMonthly, useMonthly } from "@/lib/monthly";

import { Chip, Icon, Txt } from "./ui";

export function MonthlyAsk() {
  const monthly = useMonthly();
  const answer = useAnswerMonthly();
  const ask = monthly.data?.ask;
  if (!ask) return null;
  const body = { name: ask.name, amount_paise: ask.amount_paise, words: ask.words, category_id: ask.category_id, day: ask.day };
  return (
    <View className="mt-3 rounded-3xl border border-line px-4 py-3">
      <View className="flex-row items-center gap-2">
        <Icon icon={Repeat} size={16} tone="accent" />
        <Txt weight="semibold" className="flex-1 text-sm">
          Is {ask.name} {formatPaise(ask.amount_paise)} a monthly thing?
        </Txt>
      </View>
      <Txt tone="muted" className="mt-0.5 text-xs leading-4">
        It came up about a month apart{ask.day ? `, around the ${ask.day}${["th", "st", "nd", "rd"][ask.day % 10 > 3 || [11, 12, 13].includes(ask.day) ? 0 : ask.day % 10]}` : ""}. Monthly things are set aside from
        the budget and never count against a day.
      </Txt>
      <View className="mt-2 flex-row flex-wrap">
        <Chip label="Yes, it's monthly" selected={false} onPress={() => answer.mutate({ ...body, yes: true })} />
        <Chip label="No" selected={false} onPress={() => answer.mutate({ ...body, yes: false })} />
      </View>
      {answer.error ? (
        <Txt tone="danger" className="text-xs">
          {answer.error.message}
        </Txt>
      ) : null}
    </View>
  );
}
