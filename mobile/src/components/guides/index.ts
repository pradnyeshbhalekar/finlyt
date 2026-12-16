// Every quick guide, in the order they're shown at launch. A guide nobody has seen yet (a new
// feature, also one an over-the-air update brings) opens by itself once, after the welcome and
// the tour (app/(tabs)/index.tsx, prefs.guidesSeen). Add a new feature's guide here.
import { payGuide } from "./pay";
import { shareGuide } from "./share";
import type { Guide } from "./types";

export type { Guide, GuideCard } from "./types";

export const GUIDES: Guide[] = [shareGuide, payGuide];

/** The guides named in a comma-separated list of ids, in GUIDES order. */
export function guidesFor(ids: string | undefined): Guide[] {
  const wanted = new Set((ids ?? "").split(",").map((id) => id.trim()));
  return GUIDES.filter((g) => wanted.has(g.id));
}

/** The ids of guides not shown yet. */
export function unseenGuideIds(seen: string[]): string[] {
  return GUIDES.map((g) => g.id).filter((id) => !seen.includes(id));
}
