import { parseBookingEvent } from "@/lib/booking";
import { landingBookingHref, landingHref } from "@/lib/landing-night";
import { launchRpc } from "@/lib/server/launch-service";

export const runtime = "nodejs";

// #620: the one address shared on Instagram, a story or a flyer. It sends the
// visitor to the reservation page of the night the landing page shows right now
// (same rule: launch_next_booking_event, landing visibility included), so the
// link survives a night being cancelled and recreated. No bookable night, or a
// failed read, sends them to the landing page, which has its own states. `via`
// is relayed only when the landing rule accepts it; other parameters are dropped.
// Temporary and never stored: the next request must follow a recreated night.
// Like the event page's server read, it spends no address budget.
export async function GET(request: Request) {
  const search = new URL(request.url).search;
  let location = landingHref(search);
  try {
    const event = await launchRpc()("launch_next_booking_event", {});
    if (event !== null) location = landingBookingHref(parseBookingEvent(event).night_id, search);
  } catch { /* The landing page reads the night again and shows the waitlist if it must. */ }
  return new Response(null, { status: 307, headers: { Location: location, "Cache-Control": "private, no-store" } });
}
