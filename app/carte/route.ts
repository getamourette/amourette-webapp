import {
  STREET_CARD_REDIRECT_HEADERS,
  STREET_CARD_REDIRECT_STATUS,
  STREET_CARD_REDIRECT_TARGET,
} from "@/lib/street-card-redirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dynamic QR address printed on timeless street cards. Always temporary (307)
// and uncached so browsers never pin the current destination when it changes.
export function GET() {
  return new Response(null, {
    status: STREET_CARD_REDIRECT_STATUS,
    headers: {
      Location: STREET_CARD_REDIRECT_TARGET,
      ...STREET_CARD_REDIRECT_HEADERS,
    },
  });
}
