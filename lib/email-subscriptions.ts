import type { Locale } from "@/lib/strings";
import { supabase } from "@/lib/supabase";

export const EMAIL_SUBSCRIPTION_SOURCES = [
  "landing",
  "room_popup",
  "waiting_room",
  "empty_room",
  "subscription_management",
  // #617: the unticked next-nights box on the booking form.
  "reservation",
] as const;

export type EmailSubscriptionSource =
  (typeof EMAIL_SUBSCRIPTION_SOURCES)[number];

export function isEmailSubscriptionSource(value: unknown): value is EmailSubscriptionSource {
  return typeof value === "string" && (EMAIL_SUBSCRIPTION_SOURCES as readonly string[]).includes(value);
}

// Each value identifies the consent copy shown at that capture surface. Do not
// collapse these into a generic schema version: they are an audit record of
// what the owner accepted. Several surfaces can share one version — the three
// live-night ones show the same sentence — while staying distinct sources,
// because the version answers "what did they agree to" and the source answers
// "where did we ask".
export const EMAIL_CONSENT_VERSIONS: Record<EmailSubscriptionSource, string> = {
  landing: "landing-night-announcements-v2",
  room_popup: "global-live-night-email-v1",
  waiting_room: "global-live-night-email-v1",
  empty_room: "global-live-night-email-v1",
  subscription_management: "email-preferences-v2",
  reservation: "reservation-next-nights-v1",
};

export { normalizeEmail, isValidEmail } from "@/lib/input-validation";
import { normalizeEmail, isValidEmail } from "@/lib/input-validation";

export async function unsubscribeMyEmail(): Promise<
  "unsubscribed" | "already_unsubscribed" | "failure"
> {
  const { data, error } = await supabase.rpc(
    "unsubscribe_my_email_subscription"
  );
  if (error) throw error;
  if (data === "unsubscribed" || data === "already_unsubscribed") return data;
  return "failure";
}

export class InvalidEmailError extends Error {}

export async function getEmailSubscription(signal?: AbortSignal) {
  const query = supabase
    .from("email_subscriptions")
    .select(
      "user_id, email, locale, source, consent_version, status, subscribed_at, unsubscribed_at"
    );
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();

  if (error) throw error;
  return data;
}

export async function subscribeEmail(
  email: string,
  locale: Locale,
  source: EmailSubscriptionSource,
  signal?: AbortSignal,
): Promise<{ alreadySubscribed: boolean; email: string }> {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(email)) throw new InvalidEmailError();

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  signal?.throwIfAborted();
  if (sessionError || !session) throw sessionError ?? new Error("No authenticated user");
  const response = await fetch("/api/email/subscribe", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: normalizedEmail, locale, source }),
    signal,
  });
  if (response.status === 400) throw new InvalidEmailError();
  if (!response.ok) throw new Error("Could not save email subscription");
  return await response.json() as { alreadySubscribed: boolean; email: string };
}
