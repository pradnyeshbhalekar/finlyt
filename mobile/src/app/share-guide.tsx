// Settings → Share to Finlyt: a quick guide to logging a UPI payment from GPay, PhonePe or Paytm
// (or a bank SMS) through Android's share menu. The phones are drawn, with a made-up shop and
// amount; the real screens differ by app but have the same three moments.
import {
  ArrowLeft,
  Ban,
  Bluetooth,
  CircleCheck,
  Cloud,
  Folder,
  Printer,
  CircleQuestionMark,
  EllipsisVertical,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  MessageSquareText,
  Pin,
  Share2,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { Coin } from "@/components/brand";
import { categoryIcon } from "@/components/category-icon";
import { GuideIntro, GuideNotes, GuideStep, MockLine, MockText, Phone, SCREEN_W, Tap } from "@/components/guide";
import { Icon } from "@/components/ui";
import { useTheme } from "@/lib/theme";

const SHOP = "Green Leaf Cafe";
const PAID = "₹240";
const SHOP_HUE = "#1F9E8F";
const DONE_GREEN = "#1E9E5A";

/** Step 1: a UPI app's payment details, with Share at the bottom. */
function PaymentScreen() {
  const { colors } = useTheme();
  return (
    <View className="flex-1 px-4">
      <View className="flex-row items-center justify-between pt-1">
        <ArrowLeft size={14} color={colors.fg} strokeWidth={2} />
        <EllipsisVertical size={14} color={colors.fg} strokeWidth={2} />
      </View>
      <View className="mt-1 items-center">
        <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: SHOP_HUE }}>
          <MockText size={17} weight="medium" color="#FFFFFF">
            G
          </MockText>
        </View>
        <MockText size={10} tone="muted" style={{ marginTop: 6 }}>
          To {SHOP}
        </MockText>
        <MockText size={26} weight="semibold" style={{ lineHeight: 34 }}>
          {PAID}.00
        </MockText>
        <View className="mt-1 flex-row items-center gap-1">
          <CircleCheck size={11} color={DONE_GREEN} strokeWidth={2.4} />
          <MockText size={10}>Completed</MockText>
        </View>
        <MockText size={9} tone="muted" style={{ marginTop: 4 }}>
          16 Dec, 1:05 pm
        </MockText>
      </View>
      <View className="mt-3 rounded-2xl border border-line p-2.5">
        <View className="flex-row items-center gap-2">
          <View className="h-3.5 w-5 rounded bg-line" />
          <MockText size={9} weight="medium">
            Your bank ••1234
          </MockText>
        </View>
        <MockLine width={130} className="mt-3" />
        <MockLine width={92} className="mt-1.5" />
        <MockLine width={114} className="mt-1.5" />
      </View>
      <View className="flex-1" />
      <View className="flex-row items-center justify-between pb-2">
        <Pill icon={CircleQuestionMark} label="Help" />
        <Tap radius={16}>
          <Pill icon={Share2} label="Share" />
        </Tap>
        <Pill icon={Users} label="Split" />
      </View>
    </View>
  );
}

function Pill({ icon: PillIcon, label }: { icon: LucideIcon; label: string }) {
  const { colors } = useTheme();
  return (
    <View className="h-7 flex-row items-center gap-1 rounded-full border border-line px-2">
      <PillIcon size={10} color={colors.fg} strokeWidth={2} />
      <MockText size={9} weight="medium">
        {label}
      </MockText>
    </View>
  );
}

/** The payment screen, tiny, as the share menu shows what's being sent. */
function Thumbnail() {
  return (
    <View className="items-center rounded-lg border border-line bg-bg px-1.5 py-2" style={{ width: 50, height: 80 }}>
      <View className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: SHOP_HUE }} />
      <MockText size={7} weight="semibold" style={{ marginTop: 3 }}>
        {PAID}
      </MockText>
      <MockLine width={26} height={3} className="mt-1.5" />
      <View className="mt-2 w-full rounded border border-line p-1">
        <MockLine width={24} height={2.5} />
        <MockLine width={18} height={2.5} className="mt-1" />
      </View>
    </View>
  );
}

// The sheet has 4px of padding on each side.
const ICON_CELL = (SCREEN_W - 8) / 4;

/** A share target: a round icon and a name under it. Only Finlyt's name is written out. */
function Target({ children, name }: { children: ReactNode; name?: string }) {
  return (
    <View className="items-center" style={{ width: ICON_CELL }}>
      {children}
      {name ? (
        <MockText size={9} weight="semibold" tone="accent" style={{ marginTop: 5 }}>
          {name}
        </MockText>
      ) : (
        <MockLine width={30} height={4} className="mt-2" />
      )}
    </View>
  );
}

function AppIcon({ icon: AppGlyph }: { icon: LucideIcon }) {
  const { colors } = useTheme();
  return (
    <View className="h-8 w-8 items-center justify-center rounded-full bg-bg">
      <AppGlyph size={14} color={colors.faint} strokeWidth={2} />
    </View>
  );
}

const PEOPLE: [string, string][] = [
  ["A", "#E9A23B"],
  ["R", "#7A8CF0"],
  ["M", "#D9708F"],
  ["S", "#5DB38A"],
];

/** Step 2: Android's share menu, with Finlyt among the apps. */
function ShareSheet() {
  return (
    <View className="flex-1" style={{ backgroundColor: "rgba(0,0,0,0.28)" }}>
      <View className="mt-4 flex-1 rounded-t-[22px] bg-surface px-1 pt-2">
        <View className="h-1 w-8 self-center rounded-full bg-line" />
        <View className="px-3 pt-2">
          <MockText size={11} weight="medium">
            Sharing image
          </MockText>
        </View>
        <View className="mt-2 items-center">
          <Thumbnail />
        </View>
        <View className="mx-3 my-3 h-px bg-line" />
        <View className="flex-row">
          {PEOPLE.map(([letter, hue]) => (
            <Target key={letter}>
              <View className="h-8 w-8 items-center justify-center rounded-full" style={{ backgroundColor: hue }}>
                <MockText size={12} weight="medium" color="#FFFFFF">
                  {letter}
                </MockText>
              </View>
            </Target>
          ))}
        </View>
        <View className="mt-3 flex-row">
          {[MessageCircle, Mail, ImageIcon, Bluetooth].map((glyph, i) => (
            <Target key={i}>
              <AppIcon icon={glyph} />
            </Target>
          ))}
        </View>
        <View className="mt-3 flex-row">
          <Target name="Finlyt">
            <Tap hand="side">
              <Coin size={32} />
            </Tap>
          </Target>
          {[Cloud, Folder, Printer].map((glyph, i) => (
            <Target key={i}>
              <AppIcon icon={glyph} />
            </Target>
          ))}
        </View>
      </View>
    </View>
  );
}

/** Step 3: Finlyt's receipt screen with what it read. */
function CheckScreen() {
  return (
    <View className="flex-1 px-3">
      <MockText size={12} weight="semibold" style={{ marginTop: 4, marginLeft: 2 }}>
        Scan a receipt
      </MockText>
      <View className="mt-3 rounded-2xl bg-surface p-3">
        <MockText size={11} weight="semibold">
          Does this look right?
        </MockText>
        <View className="mt-2.5 flex-row gap-2.5">
          <View className="rounded-md border border-line bg-bg p-1" style={{ width: 30, height: 46 }}>
            <View className="h-2 w-2 self-center rounded-full" style={{ backgroundColor: SHOP_HUE }} />
            <MockLine width={18} height={2.5} className="mt-1.5 self-center" />
            <MockLine width={14} height={2.5} className="mt-1 self-center" />
          </View>
          <View className="flex-1">
            <View className="flex-row items-center gap-1.5">
              <View className="h-5 w-5 items-center justify-center rounded-full bg-bg">
                <Icon icon={categoryIcon("Food")} size={10} tone="muted" />
              </View>
              <MockText size={10} weight="medium">
                {SHOP}
              </MockText>
            </View>
            <MockText size={20} weight="bold" style={{ lineHeight: 26, marginTop: 3, letterSpacing: -0.4 }}>
              {PAID}
            </MockText>
            <MockText size={8} tone="muted">
              Today, 1:05 pm · Food · UPI
            </MockText>
          </View>
        </View>
      </View>
      <MockText size={10} weight="semibold" style={{ marginTop: 14 }}>
        Does anyone owe you for this?
      </MockText>
      <View className="mt-2 flex-row rounded-full bg-surface p-0.5">
        <View className="flex-1 items-center rounded-full bg-bg py-1.5">
          <MockText size={9} weight="medium">
            Just me
          </MockText>
        </View>
        <View className="flex-1 items-center py-1.5">
          <MockText size={9} tone="muted">
            Someone owes me
          </MockText>
        </View>
      </View>
      <View className="flex-1" />
      <View className="pb-2">
        <Tap>
          <View className="h-9 items-center justify-center rounded-full bg-brand">
            <MockText size={11} weight="semibold" tone="onBrand">
              Save {PAID}
            </MockText>
          </View>
        </Tap>
      </View>
    </View>
  );
}

export default function ShareGuide() {
  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-16 pt-2">
      <GuideIntro>
        Paid with GPay, PhonePe or Paytm? Send the payment screen to Finlyt. It reads the amount, who you paid and
        when, and you check it before it&apos;s saved.
      </GuideIntro>

      <GuideStep
        n={1}
        title="Open the payment and tap Share"
        text="Right after paying, or later from the app's history. Open the payment's details and tap Share."
      >
        <Phone height={330}>
          <PaymentScreen />
        </Phone>
      </GuideStep>

      <GuideStep
        n={2}
        title="Pick Finlyt"
        text="Android's share menu opens. Tap Finlyt. Not in sight? Scroll down the list of apps."
      >
        <Phone height={390}>
          <ShareSheet />
        </Phone>
      </GuideStep>

      <GuideStep
        n={3}
        title="Check it and save"
        text="Finlyt opens and reads the screen. Check the amount and the name, say if anyone owes you for it, and save."
      >
        <Phone height={310}>
          <CheckScreen />
        </Phone>
      </GuideStep>

      <GuideNotes
        items={[
          {
            icon: MessageSquareText,
            text: "A bank SMS works too. In Messages, long-press the SMS, tap Share (on some phones it's under ⋮), then Finlyt. It's read like a pasted SMS.",
          },
          { icon: ImageIcon, text: "A photo of a bill from your gallery works the same way as a payment screen." },
          { icon: Ban, text: "Money you received, payment requests and failed payments aren't logged." },
          { icon: Pin, text: "On most phones you can long-press Finlyt in the share menu and pin it, so it stays near the top." },
        ]}
      />
    </ScrollView>
  );
}
