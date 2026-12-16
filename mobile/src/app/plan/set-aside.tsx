// Plan → Set aside: the bigger things this month (rent, a bill, a gift), kept out of the daily
// limit. Its own page since the makeover, so the Plan tab stays short; adding and changing one is
// the same sheet as before (components/plan-edit PlannedItemSheet).
import { Check, Plus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { CategoryBadge } from "@/components/category-icon";
import { Group, GroupItem } from "@/components/group";
import { PlannedItemSheet, shortDate } from "@/components/plan-edit";
import { Icon, Txt } from "@/components/ui";
import { useDeletePlannedItem, type EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { useMemory, useMeta, usePlan } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { PlannedItem } from "@/lib/types";

export default function SetAside() {
  const { colors } = useTheme();
  const plan = usePlan();
  const meta = useMeta();
  const memory = useMemory();
  const removeItem = useDeletePlannedItem();
  const [item, setItem] = useState<PlannedItem | "new" | null>(null);

  const st = plan.data as EditablePlanStatus | undefined;
  if (!st) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  const categories = new Map((meta.data?.categories ?? []).map((c) => [c.id, c]));
  // A set-aside item with an active commitment's own name is that commitment (as the check-in has it).
  const same = (a: string) => a.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const commitmentFor = (i: PlannedItem | "new" | null) =>
    i && i !== "new" ? (memory.data?.commitments.find((c) => c.active && same(c.title) === same(i.description))?.title ?? null) : null;
  const total = st.planned_items.reduce((sum, p) => sum + p.amount_paise, 0);

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="px-5 pb-10 pt-4">
        <Txt tone="muted" className="mb-4 px-1 text-sm leading-5">
          Bigger things this month, like rent or a bill. They come out of your budget first, so your daily limit is what&apos;s
          left after them.
        </Txt>
        <Group>
          {st.planned_items.map((p, i) => {
            const paid = (p.spent_paise ?? 0) >= p.amount_paise;
            return (
              <GroupItem
                key={p.id ?? i}
                first={i === 0}
                leading={<CategoryBadge name={p.category_id != null ? categories.get(p.category_id)?.name : null} size={36} />}
                title={p.description}
                subtitle={[p.due_on ? shortDate(p.due_on) : null, paid ? "Paid" : null].filter(Boolean).join(" · ") || undefined}
                trailing={
                  <View className="flex-row items-center gap-1.5">
                    {paid ? <Icon icon={Check} size={16} tone="accent" /> : null}
                    <Txt weight="semibold">{formatPaise(p.amount_paise)}</Txt>
                  </View>
                }
                onPress={() => setItem(p)}
              />
            );
          })}
          <GroupItem
            first={st.planned_items.length === 0}
            icon={Plus}
            title="Set something aside"
            subtitle={st.planned_items.length ? undefined : "Rent, a bill, a gift: bigger things this month"}
            onPress={() => setItem("new")}
          />
        </Group>
        {st.planned_items.length ? (
          <Txt tone="muted" className="mt-3 px-1 text-sm">
            {formatPaise(total)} set aside in all
          </Txt>
        ) : null}
        {removeItem.error ? (
          <Txt tone="danger" className="mt-2 px-1 text-sm">
            {removeItem.error.message}
          </Txt>
        ) : null}
      </ScrollView>
      <PlannedItemSheet
        visible={item !== null}
        onClose={() => setItem(null)}
        st={st}
        item={item === "new" ? null : item}
        start={null}
        categories={meta.data?.categories ?? []}
        commitment={commitmentFor(item)}
        onDelete={(id) => removeItem.mutate(id)}
      />
    </View>
  );
}
