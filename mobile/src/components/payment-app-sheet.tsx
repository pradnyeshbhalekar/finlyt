// Settings → Payment app: the app Scan & pay picks for every payment, or none (then the one used
// last is picked). The same choice as "Always pay with …" on the amount step, and it can be
// changed here any time (the user: "i should be able to change that in the settings page").
import { Image } from "expo-image";
import { Check, Wallet } from "lucide-react-native";
import { useEffect } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { payDraft, usePayDraft } from "@/lib/pay-draft";
import { useTheme } from "@/lib/theme";

import { Icon, Sheet, Txt } from "./ui";

function Row({
  icon,
  title,
  subtitle,
  selected,
  onPress,
}: {
  icon: string | null;
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      className={`flex-row items-center gap-3 rounded-2xl px-3 py-2.5 active:opacity-70 ${selected ? "bg-accent-soft" : ""}`}
    >
      {icon ? (
        <Image source={{ uri: icon }} style={{ width: 40, height: 40, borderRadius: 12 }} contentFit="cover" />
      ) : (
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-surface">
          <Icon icon={Wallet} size={20} tone="muted" />
        </View>
      )}
      <View className="flex-1">
        <Txt weight={selected ? "semibold" : "medium"} className="text-base" numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt tone="muted" className="text-sm" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {selected ? <Icon icon={Check} size={20} tone="accent" /> : null}
    </Pressable>
  );
}

export function PaymentAppSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const { apps, defaultApp } = usePayDraft();
  // Asked again each time, so an app installed or removed since shows up right.
  useEffect(() => {
    if (visible) void payDraft.findApps();
  }, [visible]);

  const found = apps?.some((a) => a.id === defaultApp) ?? false;

  function choose(appId: string | null) {
    payDraft.setDefaultApp(appId);
    // The default goes first in Scan & pay's row of apps.
    void payDraft.findApps();
    onClose();
  }

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Txt weight="semibold" className="text-lg">
        Payment app
      </Txt>
      <Txt tone="muted" className="mb-3 mt-1 text-sm">
        Scan &amp; pay picks this app for every payment. You can still tap another one when you pay.
      </Txt>
      {apps === null ? (
        <View className="h-20 flex-row items-center gap-3">
          <ActivityIndicator color={colors.muted} />
          <Txt tone="muted" className="text-sm">
            Finding your payment apps…
          </Txt>
        </View>
      ) : (
        <ScrollView style={{ maxHeight: 420, flexGrow: 0 }} showsVerticalScrollIndicator={false}>
          {apps.length === 0 ? (
            <Txt tone="muted" className="mb-2 text-sm">
              Finlyt didn&apos;t find a UPI app on this phone.
            </Txt>
          ) : null}
          {apps.map((app) => (
            <Row key={app.id} icon={app.icon} title={app.name} selected={app.id === defaultApp} onPress={() => choose(app.id)} />
          ))}
          <Row
            icon={null}
            title="No default"
            subtitle="Finlyt picks the app you used last"
            selected={!defaultApp || !found}
            onPress={() => choose(null)}
          />
        </ScrollView>
      )}
    </Sheet>
  );
}
