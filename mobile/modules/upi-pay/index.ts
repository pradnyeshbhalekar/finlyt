// Scan & pay's native side (Android): Google's QR scanner (run by Play services, no camera
// permission), the payment apps on the phone that open upi:// links, and handing a payment to
// one of them and hearing back how it went. Optional, so a build without the module says the
// app needs updating instead of crashing.
import { requireOptionalNativeModule } from "expo";

/** A payment app on this phone: GPay, PhonePe, Paytm, a bank's app. */
export type UpiApp = {
  /** Its Android package, "com.google.android.apps.nbu.paisa.user". */
  id: string;
  name: string;
  /** Its icon as a PNG file in the app's cache, or null if it couldn't be drawn. */
  icon: string | null;
};

/** What the payment app handed back. Apps differ: some answer in `response`, some in `extras`,
 *  some not at all (then both are empty and Finlyt asks). */
export type UpiReply = {
  resultCode: number;
  /** "txnId=…&responseCode=00&Status=SUCCESS&txnRef=…", as the UPI spec has it. */
  response: string | null;
  extras: Record<string, string>;
};

type UpiPayModule = {
  /** Asks Play services to fetch its scanner now, so the first scan doesn't have to wait. */
  prepare(): Promise<boolean>;
  /** Opens the scanner. Resolves with the QR's text, or null if it was closed. */
  scan(): Promise<string | null>;
  apps(): Promise<UpiApp[]>;
  /** Opens `uri` (upi://pay?…) in the app `appId` ("" for Android's own "Pay with" chooser);
   *  resolves when the person is back in Finlyt. */
  pay(uri: string, appId: string): Promise<UpiReply>;
};

export const UpiPay = requireOptionalNativeModule<UpiPayModule>("UpiPay");
