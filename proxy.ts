import { NextResponse, type NextRequest } from "next/server";
import { adminWorkspaceRouteResponse } from "@/lib/admin-venue-workspace";
import {
  STREET_CARD_REDIRECT_HEADERS,
  STREET_CARD_REDIRECT_STATUS,
  legacyStreetLandingRedirect,
} from "@/lib/street-card-redirect";

export function proxy(request: NextRequest) {
  const streetTarget = legacyStreetLandingRedirect(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
    request.method,
  );
  if (streetTarget) {
    return NextResponse.redirect(new URL(streetTarget, request.url), {
      status: STREET_CARD_REDIRECT_STATUS,
      headers: STREET_CARD_REDIRECT_HEADERS,
    });
  }

  const response = adminWorkspaceRouteResponse(request.nextUrl.pathname);
  if (!response) return NextResponse.next();
  if (response.status === 308) {
    return NextResponse.redirect(new URL(response.location, request.url), 308);
  }
  return new NextResponse(
    '<!doctype html><html lang="en"><head><meta name="robots" content="noindex"><title>Not found</title></head><body><main><h1>404</h1><p>This page could not be found.</p><a href="/admin">Back to Nights</a></main></body></html>',
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

// Only URL syntax, legacy aliases and the temporary street-card landing redirect
// belong here; founder access stays in RLS.
export const config = {
  matcher: [
    { source: "/", has: [{ type: "query", key: "via", value: "street" }] },
    "/admin/venues/:venueId",
    "/admin/venues/:venueId/nights/:nightId",
    "/admin/nights/:nightId",
  ],
};
