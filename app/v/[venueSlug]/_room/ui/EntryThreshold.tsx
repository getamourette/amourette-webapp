import type { ReactNode } from "react";

// The entry threshold (#103): the full-bleed night as a doorway, shared by
// every pre-feed state (loading, closed, left, error, not-found). The venue is
// the hero on a warm ember; the calm centred column fades in (curtain), then
// hands off to the live feed. Each state composes its own inner content.
export function EntryThreshold({
  ember = false,
  children,
}: {
  ember?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="night-shell flex min-h-[100dvh] flex-col items-center justify-center px-8 py-12 text-cream">
      {ember && <div className="entry-ember" aria-hidden />}
      <div className="night-content animate-curtain flex w-full max-w-sm flex-col items-center text-center">
        {children}
      </div>
    </main>
  );
}
