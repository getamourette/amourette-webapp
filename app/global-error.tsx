"use client";

import { useSyncExternalStore } from "react";
import { browserLocale, t, type Locale } from "@/lib/strings";
import { preferredLocale } from "@/lib/useLocale";
import { appFontVariables } from "./fonts";
import "./globals.css";

// Last resort when the root layout or a page crashes (Z6-M2, #493): without it
// Next.js shows its own English "This page couldn't load" screen. This file
// replaces the root layout, so it brings its own document, styles and fonts.
// The language is read once on the client; the server and the first paint use
// English, like every other page.
const noSubscription = () => () => {};

function readLocale(): Locale {
  let fallback: Locale = "en";
  try {
    fallback = browserLocale();
  } catch {
    /* The crash may come from the browser itself: keep English. */
  }
  return preferredLocale(fallback);
}

export default function GlobalError() {
  const locale = useSyncExternalStore(noSubscription, readLocale, () => "en" as const);
  const s = t[locale].session;
  return (
    <html lang={locale} className={`${appFontVariables} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <main
          role="alert"
          aria-labelledby="global-error-title"
          data-testid="global-error"
          className="night-shell fixed inset-0 flex flex-col items-center justify-center px-8 text-center"
        >
          <div className="night-content flex w-full max-w-sm flex-col items-center gap-4">
            <h1 id="global-error-title" className="font-display text-3xl italic text-cream">
              {s.crashTitle}
            </h1>
            <p className="text-base font-light leading-relaxed text-blush">{s.crashBody}</p>
            {/* A full reload, not retry(): the crash may come from state that
                a re-render would hit again. */}
            <button
              type="button"
              className="night-button night-button-primary mt-4 w-full px-5 py-3"
              onClick={() => window.location.reload()}
            >
              {s.reload}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
