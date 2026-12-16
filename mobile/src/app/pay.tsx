// Scan & pay used to open here as a full page; now all of it is a sheet over Home
// (components/pay-sheet), as the user asked. This route stays for anything that still links to
// /pay: it goes back and opens the sheet.
import { router } from "expo-router";
import { useEffect } from "react";

import { useAuth } from "@/lib/auth";
import { logDraft } from "@/lib/log-draft";
import { payDraft } from "@/lib/pay-draft";

export default function Pay() {
  const { user } = useAuth();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
    void payDraft.start(user?.id ?? null).then((r) => r.error && logDraft.notice(r.error));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the link opens
  }, []);
  return null;
}
