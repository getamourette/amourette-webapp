"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { type Locale } from "@/lib/strings";
import { isRecord, isUuid } from "@/lib/input-validation";
import { bookingStrings } from "@/lib/booking-strings";
import { storedBookingLifetime } from "@/lib/booking";
import { bookingRequest, BookingError } from "@/lib/booking-client";
import { storeBooking } from "@/lib/booking-storage";
import { bookingLocale } from "@/lib/booking-storage";
import { BookingShell } from "./BookingShell";
import { ReservationView } from "./ReservationView";
import styles from "./booking.module.css";
type Proof = { id: string; token: string };
export function AccessView() {
  const read = useRef(false);
  // #631: once exchanged, this page shows the reservation at its own address. The address, not
  // component state, decides it: a back navigation restores this page at that address too.
  const opened = usePathname().split("/")[2];
  // The server paints French, the launch audience's language, as on the event page (#603).
  const [locale, setLocale] = useState<Locale>("fr"); const s = bookingStrings[locale];
  // "opening" is the automatic exchange (#405); "manual" keeps the button as the fallback when it fails.
  const [phase, setPhase] = useState<"reading" | "opening" | "manual" | "missing" | "superseded">("reading");
  const [proof, setProof] = useState<Proof | null>(null); const busyRef = useRef(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function open(proof: Proof, text: typeof s) {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setError("");
    try {
      // Confirm that secure browser storage works before rotating the credential.
      const probe = "amourette-reservation-probe";
      try { sessionStorage.setItem(probe, "ok"); if (sessionStorage.getItem(probe) !== "ok") throw new Error(); sessionStorage.removeItem(probe); }
      catch { setError(text.storage); setPhase("manual"); return; }
      const result = await bookingRequest("access", { action: "exchange", ...proof });
      if (!isRecord(result) || !isUuid(result.id) || typeof result.access !== "string") throw new Error();
      storeBooking({ id: result.id, access: result.access, expires: Date.now() + storedBookingLifetime });
      // #631: the reservation opens in place. A navigation to its route would wait for a
      // server render and the page's own code before the first reservation read starts.
      window.history.replaceState(null, "", `/reservations/${result.id}`);
    } catch (e) {
      const failure = e instanceof BookingError ? e : null; const superseded = failure?.code === "superseded_access";
      setError(superseded ? text.accessSuperseded : failure?.status === 401 ? text.accessExpired : failure?.status === 429 ? text.rate : text.error);
      // A replaced link is final: retrying it or requesting yet another link cannot help (#405).
      setPhase(superseded ? "superseded" : "manual");
    }
    finally { busyRef.current = false; setBusy(false); }
  }
  useEffect(() => {
    // A reservation restored at its own address has no fragment to read.
    if (read.current || isUuid(opened ?? "")) return; read.current = true;
    const raw = window.location.hash.slice(1); window.history.replaceState(null, "", window.location.pathname);
    Promise.resolve().then(() => {
      const locale = bookingLocale(); setLocale(locale);
      const parts = raw.split(".");
      if (!(parts.length === 2 && isUuid(parts[0]) && /^[a-f0-9]{64}$/.test(parts[1]))) { setPhase("missing"); return; }
      const value = { id: parts[0], token: parts[1] }; setProof(value); setPhase("opening");
      // The exchange stays a script-issued POST, so a mail scanner or link preview that only
      // fetches the page still does nothing. It also waits for a visible document: a page
      // prerendered or opened in the background by a prefetcher rotates no credential.
      const start = () => {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", start); void open(value, bookingStrings[locale]);
      };
      document.addEventListener("visibilitychange", start); start();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once: the fragment is read and removed on load.
  }, []);
  if (opened && isUuid(opened)) return <ReservationView id={opened.toLowerCase()} initialLocale={locale} />;
  return <BookingShell locale={locale} setLocale={setLocale}><section className="max-w-lg"><h1 className={styles.title}>{s.reservation}</h1>
    {phase === "opening" && <p role="status" className={styles.lead}>{s.opening}</p>}
    {phase === "manual" && <p className={styles.lead}>{s.accessIntro}</p>}
    {phase === "missing" && <p className={styles.lead}>{s.accessReopen}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {phase === "manual" && proof && <button className={`${styles.button} mt-6`} disabled={busy} aria-busy={busy} onClick={() => void open(proof, s)}>{busy ? s.submitting : s.openAccess}</button>}
    {(phase === "manual" || phase === "missing") && <p className={styles.note}>{s.recoveryEntry}</p>}
  </section></BookingShell>;
}
