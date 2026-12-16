// Share to Finlyt: Android's share menu in another app, then Finlyt. A picture (a UPI app's
// payment screen, a photo of a bill) is read like a scanned receipt and opens the receipt screen;
// text (a bank SMS shared from Messages) goes in Home's box and is sent like a paste. Nothing is
// saved without a check. +native-intent.tsx sends the share here.
//
// Home is always under this screen: the root layout waits for sign-in before it opens a link,
// and its anchor puts Home first. So this goes back to that Home (dismissTo) instead of
// replacing itself with a second one.
import { router } from "expo-router";
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, type ResolvedSharePayload } from "expo-sharing";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";

import { Txt } from "@/components/ui";
import { logDraft } from "@/lib/log-draft";
import { receiptDraft } from "@/lib/receipt-draft";
import { useTheme } from "@/lib/theme";

async function readShare(): Promise<ResolvedSharePayload[]> {
  try {
    return await getResolvedSharedPayloadsAsync();
  } catch (e) {
    console.warn("[share] couldn't read what was shared", e);
    return [];
  }
}

export default function Share() {
  const { colors } = useTheme();

  useEffect(() => {
    let live = true;
    void (async () => {
      const payloads = await readShare();
      clearSharedPayloads();
      if (!live) return;
      // Some apps send a picture with a caption: the picture says more.
      const image = payloads.find((p) => p.contentType === "image" && p.contentUri);
      const text = payloads
        .filter((p) => p.shareType === "text" || p.contentType === "text")
        .map((p) => p.value.trim())
        .filter(Boolean)
        .join("\n");
      if (image?.contentUri) {
        void receiptDraft.readShared(image.contentUri);
        router.replace("/receipt");
      } else if (text) {
        logDraft.share(text);
        router.dismissTo("/");
      } else {
        logDraft.notice("Finlyt can read a payment screen, a bill or a bank SMS. That share had none of them.");
        router.dismissTo("/");
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  return (
    <View className="flex-1 items-center justify-center gap-3 bg-bg">
      <ActivityIndicator color={colors.accent} />
      <Txt tone="muted">Opening what you shared…</Txt>
    </View>
  );
}
