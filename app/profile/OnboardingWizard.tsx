"use client";

import { FeedPhotoPreview } from "@/components/FeedPhotoPreview";
import { MatchingConsentField } from "@/components/MatchingConsentField";
import type { Locale } from "@/lib/strings";
import { isValidText } from "@/lib/input-validation";
import { useEffect, useRef, useState } from "react";

// Guided onboarding (#72): one question per screen (name → photo → I am → I want
// to meet), ending on an editable preview of the room card — the confirm screen
// IS the only write to the DB (see page.tsx). State lives in the parent; browser
// drafts exclude gender, interests and consent and restart before those answers.
// This component
// is presentational + navigation. Motion is a soft Expo.out fade per step, press
// scale 0.97, and it honours prefers-reduced-motion (globals.css .onb-step).

import type { GenderLabels, ProfileStrings } from "@/lib/strings";
import { LanguageSelector } from "@/app/LanguageSelector";
import { FIRST_NAME_MAX_LENGTH, PROFILE_BIO_MAX_LENGTH } from "@/lib/profile";
import {
  AgeGate,
  BioField,
  genderOptions,
  PhotoPicker,
  Segmented,
  type ProfileFormHandlers,
  type ProfileFormState,
} from "./fields";

// name · photo · gender · interest · bio · preview(confirm). The five questions
// carry the progress rail; the preview is a clean showcase of the room card, not
// a numbered step. Adulthood and matching agreement are confirmed separately at entry.
const QUESTION_COUNT = 5;
const PREVIEW_STEP = 5;
// Longer than the 380 ms step enter animation (`.onb-step` in globals.css).
const STEP_SETTLE_FALLBACK_MS = 1000;

export function OnboardingWizard({
  s,
  genderLabels,
  form,
  handlers,
  step,
  setStep,
  saving,
  message,
  resumed,
  onSubmit,
  locale,
  matchingConsent,
  setMatchingConsent,
}: {
  locale: Locale;
  matchingConsent: boolean;
  setMatchingConsent: (value: boolean) => void;
  s: ProfileStrings;
  genderLabels: GenderLabels;
  form: ProfileFormState;
  handlers: ProfileFormHandlers;
  step: number;
  setStep: (step: number) => void;
  saving: boolean;
  message: string;
  resumed: boolean;
  onSubmit: () => void;
}) {
  const options = genderOptions(genderLabels);
  const genderAdvanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelGenderAdvance() {
    if (genderAdvanceTimer.current !== null) {
      clearTimeout(genderAdvanceTimer.current);
      genderAdvanceTimer.current = null;
    }
  }

  useEffect(() => cancelGenderAdvance, [step]);

  // A double tap on Continue must not answer the next question too: the second
  // tap lands on the same spot, where the bio step shows its Skip button (#495).
  // The button ignores taps until the next step has finished its enter
  // animation; the timer only covers an animation that never reports its end.
  // It applies only to the step Continue opened, not one reached another way.
  const [settleStep, setSettleStep] = useState<number | null>(null);
  const settling = settleStep === step;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settled = () => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    setSettleStep(null);
  };
  useEffect(() => () => { if (settleTimer.current !== null) clearTimeout(settleTimer.current); }, []);

  const canContinue =
    (step === 0 && isValidText(form.firstName, FIRST_NAME_MAX_LENGTH)) ||
    (step === 1 && form.previewUrl !== "") ||
    (step === 2 && form.gender !== "") ||
    (step === 3 && form.interestedIn.length > 0) ||
    (step === 4 && isValidText(form.bio, PROFILE_BIO_MAX_LENGTH, false));

  const goNext = () => {
    cancelGenderAdvance();
    if (settling || !canContinue || step >= PREVIEW_STEP) return;
    setStep(step + 1);
    // Reduced motion shows the next step at once: nothing to wait for.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setSettleStep(step + 1);
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settled, STEP_SETTLE_FALLBACK_MS);
  };
  const goBack = () => {
    cancelGenderAdvance();
    settled();
    if (step > 0) setStep(step - 1);
  };

  const selectGender: ProfileFormHandlers["setGender"] = (gender) => {
    handlers.setGender(gender);
    cancelGenderAdvance();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStep(3);
    } else {
      genderAdvanceTimer.current = setTimeout(() => {
        genderAdvanceTimer.current = null;
        setStep(3);
      }, 250);
    }
  };

  if (step === PREVIEW_STEP) {
    return (
      <div key="preview" data-testid="onboarding-confirmation" className="onb-step grid h-[100dvh] grid-rows-[auto_minmax(8rem,1fr)_auto] overflow-y-auto">
        {/* The arrow keeps its 44px target; the title says what this card is. */}
        <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center px-6 pt-[max(.5rem,env(safe-area-inset-top))]">
          <button type="button" disabled={saving} onClick={goBack} aria-label={s.back}
            className="inline-flex min-h-11 min-w-11 items-center justify-center font-label text-xs uppercase tracking-widest text-taupe transition hover:text-cream disabled:opacity-50">
            <span aria-hidden>←</span>
          </button>
          <h1 className="night-kicker text-center text-[0.6875rem] leading-snug tracking-[0.2em]">{s.onb.previewKicker}</h1>
        </div>
        {/* Scale the reference feed together; keep actual form actions outside it. */}
        {/* The label sits under the card, on the page background, where it stays
            readable whatever the photo; the row reserves its line. */}
        <div className="flex min-h-0 items-center justify-center px-6 pb-8 pt-2">
          <button type="button" disabled={saving} onClick={() => { settled(); setStep(1); }} aria-label={s.onb.changePhoto}
            className="relative aspect-[9/19.5] h-full max-h-[34rem] max-w-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-champagne disabled:opacity-50">
            {form.previewUrl && <FeedPhotoPreview src={form.previewUrl} firstName={form.firstName.trim() || s.firstName} bio={form.bio} likeLabel={s.crop.likePreview} />}
            <span aria-hidden className="absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap font-body text-xs text-taupe underline underline-offset-4">{s.onb.changePhoto}</span>
          </button>
        </div>

        {/* Final consent stays at the moment of entry, above the submission. */}
        <div className="mx-auto w-full max-w-md space-y-2 bg-velvet px-6 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-2">
          <AgeGate
            checked={form.adultConfirmed}
            onChange={handlers.setAdultConfirmed}
            label={s.adultConfirm}
            compact disabled={saving}
          />
          <MatchingConsentField locale={locale} checked={matchingConsent} onChange={setMatchingConsent} disabled={saving} compact />
          {message && <Message>{message}</Message>}
          <button
            type="button"
            onClick={onSubmit}
            disabled={saving || !form.adultConfirmed || !matchingConsent}
            className="night-button night-button-primary min-h-11 w-full px-5 py-3 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? s.saving : s.save}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col px-6 pb-10 pt-10">
      <div>
        <div className="onb-progress" aria-hidden>
          {Array.from({ length: QUESTION_COUNT }, (_, index) => (
            <span
              key={index}
              className={index < step ? "done" : index === step ? "now" : ""}
            />
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="night-kicker">{s.onb.stepOf(step + 1, QUESTION_COUNT)}</p>
          {/* Language lives on the first screen only (the locale is a one-time
              choice at entry); after that it would just clutter the flow. */}
          {step === 0 ? (
            <LanguageSelector />
          ) : (
            <button
              type="button"
              onClick={goBack}
              className="font-label text-xs uppercase tracking-widest text-taupe transition hover:text-cream"
            >
              ← {s.back}
            </button>
          )}
        </div>
        {resumed && (
          <p className="mt-3 text-xs font-light text-blush/80">
            {s.onb.resumeNote}
          </p>
        )}
      </div>

      <div key={step} className="onb-step flex flex-1 flex-col justify-center py-10"
        onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === "onb-step-enter") settled(); }}>
        {step === 0 && (
          <StepBody prompt={s.onb.namePrompt} help={s.onb.nameHelp}>
            <input
              className="onb-input mt-8"
              autoFocus
              autoComplete="given-name"
              enterKeyHint="next"
              placeholder={s.firstName}
              value={form.firstName}
              aria-invalid={!isValidText(form.firstName, FIRST_NAME_MAX_LENGTH)}
              onChange={(event) => handlers.setFirstName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.repeat) {
                  event.preventDefault();
                  goNext();
                }
              }}
            />
            {form.firstName.trim() && !isValidText(form.firstName, FIRST_NAME_MAX_LENGTH) && <p role="alert" className="mt-2 text-sm text-blush">{s.firstNameTooLong}</p>}
          </StepBody>
        )}

        {step === 1 && (
          <StepBody prompt={s.onb.photoPrompt} help={s.onb.photoHelp}>
            <div className="mt-10">
              <PhotoPicker
                previewUrl={form.previewUrl}
                onChange={handlers.onPhotoChange}
                label={s.addPhoto}
                size="lg"
                onRecrop={handlers.onRecrop}
                editLabel={s.crop.edit}
                disabled={saving || handlers.photoBusy}
              />
            </div>
            {message && <Message center>{message}</Message>}
          </StepBody>
        )}

        {step === 2 && (
          <StepBody prompt={s.onb.genderPrompt}>
            <div className="mt-8">
              <Segmented
                layout="row"
                options={options}
                isOn={(gender) => form.gender === gender}
                onToggle={selectGender}
                ariaLabel={s.iAm}
              />
            </div>
          </StepBody>
        )}

        {step === 3 && (
          <StepBody prompt={s.onb.interestPrompt} help={s.onb.interestHelp}>
            <div className="mt-8">
              <Segmented
                layout="row"
                options={options}
                isOn={(gender) => form.interestedIn.includes(gender)}
                onToggle={handlers.toggleInterest}
                ariaLabel={s.iWantToMeet}
              />
            </div>
          </StepBody>
        )}

        {step === 4 && (
          <StepBody prompt={s.onb.bioPrompt} help={s.onb.bioHelp}>
            <BioField form={form} handlers={handlers} s={s} className="onb-input mt-8 h-32 resize-none" />
          </StepBody>
        )}
      </div>

      <div className="space-y-4">
        <button
          type="button"
          onClick={goNext}
          disabled={!canContinue}
          aria-disabled={settling || undefined}
          className={`night-button night-button-primary w-full px-5 py-4 disabled:cursor-not-allowed disabled:opacity-40${settling ? " pointer-events-none" : ""}`}
        >
          {step === 4 && !form.bio.trim() ? s.onb.skip : s.onb.continue}
        </button>
        <p className="flex items-center justify-center gap-2 font-label text-[9.5px] uppercase tracking-[0.16em] text-taupe">
          <span className="h-1 w-1 rounded-full bg-blush" aria-hidden />
          {s.onb.reassure}
        </p>
      </div>
    </div>
  );
}

function StepBody({
  prompt,
  help,
  children,
}: {
  prompt: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h2 className="font-display text-[2.4rem] font-medium italic leading-[1.05] text-cream">
        {prompt}
      </h2>
      {help && <p className="mt-3 text-sm font-light text-taupe">{help}</p>}
      {children}
    </div>
  );
}

function Message({
  children,
  center,
}: {
  children: React.ReactNode;
  center?: boolean;
}) {
  return (
    <p
      className={`night-alert ${center ? "mt-6" : ""}`}
    >
      {children}
    </p>
  );
}
