"use client";

import { useEffect, useSyncExternalStore } from "react";
import { browserLocale, isLocale, type Locale } from "@/lib/strings";
import { storageGet, storageRemove, storageSet } from "@/lib/safe-storage";

const LOCALE_STORAGE_KEY = "amourette-locale";
const LEGACY_LOCALE_STORAGE_KEY = "paramour-locale";
const LOCALE_CHANGE_EVENT = "amourette-locale-change";

// A choice storage refused to keep still holds for this page (Z6-M2): it wins
// over an older stored value that the refused write could not replace.
let chosenLocale: Locale | null = null;

function storedLocale(): Locale | null {
  if (typeof window === "undefined") return null;
  const value =
    storageGet("localStorage", LOCALE_STORAGE_KEY) ??
    storageGet("localStorage", LEGACY_LOCALE_STORAGE_KEY);
  return chosenLocale ?? (isLocale(value) ? value : null);
}

export function preferredLocale(fallback: Locale = browserLocale()): Locale {
  return storedLocale() ?? fallback;
}

export function setPreferredLocale(locale: Locale) {
  storageSet("localStorage", LOCALE_STORAGE_KEY, locale);
  storageRemove("localStorage", LEGACY_LOCALE_STORAGE_KEY);
  // Kept in memory only when the write did not land, so a choice made in
  // another tab still reaches this one through the storage event.
  chosenLocale = storageGet("localStorage", LOCALE_STORAGE_KEY) === locale ? null : locale;
  window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
}

const subscribe = (onStoreChange: () => void) => {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(LOCALE_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(LOCALE_CHANGE_EVENT, onStoreChange);
  };
};

export function usePreferredLocale(fallback?: Locale, serverLocale: Locale = "en"): Locale {
  return useSyncExternalStore<Locale>(
    subscribe,
    () => preferredLocale(fallback ?? browserLocale()),
    () => serverLocale
  );
}

// Locale for pre-venue pages (landing, profile), where there is no venue to
// derive a language from so we follow the browser. navigator.language does not
// exist during SSR, so reading it at render time makes the server output differ
// from the client and triggers a hydration mismatch. useSyncExternalStore is
// the hydration-safe path: React renders the server snapshot ("en") for the
// server and the first client paint, then swaps to the real browser locale.
// The landing page passes "fr": its launch audience is in Paris, so the server
// paints French and only other browsers switch after hydration (#603).
export function useBrowserLocale(serverLocale: Locale = "en"): Locale {
  return usePreferredLocale(undefined, serverLocale);
}

// The root layout cannot know the language a page shows (stored choice, venue
// city, browser), so each localized page declares it here once it renders
// (Z6-M6, #493). A wrong `lang` invites the browser's automatic translation,
// which rewrites text nodes under React and can crash the page.
export function useDocumentLanguage(locale: Locale) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
}
