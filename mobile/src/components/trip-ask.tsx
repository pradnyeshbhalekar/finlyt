// After saving an entry on a trip's days: if its words don't say which part of the trip it was,
// Finlyt asks here instead of guessing, with the parts to tap. Until it's answered the entry is
// an ordinary one, not counted in the trip.
import { X } from "lucide-react-native";
import { Pressable, View } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";

import { logDraft } from "@/lib/log-draft";
import { useSetExpenseTrip } from "@/lib/queries";
import type { TripNote, TripOption } from "@/lib/types";

import { IconButton, Txt } from "./ui";

export function TripAsk({ note, more }: { note: TripNote; more: number }) {
  const setTrip = useSetExpenseTrip();

  function pick(option: TripOption) {
    if (option.trip_id === null) {
      logDraft.tripAnswered(note.expense_id); // not the trip: it stays an ordinary entry
      return;
    }
    setTrip.mutate(
      { expenseId: note.expense_id, tripId: option.trip_id, itemId: option.trip_item_id },
      { onSuccess: () => logDraft.tripAnswered(note.expense_id) },
    );
  }

  return (
    <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(160)} className="mb-2 rounded-2xl bg-surface px-4 py-3">
      <View className="flex-row items-start gap-2">
        <Txt weight="medium" className="flex-1 text-sm leading-5">
          {note.text}
        </Txt>
        <IconButton icon={X} label="Ask me later" tone="muted" onPress={() => logDraft.tripAnswered(note.expense_id)} />
      </View>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {note.options.map((option, i) => (
          <Pressable
            key={i}
            onPress={() => pick(option)}
            disabled={setTrip.isPending}
            accessibilityRole="button"
            className="rounded-full border border-line px-3.5 py-2 active:bg-bg"
          >
            <Txt className="text-sm">{option.label}</Txt>
          </Pressable>
        ))}
      </View>
      {setTrip.error ? (
        <Txt tone="danger" className="mt-2 text-xs">
          {setTrip.error.message}
        </Txt>
      ) : more > 0 ? (
        <Txt tone="faint" className="mt-2 text-xs">
          {more} more to ask after this
        </Txt>
      ) : null}
    </Animated.View>
  );
}
