// What a quick guide is made of (app/guide.tsx shows them as a deck of cards).
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";

import type { IconType } from "@/components/ui";

export type GuideCard =
  /** One step: a drawn phone showing the screen, and a few words. `dark`: the screen is always dark. */
  | { kind: "step"; title: string; text: string; screen: ReactNode; dark?: boolean }
  /** The last card: short lines worth knowing, each with an icon. */
  | { kind: "tips"; title: string; tips: { icon: LucideIcon; text: string }[] };

export type Guide = {
  /** Kept in prefs.guidesSeen once shown at launch, so never rename one. */
  id: string;
  title: string;
  icon: IconType;
  cards: GuideCard[];
};
