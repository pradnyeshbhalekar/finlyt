// Your categories: what you pick from when you log. Add one, rename one, hide one you don't use
// (entries in it keep it, and it can come back from Hidden), and change the order. From Settings,
// and from a category's month (its pencil opens /categories?edit=<id> straight to that one).
import { Stack, useLocalSearchParams } from "expo-router";
import { ChevronDown, ChevronUp, Eye, EyeOff, Plus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { categoryIcon } from "@/components/category-icon";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { Button, Field, IconButton, Sheet, Txt } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { askSheet } from "@/lib/ask-sheet";
import {
  type CategoryItem,
  useAddCategory,
  useAllCategories,
  useChangeCategory,
  useOrderCategories,
} from "@/lib/edit-setup";
import { useTheme } from "@/lib/theme";

function entries(n: number): string {
  return `${n} ${n === 1 ? "entry" : "entries"}`;
}

/** The sheet's contents: a new category, or one to rename, hide or show again. */
function CategoryForm({
  target,
  initialError,
  onHide,
  onDone,
}: {
  target: CategoryItem | "new";
  initialError: string | null;
  onHide: (category: CategoryItem) => void;
  onDone: () => void;
}) {
  const add = useAddCategory();
  const change = useChangeCategory();
  const category = target === "new" ? null : target;
  const [name, setName] = useState(category?.name ?? "");
  const [error, setError] = useState<string | null>(initialError);
  // Adding a name that's one of your hidden ones: offer that one back instead of a second.
  const [hiddenMatch, setHiddenMatch] = useState<number | null>(null);
  const tidy = name.trim().replace(/\s+/g, " ");
  const busy = add.isPending || change.isPending;

  async function run(work: () => Promise<unknown>) {
    setError(null);
    setHiddenMatch(null);
    try {
      await work();
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "name_hidden") setHiddenMatch((e.details as { id: number }).id);
      setError((e as Error).message);
    }
  }

  const renamed = category !== null && tidy !== category.name;
  return (
    <>
      <Txt weight="semibold" className="text-xl">
        {category ? category.name : "New category"}
      </Txt>
      {category ? (
        <Txt tone="muted" className="mt-1 text-sm leading-5">
          {category.hidden
            ? `Hidden: not offered when you log.${
                category.entry_count ? ` Its ${entries(category.entry_count)} keep it.` : ""
              }`
            : category.entry_count
              ? `${entries(category.entry_count)} in it.`
              : "Nothing in it yet."}
        </Txt>
      ) : null}
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder="Pets, Coffee, Kids"
        maxLength={48}
        autoFocus={!category}
        className="mt-4"
      />
      {error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {error}
        </Txt>
      ) : null}
      {hiddenMatch !== null ? (
        <Button
          label="Show it again"
          icon={Eye}
          variant="secondary"
          disabled={busy}
          onPress={() => void run(() => change.mutateAsync({ id: hiddenMatch, hidden: false }))}
          className="mb-2"
        />
      ) : null}
      {!category ? (
        <Button
          label="Add category"
          disabled={!tidy || busy}
          loading={add.isPending}
          onPress={() => void run(() => add.mutateAsync(tidy))}
          className="mt-2"
        />
      ) : category.hidden ? (
        <Button
          label="Show it again"
          icon={Eye}
          disabled={!tidy || busy}
          loading={change.isPending}
          onPress={() =>
            void run(() => change.mutateAsync({ id: category.id, hidden: false, ...(renamed ? { name: tidy } : {}) }))
          }
          className="mt-2"
        />
      ) : (
        <>
          <Button
            label="Save name"
            disabled={!tidy || !renamed || busy}
            loading={change.isPending}
            onPress={() => void run(() => change.mutateAsync({ id: category.id, name: tidy }))}
            className="mt-2"
          />
          <Button
            label="Hide this category"
            icon={EyeOff}
            variant="ghost"
            disabled={busy}
            onPress={() => onHide(category)}
            className="mt-1"
          />
        </>
      )}
    </>
  );
}

export default function Categories() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const { colors } = useTheme();
  const list = useAllCategories();
  const change = useChangeCategory();
  const order = useOrderCategories();
  const [editing, setEditing] = useState<CategoryItem | "new" | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [linkDone, setLinkDone] = useState(false);
  const [ordering, setOrdering] = useState(false);
  // The order while moving things, before the server has it.
  const [ids, setIds] = useState<number[] | null>(null);

  const items = list.data?.items ?? [];
  const byId = new Map(items.map((c) => [c.id, c]));
  const shown = items.filter((c) => !c.hidden);
  const visible =
    ordering && ids ? ids.map((id) => byId.get(id)).filter((c): c is CategoryItem => c !== undefined && !c.hidden) : shown;
  const hidden = items.filter((c) => c.hidden);
  // Opened from a category's month: that one's sheet, once.
  const linked = !linkDone && edit ? byId.get(Number(edit)) : undefined;
  const target = editing ?? linked ?? null;

  function open(next: CategoryItem | "new", error: string | null = null) {
    setSheetError(error);
    setRound((r) => r + 1);
    setEditing(next);
  }

  function close() {
    setEditing(null);
    setLinkDone(true);
  }

  function hide(category: CategoryItem) {
    close();
    askSheet({
      title: `Hide ${category.name}?`,
      message: `It won't be offered when you log.${
        category.entry_count ? ` Its ${entries(category.entry_count)} keep it.` : ""
      } You can show it again from Hidden.`,
      actions: [
        {
          label: "Hide",
          onPress: () =>
            change.mutate(
              { id: category.id, hidden: true },
              // Say why (it's the last one) on its own sheet.
              { onError: (e) => open(category, e.message) },
            ),
        },
      ],
    });
  }

  function move(index: number, by: -1 | 1) {
    const next = visible.map((c) => c.id);
    const other = index + by;
    if (other < 0 || other >= next.length) return;
    [next[index], next[other]] = [next[other], next[index]];
    setIds(next);
    order.mutate(next, { onError: () => setIds(null) });
  }

  if (!list.data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Stack.Screen options={{ title: "Categories" }} />
        {list.error ? (
          <Txt tone="muted" className="text-center">
            {list.error.message}
          </Txt>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: "Categories" }} />
      <Txt tone="muted" className="mt-2 text-base leading-6">
        What you pick from when you log. Hide one you don&apos;t use; entries in it keep it.
      </Txt>

      <View className="mt-8 flex-row items-end justify-between">
        <GroupLabel className="">Your categories</GroupLabel>
        {shown.length > 1 ? (
          <Pressable
            onPress={() => {
              setIds(null);
              setOrdering(!ordering);
            }}
            hitSlop={10}
            accessibilityRole="button"
            className="mb-2 mr-1"
          >
            <Txt weight="medium" tone="accent" className="text-sm">
              {ordering ? "Done" : "Change order"}
            </Txt>
          </Pressable>
        ) : null}
      </View>
      <Group>
        {visible.map((c, i) => (
          <GroupItem
            key={c.id}
            first={i === 0}
            icon={categoryIcon(c.name)}
            title={c.name}
            subtitle={ordering || !c.entry_count ? undefined : entries(c.entry_count)}
            onPress={ordering ? undefined : () => open(c)}
            trailing={
              ordering ? (
                <View className="flex-row">
                  <IconButton
                    icon={ChevronUp}
                    label={`Move ${c.name} up`}
                    tone="muted"
                    disabled={i === 0}
                    onPress={() => move(i, -1)}
                  />
                  <IconButton
                    icon={ChevronDown}
                    label={`Move ${c.name} down`}
                    tone="muted"
                    disabled={i === visible.length - 1}
                    onPress={() => move(i, 1)}
                  />
                </View>
              ) : undefined
            }
          />
        ))}
        {ordering ? null : <GroupItem icon={Plus} title="Add a category" onPress={() => open("new")} />}
      </Group>
      {order.error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {order.error.message}
        </Txt>
      ) : null}

      {hidden.length > 0 && !ordering ? (
        <>
          <GroupLabel>Hidden</GroupLabel>
          <Group>
            {hidden.map((c, i) => (
              <GroupItem
                key={c.id}
                first={i === 0}
                icon={EyeOff}
                title={c.name}
                subtitle={c.entry_count ? entries(c.entry_count) : "Nothing in it"}
                onPress={() => open(c)}
              />
            ))}
          </Group>
        </>
      ) : null}

      <Sheet visible={target !== null} onClose={close}>
        {target ? (
          <CategoryForm
            key={`${round}-${target === "new" ? "new" : target.id}`}
            target={target}
            initialError={editing ? sheetError : null}
            onHide={hide}
            onDone={close}
          />
        ) : null}
      </Sheet>
    </ScrollView>
  );
}
