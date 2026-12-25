import type { Lang } from "@shared/i18n";
import { api } from "./api";
import { readPrefs, savePrefs, type Prefs } from "./prefs";

export type PushState = "unsupported" | "ios" | "denied" | "off" | "on";

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad/.test(navigator.userAgent);

export async function pushState(): Promise<PushState> {
  // On iPhone and iPad push only exists once the page is on the home screen.
  if (!supported()) return isIos() ? "ios" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? "on" : "off";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Call only from a click: this is what makes the browser ask for permission. */
export async function subscribe(
  filters: NonNullable<Prefs["push"]>,
  lang: Lang,
): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") return pushState();
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>("/push/key");
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(key),
    }));
  await api("/push/subscribe", "POST", {
    subscription: subscription.toJSON(),
    filters: { ...filters, lang },
  });
  savePrefs({ push: filters });
  return "on";
}

export async function unsubscribe(): Promise<PushState> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await api("/push/unsubscribe", "POST", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  return "off";
}

/** Notifications follow the language of the page. */
export async function updatePushLanguage(lang: Lang): Promise<void> {
  const filters = readPrefs().push;
  if (filters && (await pushState()) === "on") await subscribe(filters, lang).catch(() => {});
}
