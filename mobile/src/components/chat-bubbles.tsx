// The two sides of a chat with Finlyt (the check-in, the trip budget): Finlyt with its coin on
// the left, you on the right.
import type { ReactNode } from "react";
import { View } from "react-native";

import { BRAND } from "@/lib/theme";

import { Coin, type Mood } from "./brand";
import { Txt } from "./ui";

export function FinlytSays({ children, mood = "default" }: { children: ReactNode; mood?: Mood }) {
  return (
    <View className="mb-3 flex-row items-end gap-2 pr-10">
      <Coin size={28} variant="bare" mood={mood} />
      <View className="rounded-3xl rounded-bl-md bg-surface px-4 py-3">{children}</View>
    </View>
  );
}

export function YouSay({ text }: { text: string }) {
  return (
    <View className="mb-3 self-end rounded-3xl rounded-br-md px-4 py-3" style={{ backgroundColor: BRAND, maxWidth: "82%" }}>
      <Txt tone="onBrand" className="text-base leading-6">
        {text}
      </Txt>
    </View>
  );
}
