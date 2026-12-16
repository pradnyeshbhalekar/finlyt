// The Share to Finlyt guide: a UPI app's payment screen → Android's share menu → Finlyt's check.
// Drawn at a real phone's size (components/phone.tsx) with a made-up shop, amount and bank; the
// UPI app is no app in particular, and the other apps in the share menu are only shapes.
import {
  ArrowLeft,
  Ban,
  Bluetooth,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleQuestionMark,
  EllipsisVertical,
  Folder,
  Image as ImageIcon,
  Images,
  Landmark,
  Mail,
  MessageCircle,
  MessageSquareText,
  NotebookPen,
  Pencil,
  Pin,
  Radio,
  Share2,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { CategoryBadge } from "@/components/category-icon";
import { FinlytIcon, SCREEN_W, Shot, STATUS_H, Tap } from "@/components/phone";
import { Button, Icon, Segmented, Txt } from "@/components/ui";
import { useTheme } from "@/lib/theme";

import type { Guide } from "./types";

export const SHOP = "Green Leaf Cafe";
export const SHOP_UPI = "greenleafcafe@upi";
export const SHOP_HUE = "#1F9E8F";
const DONE_GREEN = "#1E9E5A";

function Pill({ icon: PillIcon, label }: { icon: LucideIcon; label: string }) {
  const { colors } = useTheme();
  return (
    <View className="h-11 flex-row items-center gap-2 rounded-full border border-line px-4">
      <PillIcon size={18} color={colors.fg} strokeWidth={1.9} />
      <Txt weight="medium" className="text-base">
        {label}
      </Txt>
    </View>
  );
}

/** A UPI app's details of a payment just made, with Share at the bottom. */
function PaymentScreen({ tap = true }: { tap?: boolean }) {
  const { colors } = useTheme();
  const share = <Pill icon={Share2} label="Share" />;
  return (
    <View className="flex-1 bg-bg px-5 pb-9">
      <View className="h-14 flex-row items-center justify-between">
        <ArrowLeft size={24} color={colors.fg} strokeWidth={1.9} />
        <EllipsisVertical size={22} color={colors.fg} strokeWidth={1.9} />
      </View>
      <View className="items-center">
        <View className="h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: SHOP_HUE }}>
          <Txt className="text-3xl" style={{ color: "#FFFFFF" }}>
            G
          </Txt>
        </View>
        <Txt className="mt-3 text-lg">To {SHOP}</Txt>
        <Txt style={{ fontSize: 50, lineHeight: 62, letterSpacing: -1 }}>₹240.00</Txt>
        <View className="mt-2 rounded-xl bg-surface px-4 py-2">
          <Txt tone="muted" className="text-sm">
            Lunch
          </Txt>
        </View>
        <View className="mt-4 flex-row items-center gap-2">
          <CircleCheck size={18} color={DONE_GREEN} strokeWidth={2.4} />
          <Txt className="text-base">Completed</Txt>
        </View>
        <View className="mt-3 h-px w-52 bg-line" />
        <Txt className="mt-3 text-base">16 Dec 2026, 1:05 pm</Txt>
      </View>
      <View className="mt-6 overflow-hidden rounded-3xl border border-line">
        <View className="flex-row items-center gap-3 px-4 py-4">
          <View className="h-8 w-12 items-center justify-center rounded-md bg-surface">
            <Landmark size={16} color={colors.muted} strokeWidth={1.9} />
          </View>
          <Txt className="flex-1 text-base">Your bank ••1234</Txt>
          <ChevronDown size={20} color={colors.fg} strokeWidth={1.9} />
        </View>
        <View className="border-t border-line px-4 py-4">
          <Txt weight="medium" className="text-sm">
            UPI transaction ID
          </Txt>
          <Txt tone="muted" className="mt-0.5 text-sm">
            600012345678
          </Txt>
          <Txt weight="medium" className="mt-3 text-sm">
            To: {SHOP}
          </Txt>
          <Txt tone="muted" className="mt-0.5 text-sm">
            {SHOP_UPI}
          </Txt>
        </View>
      </View>
      <View className="flex-1" />
      <View className="flex-row items-center justify-between">
        <Pill icon={CircleQuestionMark} label="Help" />
        {tap ? <Tap radius={26}>{share}</Tap> : share}
        <Pill icon={Users} label="Split" />
      </View>
    </View>
  );
}

const CELL = (SCREEN_W - 16) / 5;

/** One target in the share menu: a round icon and a name under it. */
function Target({ name, children }: { name: string; children: ReactNode }) {
  return (
    <View className="items-center" style={{ width: CELL }}>
      {children}
      <Txt className="mt-1.5 text-center text-sm" numberOfLines={1}>
        {name}
      </Txt>
    </View>
  );
}

function AppIcon({ icon: Glyph, hue }: { icon: LucideIcon; hue: string }) {
  return (
    <View className="h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: hue }}>
      <Glyph size={24} color="#FFFFFF" strokeWidth={2} />
    </View>
  );
}

const PEOPLE: [string, string][] = [
  ["Asha", "#E9A23B"],
  ["Rahul", "#7A8CF0"],
  ["Meera", "#D9708F"],
  ["Sam", "#5DB38A"],
  ["Kabir", "#B58AE0"],
];

const APPS_TOP: [string, LucideIcon, string][] = [
  ["Nearby", Radio, "#5B8DEF"],
  ["Messages", MessageCircle, "#3F9CD9"],
  ["Mail", Mail, "#E8615A"],
  ["Photos", ImageIcon, "#F0A830"],
  ["Bluetooth", Bluetooth, "#4A78D0"],
];

/** Android's share menu over the payment screen, with Finlyt among the apps. */
function ShareSheet() {
  return (
    <View className="flex-1">
      <View style={StyleSheet.absoluteFill}>
        <PaymentScreen tap={false} />
      </View>
      <View style={[StyleSheet.absoluteFill, { top: -STATUS_H, backgroundColor: "rgba(0,0,0,0.5)" }]} />
      <View className="absolute bottom-0 left-0 right-0 rounded-t-[28px] bg-surface px-2 pt-3" style={{ top: 40 }}>
        <View className="h-1 w-9 self-center rounded-full bg-line" />
        <Txt className="ml-4 mt-4 text-xl">Sharing image</Txt>
        <View className="mt-4 items-center">
          <Shot width={96} radius={12}>
            <PaymentScreen tap={false} />
          </Shot>
        </View>
        <View className="mx-4 mb-4 mt-5 h-px bg-line" />
        <View className="flex-row">
          {PEOPLE.map(([name, hue]) => (
            <Target key={name} name={name}>
              <View className="h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: hue }}>
                <Txt weight="medium" className="text-xl" style={{ color: "#FFFFFF" }}>
                  {name.charAt(0)}
                </Txt>
              </View>
            </Target>
          ))}
        </View>
        <View className="mt-4 flex-row">
          {APPS_TOP.map(([name, glyph, hue]) => (
            <Target key={name} name={name}>
              <AppIcon icon={glyph} hue={hue} />
            </Target>
          ))}
        </View>
        <View className="mt-4 flex-row">
          <Target name="Calendar">
            <AppIcon icon={CalendarDays} hue="#4FA36B" />
          </Target>
          <Target name="Files">
            <AppIcon icon={Folder} hue="#6E7BF2" />
          </Target>
          <Target name="Finlyt">
            <Tap hand="side" gap={9}>
              <FinlytIcon size={56} />
            </Tap>
          </Target>
          <Target name="Gallery">
            <AppIcon icon={Images} hue="#D9708F" />
          </Target>
          <Target name="Notes">
            <AppIcon icon={NotebookPen} hue="#E0A526" />
          </Target>
        </View>
      </View>
    </View>
  );
}

/** Finlyt's receipt screen with what it read off the payment screen. */
function CheckScreen() {
  const { colors } = useTheme();
  return (
    <View className="flex-1 bg-bg pb-9">
      <View className="h-14 flex-row items-center gap-6 px-4">
        <ArrowLeft size={24} color={colors.fg} strokeWidth={1.9} />
        <Txt weight="semibold" className="text-xl">
          Scan a receipt
        </Txt>
      </View>
      <View className="flex-1 px-5 pt-2">
        <View className="rounded-3xl bg-surface p-4">
          <Txt weight="semibold" className="text-lg">
            Does this look right?
          </Txt>
          <View className="mt-3 flex-row gap-4">
            <Shot width={64} radius={8}>
              <PaymentScreen tap={false} />
            </Shot>
            <View className="flex-1">
              <View className="flex-row items-center gap-2">
                <CategoryBadge name="Food" size={28} />
                <Txt weight="medium" className="flex-1 text-base" numberOfLines={2}>
                  {SHOP}
                </Txt>
              </View>
              <Txt weight="bold" className="mt-2 text-3xl" style={{ letterSpacing: -0.6 }}>
                ₹240
              </Txt>
              <Txt tone="muted" className="mt-1 text-sm">
                Today, 1:05 pm · Food · Your bank
              </Txt>
            </View>
          </View>
          <View className="mt-3 flex-row items-center gap-1.5 py-1">
            <Icon icon={Pencil} size={15} tone="accent" />
            <Txt weight="medium" tone="accent" className="text-sm">
              Something&apos;s off? Edit details
            </Txt>
          </View>
        </View>
        <Txt weight="semibold" className="mb-3 mt-7 text-base">
          Does anyone owe you for this?
        </Txt>
        <Segmented
          options={[
            { value: "no", label: "Just me" },
            { value: "yes", label: "Someone owes me" },
          ]}
          value="no"
          onChange={() => {}}
        />
      </View>
      <View className="px-5 pt-2">
        <Tap>
          <Button label="Save ₹240" onPress={() => {}} />
        </Tap>
      </View>
    </View>
  );
}

export const shareGuide: Guide = {
  id: "share",
  title: "Share to Finlyt",
  icon: Share2,
  cards: [
    {
      kind: "step",
      title: "Open the payment, tap Share",
      text: "Paid with GPay, PhonePe or Paytm? Right after paying, or later from its history, open the payment's details and tap Share.",
      screen: <PaymentScreen />,
    },
    {
      kind: "step",
      title: "Pick Finlyt",
      text: "Android's share menu opens. Tap Finlyt. Not in sight? Scroll down the list of apps.",
      screen: <ShareSheet />,
    },
    {
      kind: "step",
      title: "Check it and save",
      text: "Finlyt reads the amount, who you paid and when. Check it, say if anyone owes you for it, and save.",
      screen: <CheckScreen />,
    },
    {
      kind: "tips",
      title: "Good to know",
      tips: [
        {
          icon: MessageSquareText,
          text: "A bank SMS works too. In Messages, long-press it, tap Share (on some phones it's under ⋮), then Finlyt.",
        },
        {
          icon: ImageIcon,
          text: "A photo of a bill from your gallery works the same way.",
        },
        {
          icon: Ban,
          text: "Money you received, payment requests and failed payments aren't logged.",
        },
        {
          icon: Pin,
          text: "On most phones you can long-press Finlyt in the share menu and pin it near the top.",
        },
      ],
    },
  ],
};
