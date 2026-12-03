// People: everyone who has owed you money or paid for you, with where things stand with each. Tap
// someone to rename them, forget a UPI ID or bank name Finlyt matched them by, or delete them when
// nothing links to them. Renaming someone to a name another person already has asks whether
// they're the same person; the two are merged only if you say so. From Settings.
import { UserRound, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Coin } from "@/components/brand";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { Button, Field, IconButton, Sheet, Txt } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { askSheet, confirmDelete } from "@/lib/ask-sheet";
import {
  useChangePerson,
  useDeletePerson,
  useMergePerson,
  usePeople,
  type NameTaken,
  type PersonDetail,
} from "@/lib/edit-money";
import { formatPaise } from "@/lib/money";
import { useTheme } from "@/lib/theme";

/** "Owes you ₹200 · You owe ₹150", or "All square". */
function standing(p: PersonDetail): string {
  const parts: string[] = [];
  if (p.owes_me_paise > 0) parts.push(`Owes you ${formatPaise(p.owes_me_paise)}`);
  if (p.i_owe_paise > 0) parts.push(`You owe ${formatPaise(p.i_owe_paise)}`);
  return parts.length ? parts.join(" · ") : "All square";
}

const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

export default function People() {
  const { colors } = useTheme();
  const people = usePeople();
  const change = useChangePerson();
  const merge = useMergePerson();
  const remove = useDeletePerson();
  const [editing, setEditing] = useState<PersonDetail | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function open(p: PersonDetail, message: string | null = null) {
    setEditing(p);
    setName(p.name);
    setError(message);
  }

  async function rename(p: PersonDetail) {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) {
      setError("Give them a name.");
      return;
    }
    if (clean === p.name) return setEditing(null);
    setError(null);
    try {
      await change.mutateAsync({ id: p.id, name: clean });
      setEditing(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "name_taken") {
        setEditing(null);
        askMerge(p, e.details as NameTaken);
      } else {
        setError((e as Error).message);
      }
    }
  }

  // Never merged by itself: the same name might be two different people.
  function askMerge(p: PersonDetail, other: NameTaken) {
    askSheet({
      title: `Is ${p.name} the same person as ${other.name}?`,
      message:
        `You already have someone called ${other.name}. If they're the same person, everything of ${p.name}'s ` +
        `moves to ${other.name}: what they owe you, what you owe them, and the UPI IDs they used. ` +
        "This can't be undone.",
      actions: [
        {
          label: `Yes, merge into ${other.name}`,
          onPress: () =>
            merge.mutate({ id: p.id, into: other.person_id }, { onError: (e) => open(p, (e as Error).message) }),
        },
      ],
      cancelLabel: "No, keep them apart",
    });
  }

  function forget(p: PersonDetail, alias: string) {
    setError(null);
    change.mutate(
      { id: p.id, remove_aliases: [alias] },
      { onSuccess: (updated) => setEditing(updated), onError: (e) => setError((e as Error).message) },
    );
  }

  function askDelete(p: PersonDetail) {
    setEditing(null);
    confirmDelete(`Delete ${p.name}?`, "No entries mention them, so nothing else changes.", () =>
      remove.mutate(p.id, { onError: (e) => open(p, (e as Error).message) }),
    );
  }

  if (!people.data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        {people.error ? (
          <Txt tone="muted" className="text-center">
            {people.error.message}
          </Txt>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  }

  const list = people.data.items;
  if (list.length === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Coin size={56} variant="bare" mood="default" />
        <Txt weight="semibold" className="mt-4 text-lg">
          Nobody here yet
        </Txt>
        <Txt tone="muted" className="mt-1 text-center text-sm leading-5">
          People show up when someone owes you part of an entry, or pays for you.
        </Txt>
      </View>
    );
  }

  const p = editing;
  const used = p ? p.dues_count + p.debts_count : 0;

  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-16">
      <Txt tone="muted" className="mt-2 text-base leading-6">
        Everyone who has owed you money or paid for you. Tap someone to fix their name, or a UPI ID that isn&apos;t
        theirs.
      </Txt>

      <GroupLabel>People</GroupLabel>
      <Group>
        {list.map((person, i) => (
          <GroupItem
            key={person.id}
            first={i === 0}
            icon={UserRound}
            title={person.name}
            subtitle={standing(person)}
            onPress={() => open(person)}
          />
        ))}
      </Group>

      <Sheet visible={p !== null} onClose={() => setEditing(null)}>
        {p ? (
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Txt weight="semibold" className="text-xl">
              {p.name}
            </Txt>
            <Txt tone="muted" className="mt-1 text-sm">
              {standing(p)}
              {used > 0 ? ` · on ${entries(used)}` : ""}
            </Txt>

            <Field
              key={p.id}
              label="Name"
              value={name}
              onChangeText={setName}
              placeholder="Name"
              maxLength={64}
              autoCapitalize="words"
              className="mt-5"
            />
            <Button
              label="Save name"
              onPress={() => void rename(p)}
              loading={change.isPending && change.variables?.name !== undefined}
              disabled={change.isPending || merge.isPending}
            />

            {p.aliases.length > 0 ? (
              <>
                <Txt weight="medium" tone="muted" className="mb-1 mt-6 text-sm">
                  Also matched by
                </Txt>
                <Txt tone="muted" className="mb-2 text-xs leading-4">
                  UPI IDs, bank names and old names that Finlyt matches to {p.name}. Remove one that isn&apos;t
                  theirs.
                </Txt>
                {p.aliases.map((alias) => (
                  <View key={alias} className="mb-2 flex-row items-center justify-between rounded-2xl bg-surface pl-4">
                    <Txt className="flex-1 text-sm" numberOfLines={1}>
                      {alias}
                    </Txt>
                    <IconButton
                      icon={X}
                      label={`Remove ${alias}`}
                      tone="muted"
                      disabled={change.isPending}
                      onPress={() => forget(p, alias)}
                    />
                  </View>
                ))}
              </>
            ) : null}

            {error ? (
              <Txt tone="danger" className="mt-3 text-sm">
                {error}
              </Txt>
            ) : null}

            {used === 0 ? (
              <Button label={`Delete ${p.name}`} variant="danger" onPress={() => askDelete(p)} className="mt-4" />
            ) : (
              <Txt tone="muted" className="mt-5 text-sm leading-5">
                {p.name} is on {entries(used)}, so they can&apos;t be deleted. If they&apos;re the same as someone
                else, rename them to that name and Finlyt asks whether to merge the two.
              </Txt>
            )}
          </ScrollView>
        ) : null}
      </Sheet>
    </ScrollView>
  );
}
