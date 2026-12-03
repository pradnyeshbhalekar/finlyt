// Lucide icons for categories, matched by name (the emoji stored on the server isn't shown). The
// defaults have their own; a category you named yourself gets one from a word in its name
// ("Pets and vet" → a paw), and a tag when no word fits.
import {
  Baby,
  BookOpen,
  Briefcase,
  Car,
  Clapperboard,
  Coffee,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HandHeart,
  HeartPulse,
  House,
  Landmark,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wine,
  Zap,
  type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "./ui";

const BY_NAME: Record<string, LucideIcon> = {
  food: Utensils,
  groceries: ShoppingBasket,
  transport: Car,
  shopping: ShoppingBag,
  bills: Receipt,
  rent: House,
  fitness: Dumbbell,
  entertainment: Clapperboard,
  health: HeartPulse,
  "personal care": Sparkles,
  education: GraduationCap,
  travel: Plane,
  gifts: Gift,
  investments: TrendingUp,
};

// For names you made up: the first word that fits wins, so the more particular ones come first
// ("Coffee with friends" is coffee, not people).
const BY_WORD: [RegExp, LucideIcon][] = [
  [/\b(coffee|chai|tea|cafe)\b/, Coffee],
  [/\b(pets?|dogs?|cats?|vet)\b/, PawPrint],
  [/\b(kids?|baby|child|children|school)\b/, Baby],
  [/\b(phone|mobile|recharge|internet|wifi|broadband)\b/, Smartphone],
  [/\b(fuel|petrol|diesel|cng)\b/, Fuel],
  [/\b(insurance)\b/, ShieldCheck],
  [/\b(donations?|charity)\b/, HandHeart],
  [/\b(loans?|emis?|debts?)\b/, Landmark],
  [/\b(subscriptions?|netflix|spotify|ott)\b/, Repeat],
  [/\b(electricity|power|utilities|utility|gas)\b/, Zap],
  [/\b(drinks?|alcohol|bar|beer|party|parties)\b/, Wine],
  [/\b(games?|gaming)\b/, Gamepad2],
  [/\b(books?|reading)\b/, BookOpen],
  [/\b(clothes|clothing|fashion)\b/, Shirt],
  [/\b(work|office|business)\b/, Briefcase],
  [/\b(savings?|invest\w*|sip|mutual)\b/, PiggyBank],
  [/\b(family|parents|friends)\b/, Users],
  [/\b(eat\w*|restaurants?|dining|lunch|dinner|breakfast|snacks?|food|meals?|delivery)\b/, Utensils],
  [/\b(grocer\w*|vegetables|kirana|milk)\b/, ShoppingBasket],
  [/\b(cabs?|auto|metro|bus|train|commute|car|bike|transport)\b/, Car],
  [/\b(doctor|medical|medicines?|pharmacy|hospital|health)\b/, HeartPulse],
  [/\b(gym|fitness|sports?|yoga)\b/, Dumbbell],
  [/\b(movies?|entertainment|fun|outings?)\b/, Clapperboard],
  [/\b(beauty|salon|haircut|grooming)\b/, Sparkles],
  [/\b(courses?|class(es)?|tuition|education)\b/, GraduationCap],
  [/\b(trips?|travel|holidays?|vacation)\b/, Plane],
  [/\b(gifts?)\b/, Gift],
  [/\b(home|house|furniture|repairs?|maintenance|rent)\b/, House],
  [/\b(bills?)\b/, Receipt],
  [/\b(shopping)\b/, ShoppingBag],
];

export function categoryIcon(name: string | undefined | null): LucideIcon {
  const key = (name ?? "").trim().toLowerCase();
  if (!key) return Tag;
  return BY_NAME[key] ?? BY_WORD.find(([words]) => words.test(key))?.[1] ?? Tag;
}

/** The category's icon in a soft circle, for list rows. */
export function CategoryBadge({ name, size = 40 }: { name: string | undefined | null; size?: number }) {
  return (
    <View
      className="items-center justify-center rounded-full bg-surface"
      style={{ width: size, height: size }}
    >
      <Icon icon={categoryIcon(name)} size={size * 0.45} tone="muted" />
    </View>
  );
}
