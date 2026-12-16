// Plan → Trips: every trip budget, the ones on now or coming first, and a button to plan another.
// Its own page since the makeover, so the Plan tab shows trips as one line.
import { router } from "expo-router";
import { Luggage, Plus } from "lucide-react-native";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Group, GroupItem, GroupLabel } from "@/components/group";
import { Txt } from "@/components/ui";
import { useTrips } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { tripNote } from "@/lib/trips";

export default function Trips() {
  const { colors } = useTheme();
  const trips = useTrips();
  if (trips.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  const all = trips.data?.trips ?? [];
  const current = all.filter((t) => t.state !== "done");
  const done = all.filter((t) => t.state === "done");
  const row = (t: (typeof all)[number], i: number) => (
    <GroupItem
      key={t.id}
      first={i === 0}
      icon={Luggage}
      title={t.name}
      subtitle={t.question_count > 0 ? `${tripNote(t)} · ${t.question_count} to confirm` : tripNote(t)}
      onPress={() => router.push({ pathname: "/trip/[id]", params: { id: String(t.id) } })}
    />
  );
  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-10 pt-4">
      <Txt tone="muted" className="mb-4 px-1 text-sm leading-5">
        A budget for a trip: travel, the stay and each meal. Finlyt asks what it doesn&apos;t know instead of guessing.
      </Txt>
      <Group>
        {current.map(row)}
        <GroupItem
          first={current.length === 0}
          icon={Plus}
          title={all.length ? "Plan another trip" : "Plan a trip's budget"}
          onPress={() => router.push("/trip/chat")}
        />
      </Group>
      {trips.error ? (
        <Txt tone="danger" className="mt-3 px-1 text-sm">
          {trips.error.message}
        </Txt>
      ) : null}
      {done.length ? (
        <>
          <GroupLabel>Done</GroupLabel>
          <Group>{done.map(row)}</Group>
        </>
      ) : null}
    </ScrollView>
  );
}
