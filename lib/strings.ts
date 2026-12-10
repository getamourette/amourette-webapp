// Lightweight FR/EN/ES UI dictionary (see docs/decisions.md, 2026-06-19).
// No i18n framework yet: the app is a handful of screens, so a single typed
// dictionary is the cheap insurance that a later switch is a one-file change,
// not a hunt across components. Code stays English; only displayed strings live
// here. The brand name "Amourette" is never localized and stays inline in the UI.
//
// Locale defaults to the venue's city inside a room (Paris -> fr, NYC -> en)
// and to the browser language on the pre-venue pages (landing, profile). A
// user-selected language can override either default.

export const SUPPORTED_LOCALES = ["en", "fr", "es"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function isLocale(value: string | null | undefined): value is Locale {
  return SUPPORTED_LOCALES.some((locale) => locale === value);
}

// Cities whose room is shown in French. Extend as venues grow; everything else
// defaults to English.
const FRENCH_CITIES = new Set(["paris"]);

export function localeForCity(city: string | null | undefined): Locale {
  if (city && FRENCH_CITIES.has(city.trim().toLowerCase())) return "fr";
  return "en";
}

// The public Instagram account, linked from the landing footer (#345).
export const INSTAGRAM_URL = "https://www.instagram.com/amouretteapp/";

// Browser-language fallback for pages reached before a venue is known.
export function browserLocale(): Locale {
  const language = typeof navigator !== "undefined"
    ? navigator.language?.toLowerCase()
    : "";
  if (language?.startsWith("fr")) {
    return "fr";
  }
  if (language?.startsWith("es")) {
    return "es";
  }
  return "en";
}

type Dict = {
  landing: {
    welcome: string;
    tagline: string;
    settingUp: string;
    // Any failure to load the gate, shown with a retry button (#244).
    sessionError: string;
    retry: string;
    // Returning-user gate (see docs/decisions.md, 2026-07-01).
    welcomeBack: string;
    newVisitorLead: string;
    returningLead: string;
    yourProfile: string;
    editProfile: string;
    // Cold-acquisition waitlist (feeds email_subscriptions, #105), shown on the
    // landing page while no night is open for booking (#603).
    waitlistHelp: string;
    waitlistInvalid: string;
    waitlistError: string;
    // Footer link to the public Instagram account (#345).
    instagram: string;
  };
  profile: {
    title: string;
    subtitle: string;
    // Edit mode (returning user updating an existing profile).
    editTitle: string;
    editSubtitle: string;
    saveChanges: string;
    back: string;
    // Section heading for the identity group in the editor (photo, name, bio,
    // gender). The preference group reuses `iWantToMeet`.
    youSection: string;
    // Unsaved-changes guard when leaving the editor with pending edits.
    discardTitle: string;
    discardBody: string;
    discardConfirm: string;
    discardKeep: string;
    tonightAt: (venue: string) => string;
    ageTitle: string;
    ageSubtitle: string;
    trustPills: string[];
    addPhoto: string;
    firstName: string;
    bioOptional: string;
    iAm: string;
    iWantToMeet: string;
    adultConfirm: string;
    save: string;
    saving: string;
    sessionError: string;
    loadFailed: string;
    retry: string;
    needFirstName: string;
    firstNameTooLong: string;
    bioTooLong: string;
    bioCounter: (count: number) => string;
    bioRemove: (count: number) => string;
    bioInvalid: string;
    needPhoto: string;
    needGender: string;
    needInterest: string;
    needAdult: string;
    photoInvalidType: string;
    photoTooLarge: string;
    photoTooManyPixels: string;
    photoHeicUnsupported: string;
    photoHeicTooLarge: string;
    photoPrepareFailed: string;
    photoBusy: string;
    photoBusyRetrying: string;
    photoRestoring: string;
    photoRejected: string;
    photoReviewFailed: string;
    photoUploadFailed: string;
    photoSaveNetwork: string;
    photoSaveRetrying: string;
    photoCropTooLarge: string;
    genericError: string;
    crop: {
      kicker: string;
      roundKicker: string;
      next: string;
      back: string;
      edit: string;
      context: string;
      title: string;
      cancel: string;
      chooseAnother: string;
      usePhoto: string;
      processing: string;
      exportFailed: string;
      loadFailed: string;
      sourceLoadFailed: string;
      help: string;
      imageAlt: string;
      stale: string;
      likePreview: string;
      recrop: string;
      roundTitle: string;
      roundHelp: string;
      legacy: string;
      pending: string;

    };
    // Guided onboarding wizard (#72). The flow asks one question per screen and
    // ends on an editable preview of the room card; edit mode reuses the same
    // field widgets on a single screen.
    onb: {
      stepOf: (n: number, total: number) => string;
      namePrompt: string;
      nameHelp: string;
      photoPrompt: string;
      photoHelp: string;
      genderPrompt: string;
      interestPrompt: string;
      interestHelp: string;
      bioPrompt: string;
      bioHelp: string;
      previewKicker: string;
      changePhoto: string;
      continue: string;
      skip: string;
      reassure: string;
      resumeNote: string;
    };
  };
  genders: { woman: string; man: string; nonbinary: string };
  room: {
    // Entry threshold (#103): the loading state as a designed doorway. Kicker
    // above the venue name, the tag beside the live-dot, and the discreet-like
    // reassurance (the north star: no public rejection, ever).
    enterKicker: string;
    enterLiveTag: string;
    enterReassure: string;
    // Generic technical failure (anonymous sign-in off, etc.); loadError is the
    // body under this title.
    errorTitle: string;
    loadError: string;
    retry: string;
    // The slug matches no venue: notFoundTitle over venueNotFound (the body).
    notFoundTitle: string;
    venueNotFound: string;
    // No venue night currently accepts participants.
    closedTitle: string;
    closedBody: string;
    // A founder removed this participant for tonight: neutral, no reason (#517).
    removedTitle: string;
    removedBody: string;
    pausedTitle: string;
    pausedBody: string;
    cancelledTitle: string;
    cancelledBody: string;
    endedTitle: string;
    endedBody: string;
    backHome: string;
    preLaunch: {
      title: string;
      body: string;
      deadline: (time: string) => string;
      earlier: string;
      count: (count: number) => string;
    };
    justArrived: string;
    newArrivalCue: string;
    profileActions: string;
    roomActions: string;
    editProfile: string;
    firstTimeHintTitle: string;
    firstTimeHintBody: string;
    firstTimeHintDismiss: string;
    // #617: where the next dates are announced (waiting room, empty room, after
    // leaving). The visible text is the link name: no separate aria-label.
    instagramTitle: string;
    instagramBody: string;
    // Empty live-room state: the room is live but no compatible profile yet. The
    // count itself is rendered as a big numeral; this is the label under it.
    roomCount: (count: number) => string;
    // Compact live status in the room chrome header (red dot + this), e.g.
    // "23 here now" — shorter than roomCount's sentence.
    liveStatus: (count: number) => string;
    nightEnd: (time: string) => string;
    // Said instead of nightEnd when the night ends at 00:00 venue time.
    nightEndMidnight: string;
    // Collapsed matches pill label, e.g. "2 matches".
    matchesCount: (count: number) => string;
    // Empty live-room state (#118), separate from the pre-launch waiting room.
    // The live count is not repeated here — the persistent room chrome shows it.
    //
    // Three variants, never more: what the participant can act on is identical
    // in all of them, so the only thing that changes is how honest the framing
    // is about what is happening in the room.
    //   alone   — you are the only one checked in (roomCount <= 1).
    //   emptied — same, but the room had people earlier this session.
    //   live    — people are here, your feed is empty. Never say why: block,
    //             preference, and visibility are indistinguishable client-side
    //             (RLS strips them alike), and explaining would announce a
    //             rejection. "for you" is the honest hedge.
    empty: {
      aloneTitle: string;
      aloneBody: string;
      emptiedTitle: string;
      emptiedBody: string;
      liveTitle: string;
      liveBody: string;
      kicker: string;
      // Transient notice when the feed drains under the participant. True
      // whether they left, blocked, or matched — and it never says which.
      feedDrained: string;
    };
    // The bio is the only real "improve your odds" lever (no second photo).
    // Shared by the empty live room and the pre-launch waiting room (#147) so
    // the two screens never drift apart.
    bio: {
      emptyTitle: string;
      emptyBody: string;
      emptyBadge: string;
      fullTitle: string;
      fullBody: string;
    };
    like: string;
    liked: string;
    removeLike: (name: string) => string;
    likeRefreshNotice: string;
    likeRefreshFailed: string;
    likeError: string;
    unlikeError: string;
    leave: string;
    leaveError: string;
    leaveConfirmTitle: string;
    leaveConfirmBody: string;
    leavePreserved: string;
    leaveStay: string;
    leaveVenue: (venue: string) => string;
    leaving: string;
    giveFeedback: string;
    feedbackBeforeLeaving: string;
    feedbackTitle: string;
    feedbackPrompt: string;
    feedbackPlaceholder: string;
    feedbackSubmit: string;
    feedbackSending: string;
    feedbackThanks: string;
    feedbackError: string;
    feedbackPresenceError: string;
    feedbackInvalid: string;
    feedbackAlreadySent: string;
    feedbackDone: string;
    goInvisible: string;
    invisibleTitle: string;
    invisibleBody: string;
    becomeVisible: string;
    visibilityError: string;
    matchKicker: string;
    matchTitle: string;
    matchBody: string;
    matchDismiss: string;
    leftTitle: string;
    leftBody: string;
    departedTitle: string;
    departedBody: string;
    rejoin: string;
    rejoinVenue: (venue: string) => string;
    chat: string;
    openChat: string;
    activeMatches: string;
    conversationHint: string;
    openConversation: (name: string) => string;
    block: string;
    blockTitle: (name: string) => string;
    blockBody: string;
    blockReasonOptional: string;
    blockReason: string;
    blockSubmit: string;
    // Native confirm still used by the chat block flow (out of the room-popup
    // redesign scope). The room block popup uses blockBody in-modal instead.
    blockError: string;
    report: string;
    reportTitle: (name: string) => string;
    reportReason: string;
    reportNote: string;
    reportNoteRequired: string;
    reportNoteRequiredError: string;
    noteTooLong: string;
    reportSubmit: string;
    reportCancel: string;
    reportClose: string;
    reportSuccess: string;
    reportError: string;
    reportEligibilityError: string;
    reportBlockPrompt: string;
    reportAlready: string;
    reportSending: string;
    blockAlsoReport: string;
    reportSomeone: string;
    reportSomeoneTitle: string;
    reportSomeoneBody: string;
    reportSomeoneEmpty: string;
    reportSomeoneChoose: (name: string) => string;
    reportReasons: {
      harassment: string;
      fake_profile: string;
      underage: string;
      unsafe_behavior: string;
      other: string;
    };
  };
  chat: {
    loading: string;
    unavailable: string;
    backToRoom: string;
    expiresTonight: string;
    empty: string;
    typing: (name: string) => string;
    send: string;
    sendError: string;
    deliverySending: string;
    deliveryFailed: string;
    messageInvalid: string;
    pendingLimit: string;
    deliveryRetry: string;
    deliveryRetrying: string;
    deliveryRecovered: string;
    scrollToLatest: string;
    newMessages: (count: number) => string;
    closed: string;
    presence: string;
    departed: string;
    messagingPaused: string;
    openerTitle: string;
    openerNote: string;
    openerNoteUntil: (time: string) => string;
    // Said instead of openerNoteUntil when the night ends at 00:00 venue time.
    openerNoteMidnight: string;
    loadFailed: string;
    retry: string;
    suggestions: readonly string[];
    viewProfile: (name: string) => string;
    closeProfile: string;
    backToConversation: string;
  };
  // Shown over any guest page when the session cannot be used (#480).
  session: {
    reconnectingTitle: string;
    reconnectingBody: string;
    endedTitle: string;
    endedBody: string;
    startAgain: string;
    // Last-resort screen when a page crashes (app/global-error.tsx).
    crashTitle: string;
    crashBody: string;
    reload: string;
  };
};

// Convenience aliases so components can type their string props without the
// whole Dict (which stays internal).
export type ProfileStrings = Dict["profile"];
export type GenderLabels = Dict["genders"];

export const t: Record<Locale, Dict> = {
  en: {
    landing: {
      welcome: "Inside the room",
      tagline: "Scan. Tap. Start your night.",
      settingUp: "Opening the room…",
      sessionError: "Couldn’t load Amourette. Nothing was lost.",
      retry: "Try again",
      welcomeBack: "Good to see you again",
      newVisitorLead: "Scan the QR at the bar to join the night.",
      returningLead: "Scan the bar’s QR to join tonight.",
      yourProfile: "Your profile",
      editProfile: "Edit my profile",
      waitlistHelp: "Leave your email to hear about upcoming nights. You can unsubscribe anytime.",
      waitlistInvalid: "Enter a valid email address.",
      waitlistError: "Couldn’t save your email. Try again in a moment.",
      instagram: "Follow us on Instagram",
    },
    profile: {
      title: "Your profile is your vibe",
      subtitle: "A real first name, a clear photo, and the energy you bring.",
      editTitle: "Edit my profile",
      editSubtitle: "A new photo, a few more words?",
      saveChanges: "Save changes",
      back: "Back",
      youSection: "You",
      discardTitle: "Discard changes?",
      discardBody: "Your changes won’t be saved.",
      discardConfirm: "Discard changes",
      discardKeep: "Keep editing",
      tonightAt: (venue) => `Tonight at ${venue}`,
      ageTitle: "Confirm your age",
      ageSubtitle: "Amourette is for people aged 18 and over.",
      trustPills: ["Discreet taps", "Mutual only", "You stay in control"],
      addPhoto: "Add a photo",
      firstName: "First name",
      bioOptional: "Bio (optional)",
      iAm: "I am",
      iWantToMeet: "I’d like to meet",
      adultConfirm: "I’m 18 or older.",
      save: "Join tonight",
      saving: "Saving…",
      sessionError: "Couldn’t start your session. Refresh the page to try again.",
      loadFailed: "The connection failed while loading your profile. Nothing was lost.",
      retry: "Try again",
      needFirstName: "Enter your first name.",
      firstNameTooLong: "Your first name can be up to 30 characters long.",
      bioTooLong: "Your bio can be up to 300 characters long.",
      bioCounter: (count) => `${count} / 300 characters`,
      bioRemove: (count) => `Remove ${count} character${count === 1 ? "" : "s"} to save your bio.`,
      bioInvalid: "Your bio contains invalid text or too much raw data. Please edit it.",
      needPhoto: "Add a profile photo.",
      needGender: "Choose your gender.",
      needInterest: "Choose who you’d like to meet.",
      needAdult: "Confirm that you’re 18 or older.",
      photoInvalidType: "Choose a photo in JPG, PNG, WebP, HEIC or HEIF format.",
      photoTooLarge: "Choose a photo no larger than 20 MiB.",
      photoTooManyPixels: "This photo is too big to send. Choose another one.",
      photoHeicUnsupported: "We can't preserve this HEIC photo's format or colours yet. Choose another photo.",
      photoHeicTooLarge: "This photo is too large to prepare at full quality. Choose another photo.",
      photoPrepareFailed: "Couldn't prepare this photo. Try again or choose another photo.",
      photoBusy: "Lots of people are arriving at once. Try again.",
      photoBusyRetrying: "Lots of people are arriving at once. Retrying…",
      photoRestoring: "Getting your photo back…",
      photoRejected:
        "Please use a clear real photo of your face. No blank images, memes, screenshots, group photos, or hidden faces.",
      photoReviewFailed: "Couldn't check your photo. Try again.",
      photoUploadFailed: "Couldn’t upload your photo. Try again.",
      photoSaveNetwork: "The network is too weak. Your photo and framing are kept, try again.",
      photoSaveRetrying: "Slow connection. Trying again…",
      photoCropTooLarge: "This crop is too large to save at full quality. Choose a tighter crop.",
      genericError: "Something went wrong. Try again.",
      crop: {
        context: "This is how you’ll appear in your conversations",
        edit: "Edit",
        back: "Back",
        next: "Next",
        roundKicker: "2 of 2",
        kicker: "1 of 2",
        title: "Your photo for tonight",
        cancel: "Cancel",
        chooseAnother: "Choose another photo",
        usePhoto: "Confirm",
        processing: "Working…",
        exportFailed: "Couldn't prepare this photo. Adjust the crop and try again.",
        loadFailed: "Couldn't open this photo. Cancel and choose another image.",
        sourceLoadFailed: "Couldn't load your original photo. Try Edit again or choose another photo.",
        help: "Drag to position your face · Pinch to zoom",
        imageAlt: "Photo being cropped",
        stale: "Your photo changed elsewhere. Reload your profile before submitting again.",
        likePreview: "Like",
        recrop: "Recrop",
        roundTitle: "Your round photo",
        roundHelp: "We’ve centred it for you. Adjust if needed.",
        legacy: "This older photo only contains the saved portrait. Choose a new photo to recover the areas already cropped out.",
        pending: "Editing the photo awaiting review",
      },
      onb: {
        stepOf: (n, total) => `Step ${n} of ${total}`,
        namePrompt: "What should we call you?",
        nameHelp: "The one people see tonight.",
        photoPrompt: "Help people recognize you",
        photoHelp: "Choose a photo that clearly shows your face.",
        genderPrompt: "You are…",
        interestPrompt: "Who do you want to see tonight?",
        interestHelp: "Pick one or more options.",
        bioPrompt: "A few words about you",
        bioHelp: "Optional: a passion, what makes you laugh, or what brings you here tonight.",
        previewKicker: "Your profile for tonight",
        changePhoto: "Change photo",
        continue: "Continue",
        skip: "Later",
        reassure: "No one knows who you like, unless it’s mutual.",
        resumeNote: "We kept what you'd started.",
      },
    },
    genders: { woman: "Woman", man: "Man", nonbinary: "Non-binary" },
    room: {
      enterKicker: "Welcome to the night",
      enterLiveTag: "Happening now",
      enterReassure:
        "No one knows who you like, unless it’s mutual.",
      errorTitle: "The network is a bit busy",
      loadError: "The network is busy tonight. This page keeps trying on its own.",
      retry: "Try again",
      notFoundTitle: "This link doesn’t match any bar",
      venueNotFound: "Scan the QR posted in the bar to join the night.",
      closedTitle: "No night is open right now",
      closedBody:
        "Come back and scan the bar’s QR during an Amourette night.",
      removedTitle: "You can no longer join this night",
      removedBody: "If you have any questions, speak to the bar staff.",
      pausedTitle: "The night is paused",
      pausedBody:
        "Access is paused for now. This page will update if the night resumes.",
      cancelledTitle: "The night is cancelled",
      cancelledBody:
        "You no longer appear in the bar for this Amourette night.",
      endedTitle: "The night has ended",
      endedBody: "Tonight’s likes and messages are gone. Your profile stays saved for next time.",
      backHome: "Back to home",
      preLaunch: {
          title: "Starting soon.",
        body: "You’re in. Once it opens, you’ll see who’s taking part and you can send likes.",
        deadline: (time) => `Starting by ${time} at the latest`,
        earlier: "We open earlier as soon as enough people are here.",
        count: (count) => `${count} ${count === 1 ? "person" : "people"} waiting`,
      },
      justArrived: "Just arrived",
      newArrivalCue: "Someone just arrived ↓",
      profileActions: "More actions",
      roomActions: "Night options",
      editProfile: "Edit my profile",
      firstTimeHintTitle: "Someone caught your eye?",
      firstTimeHintBody:
        "Tap the heart to send a like. If it’s mutual, a conversation opens. Otherwise, no one knows.",
      firstTimeHintDismiss: "Got it",
      instagramTitle: "Follow @amouretteapp on Instagram",
      instagramBody: "We announce upcoming dates there.",
      roomCount: (count) =>
        count === 1
          ? "person in the bar right now (that’s you)"
          : "people in the bar right now, counting you",
      liveStatus: (count) => `${count} here now`,
      nightEnd: (time) => `until ${time}`,
      nightEndMidnight: "until midnight",
      matchesCount: (count) => `${count} ${count === 1 ? "match" : "matches"}`,
      empty: {
        aloneTitle: "It’s quiet for now.",
        aloneBody:
          "No one else is taking part at this bar right now.",
        emptiedTitle: "It’s quieter now.",
        emptiedBody:
          "For now, no one else is taking part tonight.",
        liveTitle: "No one to show right now.",
        liveBody:
          "More people may arrive as the night goes on.",
        kicker: "Meanwhile",
        feedDrained: "No one else to show right now.",
      },
      bio: {
        emptyTitle: "A few words to break the ice",
        emptyBody:
          "A passion or a story can help start a conversation.",
        emptyBadge: "Optional",
        fullTitle: "Want to add a detail?",
        fullBody: "Edit your bio to share a little more about yourself.",
      },
      like: "Like",
      liked: "Like",
      removeLike: (name) => `Unlike ${name}`,
      likeRefreshNotice: "The page has been refreshed. Check it before trying again.",
      likeRefreshFailed: "We couldn’t refresh the page right now. Try again in a moment.",
      likeError: "Your like couldn’t be sent. Try again.",
      unlikeError: "Your like couldn’t be removed. Try again.",
      leave: "Leave",
      leaveError: "Couldn’t leave. Try again.",
      leaveConfirmTitle: "Leave?",
      leaveConfirmBody:
        "You’ll no longer appear in the bar, and messaging will be paused.",
      leavePreserved:
        "Your conversations are kept until the night ends. Likes that aren’t mutual are cleared.",
      leaveStay: "Stay",
      leaveVenue: (venue) => `Leave ${venue}`,
      leaving: "Leaving…",
      giveFeedback: "Give feedback",
      feedbackBeforeLeaving: "Give feedback before leaving",
      feedbackTitle: "How was tonight?",
      feedbackPrompt: "Tell us what worked or what we could improve.",
      feedbackPlaceholder: "Your feedback",
      feedbackSubmit: "Send feedback",
      feedbackSending: "Sending…",
      feedbackThanks: "Thanks for helping us improve Amourette.",
      feedbackError: "Couldn’t send feedback. Try again.",
      feedbackPresenceError: "We couldn’t confirm that you’re still here. Refresh the page and try again.",
      feedbackInvalid: "Write up to 500 characters before sending.",
      feedbackAlreadySent: "You’ve already shared feedback for this night.",
      feedbackDone: "Continue",
      goInvisible: "Hide my profile",
      invisibleTitle: "Your profile is hidden",
      invisibleBody:
        "You no longer appear in the bar, and you can’t see other profiles. You’re still here, and your conversations stay open. Likes that weren’t mutual have been cleared.",
      becomeVisible: "Make my profile visible",
      visibilityError: "Couldn’t change your profile’s visibility. Try again.",
      matchKicker: "Conversation open",
      matchTitle: "The feeling’s mutual.",
      matchBody:
        "Write a word here first. If they reply, you can decide when to meet in the bar.",
      matchDismiss: "Back to tonight",
      leftTitle: "Back at the bar?",
      leftBody:
        "Join again to reappear in the bar. Your conversations can resume once you’re both back here before the night ends.",
      departedTitle: "You’ve left",
      departedBody:
        "You no longer appear in the bar, and messaging is paused. Your conversations are kept until the night ends; likes that weren’t mutual have been cleared.",
      rejoin: "Join tonight",
      rejoinVenue: (venue) => `Join ${venue} tonight`,
      chat: "Open",
      openChat: "Write a message",
      activeMatches: "Conversations",
      conversationHint: "Your conversations appear here as soon as it’s mutual.",
      openConversation: (name) => `Open conversation with ${name}`,
      block: "Block",
      blockTitle: (name) => `Block ${name}?`,
      blockBody:
        "You won’t see each other on Amourette anymore, and your conversations will be closed. This person won’t be told.",
      blockReasonOptional: "Add a reason (optional)",
      blockReason: "Reason for blocking",
      blockSubmit: "Block this person",
      blockError: "Couldn’t block this person. Try again.",
      report: "Report",
      reportTitle: (name) => `Report ${name}`,
      reportReason: "Reason for reporting",
      reportNote: "Add details (optional)",
      noteTooLong: "Notes must contain at most 500 characters.",
      reportNoteRequired: "Explain what happened (required)",
      reportNoteRequiredError: "For “Other”, explain what happened.",
      reportSubmit: "Send report",
      reportCancel: "Cancel",
      reportClose: "Close",
      reportSuccess: "Your report has been sent.",
      reportError: "Couldn’t send your report. Try again.",
      reportEligibilityError: "You can only report someone who joined the same night as you.",
      reportBlockPrompt: "Do you also want to block this person?",
      reportAlready: "Already reported. The Amourette founders have it.",
      reportSending: "Sending…",
      blockAlsoReport: "Also report this to the Amourette founders",
      reportSomeone: "Report someone from tonight",
      reportSomeoneTitle: "Report someone",
      reportSomeoneBody: "People you’ve seen tonight, even after a block, a departure or a hidden profile. Only the Amourette founders see your report.",
      reportSomeoneEmpty: "No one to show yet. If someone bothers you, tell an Amourette founder or the bar staff right away.",
      reportSomeoneChoose: (name) => `Report ${name}`,
      reportReasons: {
        harassment: "Harassment",
        fake_profile: "Fake profile",
        underage: "Underage person",
        unsafe_behavior: "Unsafe behavior",
        other: "Other",
      },
    },
    chat: {
      loading: "Opening the conversation…",
      unavailable: "Couldn’t open this conversation.",
      loadFailed: "Couldn’t load this conversation right now. Your unsent messages are kept.",
      retry: "Try again",
      backToRoom: "Back to tonight",
      expiresTonight: "Open for tonight.",
      empty: "A quick message here before going to talk?",
      typing: (name) => `${name} is typing…`,
      send: "Send",
      sendError: "Couldn't send your message. Try again.",
      deliverySending: "Sending…",
      pendingLimit: "Wait for the network to come back and resend your pending messages before continuing.",
      messageInvalid: "Use 1 to 2000 characters for your message.",
      deliveryFailed: "Not sent",
      deliveryRetry: "Try again",
      deliveryRetrying: "Trying again…",
      deliveryRecovered: "Message recovered and sent.",
      scrollToLatest: "Go to the latest message",
      newMessages: (count) =>
        count === 1 ? "1 new message" : `${count} new messages`,
      closed: "This conversation is no longer available.",
      presence: "Here now",
      departed: "Has left",
      messagingPaused:
        "Messaging is paused. The conversation resumes once you’re both back here before the night ends.",
      openerTitle: "The feeling’s mutual.",
      openerNote: "This conversation stays open until the night ends.",
      openerNoteUntil: (time) => `This conversation stays open until ${time}.`,
      openerNoteMidnight: "This conversation stays open until midnight.",
      suggestions: ["Enjoying the night so far?","Let me know when you feel like it?","Shall we try saying hi in person?"],
      viewProfile: (name) => `View ${name}'s profile`,
      closeProfile: "Close profile",
      backToConversation: "Back to the conversation",
    },
    session: {
      reconnectingTitle: "Reconnecting…",
      reconnectingBody: "The network dropped. Your profile and your conversations are kept. Amourette reconnects on its own once the network is back.",
      endedTitle: "Your session has ended",
      endedBody: "Amourette can no longer find your profile on this phone and cannot recover it. If you booked, your reservation and its QR code stay valid.",
      startAgain: "Create a new profile",
      crashTitle: "This page got stuck",
      crashBody: "Reload the page to pick up where you left off.",
      reload: "Reload the page",
    },
  },
  fr: {
    landing: {
      welcome: "Dans la salle",
      tagline: "Scanne. Craque. Commence ta soirée.",
      settingUp: "On ouvre la salle…",
      sessionError: "Impossible de charger Amourette. Rien n’a été perdu.",
      retry: "Réessayer",
      welcomeBack: "Content de te revoir",
      newVisitorLead: "Scanne le QR à l'entrée du bar pour rejoindre la soirée.",
      returningLead: "Scanne le QR du bar pour rejoindre la soirée.",
      yourProfile: "Ton profil",
      editProfile: "Modifier mon profil",
      waitlistHelp: "Laisse ton email pour connaître les prochaines soirées. Tu peux te désinscrire à tout moment.",
      waitlistInvalid: "Entre une adresse email valide.",
      waitlistError: "Impossible d’enregistrer ton email. Réessaie dans un instant.",
      instagram: "Suis-nous sur Instagram",
    },
    profile: {
      title: "Ton profil, ton énergie",
      subtitle: "Un vrai prénom, une photo claire, et l'énergie que tu amènes.",
      editTitle: "Modifier mon profil",
      editSubtitle: "Une nouvelle photo, quelques mots en plus\u00a0?",
      saveChanges: "Enregistrer les modifications",
      back: "Retour",
      youSection: "Toi",
      discardTitle: "Abandonner les modifications\u00a0?",
      discardBody: "Tes modifications ne seront pas enregistrées.",
      discardConfirm: "Abandonner les modifications",
      discardKeep: "Continuer à modifier",
      tonightAt: (venue) => `Ce soir à ${venue}`,
      ageTitle: "Confirme ton âge",
      ageSubtitle: "Amourette est réservé aux personnes de 18 ans et plus.",
      trustPills: [
        "Coups de cœur discrets",
        "Mutuel seulement",
        "Tu gardes le contrôle",
      ],
      addPhoto: "Ajouter une photo",
      firstName: "Prénom",
      bioOptional: "Bio (facultative)",
      iAm: "Je suis",
      iWantToMeet: "J’aimerais rencontrer",
      adultConfirm: "J’ai 18 ans ou plus.",
      save: "Rejoindre la soirée",
      saving: "Enregistrement…",
      sessionError: "Impossible de démarrer ta session. Actualise la page pour réessayer.",
      loadFailed: "La connexion a échoué au chargement de ton profil. Rien n’a été perdu.",
      retry: "Réessayer",
      needFirstName: "Entre ton prénom.",
      firstNameTooLong: "Ton prénom peut contenir jusqu’à 30 caractères.",
      bioTooLong: "Ta bio peut contenir jusqu’à 300 caractères.",
      bioCounter: (count) => `${count} / 300 caractères`,
      bioRemove: (count) => `Retire ${count} caractère${count === 1 ? "" : "s"} pour enregistrer ta bio.`,
      bioInvalid: "Ta bio contient du texte invalide ou trop de données brutes. Modifie-la.",
      needPhoto: "Ajoute une photo de profil.",
      needGender: "Choisis ton genre.",
      needInterest: "Choisis qui tu veux rencontrer.",
      needAdult: "Confirme que tu as 18 ans ou plus.",
      photoInvalidType: "Choisis une photo au format JPG, PNG, WebP, HEIC ou HEIF.",
      photoTooLarge: "Choisis une photo de 20 Mio maximum.",
      photoTooManyPixels: "Cette photo est trop grande pour être envoyée. Choisis-en une autre.",
      photoHeicUnsupported: "Nous ne pouvons pas encore préserver le format ou les couleurs de cette photo HEIC. Choisis une autre photo.",
      photoHeicTooLarge: "Cette photo est trop volumineuse pour être préparée en pleine qualité. Choisis une autre photo.",
      photoPrepareFailed: "Impossible de préparer cette photo. Réessaie ou choisis une autre photo.",
      photoBusy: "Beaucoup de monde arrive en même temps. Réessaie.",
      photoBusyRetrying: "Beaucoup de monde arrive en même temps. Nouvel essai…",
      photoRestoring: "On récupère ta photo…",
      photoRejected:
        "Utilise une vraie photo claire de ton visage. Pas d'image vide, meme, capture d'écran, photo de groupe ou visage caché.",
      photoReviewFailed: "Impossible de vérifier ta photo. Réessaie.",
      photoUploadFailed: "Impossible d’envoyer ta photo. Réessaie.",
      photoSaveNetwork: "Réseau trop faible. Ta photo et ton cadrage sont gardés, réessaie.",
      photoSaveRetrying: "Connexion lente. Nouvel essai…",
      photoCropTooLarge: "Ce recadrage est trop volumineux pour être enregistré en pleine qualité. Choisis un cadrage plus serré.",
      genericError: "Un souci est survenu. Réessaie.",
      crop: {
        context: "C’est ainsi qu’on te verra dans tes conversations",
        edit: "Modifier",
        back: "Retour",
        next: "Suivant",
        roundKicker: "2 sur 2",
        kicker: "1 sur 2",
        title: "Ta photo pour ce soir",
        cancel: "Annuler",
        chooseAnother: "Choisir une autre photo",
        usePhoto: "Valider",
        processing: "Traitement…",
        exportFailed: "Impossible de préparer cette photo. Ajuste le cadrage et réessaie.",
        loadFailed: "Impossible d’ouvrir cette photo. Annule et choisis une autre image.",
        sourceLoadFailed: "Impossible de charger ta photo originale. Réessaie de la recadrer ou choisis une autre photo.",
        help: "Glisse pour placer ton visage · Pince pour zoomer",
        imageAlt: "Photo en cours de recadrage",
        stale: "Ta photo a changé ailleurs. Recharge ton profil avant de renvoyer la photo.",
        likePreview: "Like",
        recrop: "Recadrer",
        roundTitle: "Ta photo ronde",
        roundHelp: "On l’a centrée pour toi. Ajuste si besoin.",
        legacy: "Cette ancienne photo contient seulement le portrait enregistré. Choisis une nouvelle photo pour retrouver les parties déjà coupées.",
        pending: "Cadrage de la photo en attente de validation",
      },
      onb: {
        stepOf: (n, total) => `Étape ${n} sur ${total}`,
        namePrompt: "On t’appelle comment\u00a0?",
        nameHelp: "Celui qui apparaît ce soir.",
        photoPrompt: "Une photo pour te reconnaître",
        photoHelp: "Choisis une photo où l’on voit clairement ton visage.",
        genderPrompt: "Tu es…",
        interestPrompt: "Qui veux-tu voir ce soir\u00a0?",
        interestHelp: "Choisis une ou plusieurs options.",
        bioPrompt: "Deux mots sur toi",
        bioHelp: "Facultatif\u00a0: une passion, ce qui te fait rire, ou ce qui t’amène ce soir.",
        previewKicker: "Ton profil pour la soirée",
        changePhoto: "Changer de photo",
        continue: "Continuer",
        skip: "Plus tard",
        reassure: "Personne ne sait qui tu likes, sauf si c’est réciproque.",
        resumeNote: "On a gardé ce que tu avais commencé.",
      },
    },
    genders: { woman: "Femme", man: "Homme", nonbinary: "Non-binaire" },
    room: {
      enterKicker: "Bienvenue à la soirée",
      enterLiveTag: "Soirée en cours",
      enterReassure:
        "Personne ne sait qui tu likes, sauf si c’est réciproque.",
      errorTitle: "Un peu de monde sur le réseau",
      loadError: "Le réseau est chargé ce soir. La page continue d’essayer toute seule.",
      retry: "Réessayer",
      notFoundTitle: "Ce lien ne mène à aucun bar",
      venueNotFound:
        "Scanne le QR affiché dans le bar pour entrer dans la soirée.",
      closedTitle: "Pas de soirée ouverte en ce moment",
      closedBody:
        "Reviens scanner le QR du bar pendant une soirée Amourette.",
      removedTitle: "Tu ne peux plus rejoindre cette soirée",
      removedBody: "Si tu as une question, parle à l’équipe du bar.",
      pausedTitle: "La soirée est en pause",
      pausedBody:
        "L’accès est en pause pour l’instant. Cette page se mettra à jour si la soirée reprend.",
      cancelledTitle: "La soirée est annulée",
      cancelledBody:
        "Tu n’apparais plus dans le bar pour cette soirée Amourette.",
      endedTitle: "La soirée est terminée",
      endedBody: "Les likes et les messages de ce soir ont disparu. Ton profil reste enregistré pour une prochaine fois.",
      backHome: "Retour à l’accueil",
      preLaunch: {
          title: "Ça commence bientôt.",
        body: "C’est bon, tu es là. Dès l’ouverture, tu verras qui participe et tu pourras envoyer des likes.",
        deadline: (time) => `Début au plus tard à ${time}`,
        earlier: "On ouvre plus tôt dès qu’il y a assez de monde sur place.",
        count: (count) => `${count} personne${count > 1 ? "s" : ""} en attente`,
      },
      justArrived: "Vient d’arriver",
      newArrivalCue: "Quelqu’un vient d’arriver ↓",
      profileActions: "Plus d'actions",
      roomActions: "Options de la soirée",
      editProfile: "Modifier mon profil",
      firstTimeHintTitle: "Quelqu’un te plaît\u00a0?",
      firstTimeHintBody:
        "Appuie sur le cœur pour envoyer un like. Si c’est réciproque, une conversation s’ouvre. Sinon, personne ne le sait.",
      firstTimeHintDismiss: "Compris",
      instagramTitle: "Suis @amouretteapp sur Instagram",
      instagramBody: "On y annonce les prochaines dates.",
      roomCount: (count) =>
        count > 1
          ? "personnes dans le bar en ce moment, en te comptant"
          : "personne dans le bar en ce moment (c’est toi)",
      liveStatus: (count) => `${count} sur place`,
      nightEnd: (time) => `jusqu’à ${time}`,
      nightEndMidnight: "jusqu’à minuit",
      matchesCount: (count) => `${count} match${count === 1 ? "" : "s"}`,
      empty: {
        aloneTitle: "C’est calme pour l’instant.",
        aloneBody:
          "Personne d’autre ne participe dans ce bar pour le moment.",
        emptiedTitle: "C’est plus calme maintenant.",
        emptiedBody:
          "Il n’y a plus personne d’autre dans la soirée pour le moment.",
        liveTitle: "Personne à afficher pour l’instant.",
        liveBody:
          "D’autres personnes peuvent arriver au fil de la soirée.",
        kicker: "En attendant",
        feedDrained: "Plus personne à afficher pour le moment.",
      },
      bio: {
        emptyTitle: "Deux mots pour faire connaissance",
        emptyBody:
          "Une passion ou une anecdote peut aider à lancer la conversation.",
        emptyBadge: "Facultatif",
        fullTitle: "Envie d’ajouter un détail\u00a0?",
        fullBody: "Modifie ta bio pour en dire un peu plus sur toi.",
      },
      like: "Like",
      liked: "Like",
      removeLike: (name) => `Retirer mon like pour ${name}`,
      likeRefreshNotice: "La page a été actualisée. Vérifie avant de réessayer.",
      likeRefreshFailed: "Impossible d’actualiser la page pour le moment. Réessaie dans un instant.",
      likeError: "Ton like n’a pas pu être envoyé. Réessaie.",
      unlikeError: "Ton like n’a pas pu être retiré. Réessaie.",
      leave: "Quitter la soirée",
      leaveError: "Impossible de quitter la soirée. Réessaie.",
      leaveConfirmTitle: "Quitter la soirée\u00a0?",
      leaveConfirmBody:
        "Tu n’apparaîtras plus dans le bar et les messages seront mis en pause.",
      leavePreserved:
        "Tes conversations sont gardées jusqu’à la fin de la soirée. Les likes non réciproques sont effacés.",
      leaveStay: "Rester",
      leaveVenue: (venue) => `Quitter ${venue}`,
      leaving: "Départ…",
      giveFeedback: "Donner mon avis",
      feedbackBeforeLeaving: "Donner mon avis avant de partir",
      feedbackTitle: "Comment s’est passée ta soirée\u00a0?",
      feedbackPrompt: "Dis-nous ce qui a fonctionné ou ce qu’on pourrait améliorer.",
      feedbackPlaceholder: "Ton avis",
      feedbackSubmit: "Envoyer mon avis",
      feedbackSending: "Envoi…",
      feedbackThanks: "Merci de nous aider à améliorer Amourette.",
      feedbackError: "Impossible d’envoyer ton avis. Réessaie.",
      feedbackPresenceError: "On n’a pas pu vérifier ta présence sur place. Actualise la page et réessaie.",
      feedbackInvalid: "Écris un message de 500 caractères maximum.",
      feedbackAlreadySent: "Tu as déjà donné ton avis pour cette soirée.",
      feedbackDone: "Continuer",
      goInvisible: "Masquer mon profil",
      invisibleTitle: "Ton profil est masqué",
      invisibleBody:
        "Tu n’apparais plus dans le bar et tu ne vois plus les autres profils. Tu restes sur place et tes conversations restent ouvertes. Les likes non réciproques ont été effacés.",
      becomeVisible: "Rendre mon profil visible",
      visibilityError: "Impossible de modifier la visibilité de ton profil. Réessaie.",
      matchKicker: "Conversation ouverte",
      matchTitle: "C’est réciproque.",
      matchBody:
        "Écris un mot ici d’abord. Si l’autre répond, vous voyez quand vous retrouver dans le bar.",
      matchDismiss: "Retour à la soirée",
      leftTitle: "De retour au bar\u00a0?",
      leftBody:
        "Rejoins la soirée pour réapparaître dans le bar. Tes conversations pourront reprendre dès que vous êtes de nouveau sur place avant la fin.",
      departedTitle: "Tu as quitté la soirée",
      departedBody:
        "Tu n’apparais plus dans le bar et les messages sont en pause. Tes conversations sont gardées jusqu’à la fin de la soirée\u00a0; les likes non réciproques ont été effacés.",
      rejoin: "Rejoindre la soirée",
      rejoinVenue: (venue) => `Rejoindre ${venue} ce soir`,
      chat: "Ouvrir",
      openChat: "Écrire un message",
      activeMatches: "Conversations",
      conversationHint:
        "Tes conversations apparaissent ici dès que c’est réciproque.",
      openConversation: (name) => `Ouvrir la conversation avec ${name}`,
      block: "Bloquer",
      blockTitle: (name) => `Bloquer ${name}\u00a0?`,
      blockBody:
        "Vous ne vous verrez plus sur Amourette et vos conversations seront fermées. Cette personne ne sera pas prévenue.",
      blockReasonOptional: "Ajouter un motif (facultatif)",
      blockReason: "Motif du blocage",
      blockSubmit: "Bloquer cette personne",
      blockError: "Impossible de bloquer cette personne. Réessaie.",
      report: "Signaler",
      reportTitle: (name) => `Signaler ${name}`,
      reportReason: "Motif du signalement",
      reportNote: "Ajouter des précisions (facultatif)",
      reportNoteRequired: "Explique ce qui s’est passé (obligatoire)",
      reportNoteRequiredError: "Pour le motif « Autre », explique ce qui s’est passé.",
      noteTooLong: "500 caractères maximum pour une note.",
      reportSubmit: "Envoyer le signalement",
      reportCancel: "Annuler",
      reportClose: "Fermer",
      reportSuccess: "Ton signalement a été envoyé.",
      reportError: "Impossible d’envoyer ton signalement. Réessaie.",
      reportEligibilityError: "Tu peux uniquement signaler une personne qui a rejoint la même soirée que toi.",
      reportBlockPrompt: "Tu veux aussi bloquer cette personne\u00a0?",
      reportAlready: "Déjà signalé. Les fondateurs d’Amourette sont prévenus.",
      reportSending: "Envoi…",
      blockAlsoReport: "Signaler aussi aux fondateurs d’Amourette",
      reportSomeone: "Signaler quelqu’un de ce soir",
      reportSomeoneTitle: "Signaler quelqu’un",
      reportSomeoneBody: "Les personnes vues ce soir, même après un blocage, un départ ou un profil masqué. Seuls les fondateurs d’Amourette voient ton signalement.",
      reportSomeoneEmpty: "Personne à afficher pour l’instant. Si quelqu’un te dérange, préviens tout de suite un fondateur d’Amourette ou l’équipe du bar.",
      reportSomeoneChoose: (name) => `Signaler ${name}`,
      reportReasons: {
        harassment: "Harcèlement",
        fake_profile: "Faux profil",
        underage: "Personne mineure",
        unsafe_behavior: "Comportement dangereux",
        other: "Autre",
      },
    },
    chat: {
      loading: "Ouverture de la conversation…",
      unavailable: "Impossible d’ouvrir cette conversation.",
      loadFailed: "Impossible de charger cette conversation pour l’instant. Tes messages non envoyés sont gardés.",
      retry: "Réessayer",
      backToRoom: "Retour à la soirée",
      expiresTonight: "Ouverte pour ce soir.",
      empty: "Un message ici avant d’aller vous parler\u00a0?",
      typing: (name) => `${name} écrit…`,
      send: "Envoyer",
      sendError: "Impossible d'envoyer ton message. Réessaie.",
      deliverySending: "Envoi…",
      pendingLimit: "Attends le retour du réseau et renvoie tes messages en attente avant de continuer.",
      messageInvalid: "Ton message doit contenir entre 1 et 2000 caractères.",
      deliveryFailed: "Non envoyé",
      deliveryRetry: "Réessayer",
      deliveryRetrying: "Nouvel essai…",
      deliveryRecovered: "Message récupéré et envoyé.",
      scrollToLatest: "Aller au dernier message",
      newMessages: (count) =>
        count === 1 ? "1 nouveau message" : `${count} nouveaux messages`,
      closed: "Cette conversation n’est plus disponible.",
      presence: "Sur place",
      departed: "A quitté la soirée",
      messagingPaused:
        "Les messages sont en pause. La conversation reprend dès que vous êtes de nouveau sur place avant la fin.",
      openerTitle: "C’est réciproque.",
      openerNote: "Cette conversation reste ouverte jusqu’à la fin de la soirée.",
      openerNoteUntil: (time) => `Cette conversation reste ouverte jusqu’à ${time}.`,
      openerNoteMidnight: "Cette conversation reste ouverte jusqu’à minuit.",
      suggestions: ["La soirée te plaît jusqu’ici ?", "Tu me fais signe quand ça te dit ?", "On tente le bonjour en vrai ?"],
      viewProfile: (name) => `Voir le profil de ${name}`,
      closeProfile: "Fermer le profil",
      backToConversation: "Retour à la conversation",
    },
    session: {
      reconnectingTitle: "Reconnexion…",
      reconnectingBody: "Le réseau a coupé. Ton profil et tes conversations sont gardés. Amourette se reconnecte tout seul dès que le réseau revient.",
      endedTitle: "Ta session a pris fin",
      endedBody: "Amourette ne retrouve plus ton profil sur ce téléphone et ne peut pas le récupérer. Si tu as réservé, ta réservation et son QR restent valables.",
      startAgain: "Créer un nouveau profil",
      crashTitle: "La page s’est bloquée",
      crashBody: "Recharge la page pour reprendre où tu en étais.",
      reload: "Recharger la page",
    },
  },
  es: {
    landing: {
      welcome: "Dentro de la sala",
      tagline: "Escanea. Flecha. Empieza tu noche.",
      settingUp: "Abriendo la sala…",
      sessionError: "No se ha podido cargar Amourette. No se ha perdido nada.",
      retry: "Reintentar",
      welcomeBack: "Qué bueno verte de nuevo",
      newVisitorLead: "Escanea el QR en la entrada del bar para unirte a la noche.",
      returningLead: "Escanea el QR del bar para unirte a la noche.",
      yourProfile: "Tu perfil",
      editProfile: "Editar mi perfil",
      waitlistHelp: "Deja tu email para enterarte de las próximas noches. Puedes darte de baja cuando quieras.",
      waitlistInvalid: "Introduce una dirección de email válida.",
      waitlistError: "No hemos podido guardar tu email. Inténtalo de nuevo en un momento.",
      instagram: "Síguenos en Instagram",
    },
    profile: {
      title: "Tu perfil es tu vibra",
      subtitle: "Un nombre real, una foto clara y la energía que traes.",
      editTitle: "Editar mi perfil",
      editSubtitle: "¿Una foto nueva, unas palabras más?",
      saveChanges: "Guardar cambios",
      back: "Volver",
      youSection: "Tú",
      discardTitle: "¿Descartar los cambios?",
      discardBody: "Tus cambios no se guardarán.",
      discardConfirm: "Descartar los cambios",
      discardKeep: "Seguir editando",
      tonightAt: (venue) => `Esta noche en ${venue}`,
      ageTitle: "Confirma tu edad",
      ageSubtitle: "Amourette es para personas de 18 años o más.",
      trustPills: ["Flechazos discretos", "Solo mutuo", "Tú tienes el control"],
      addPhoto: "Añadir una foto",
      firstName: "Nombre",
      bioOptional: "Bio (opcional)",
      iAm: "Soy",
      iWantToMeet: "Me gustaría conocer",
      adultConfirm: "Tengo 18 años o más.",
      save: "Unirme a la noche",
      saving: "Guardando…",
      sessionError: "No se ha podido iniciar tu sesión. Actualiza la página para intentarlo de nuevo.",
      loadFailed: "La conexión ha fallado al cargar tu perfil. No se ha perdido nada.",
      retry: "Reintentar",
      needFirstName: "Introduce tu nombre.",
      firstNameTooLong: "Tu nombre puede tener hasta 30 caracteres.",
      bioTooLong: "Tu bio puede tener hasta 300 caracteres.",
      bioCounter: (count) => `${count} / 300 caracteres`,
      bioRemove: (count) => `Elimina ${count} ${count === 1 ? "carácter" : "caracteres"} para guardar tu bio.`,
      bioInvalid: "Tu bio contiene texto no válido o demasiados datos sin procesar. Edítala.",
      needPhoto: "Añade una foto de perfil.",
      needGender: "Elige tu género.",
      needInterest: "Elige a quién te gustaría conocer.",
      needAdult: "Confirma que tienes 18 años o más.",
      photoInvalidType: "Elige una foto en formato JPG, PNG, WebP, HEIC o HEIF.",
      photoTooLarge: "Elige una foto de 20 MiB como máximo.",
      photoTooManyPixels: "Esta foto es demasiado grande para enviarla. Elige otra.",
      photoHeicUnsupported: "Aún no podemos conservar el formato o los colores de esta foto HEIC. Elige otra foto.",
      photoHeicTooLarge: "Esta foto es demasiado grande para prepararla con la máxima calidad. Elige otra foto.",
      photoPrepareFailed: "No se pudo preparar esta foto. Inténtalo de nuevo o elige otra foto.",
      photoBusy: "Mucha gente está llegando a la vez. Inténtalo de nuevo.",
      photoBusyRetrying: "Mucha gente está llegando a la vez. Reintentando…",
      photoRestoring: "Recuperando tu foto…",
      photoRejected:
        "Usa una foto real y clara de tu cara. Sin imágenes vacías, memes, capturas, fotos de grupo ni caras ocultas.",
      photoReviewFailed: "No se pudo revisar tu foto. Inténtalo de nuevo.",
      photoUploadFailed: "No se ha podido subir tu foto. Inténtalo de nuevo.",
      photoSaveNetwork: "La red es demasiado débil. Conservamos tu foto y tu encuadre, inténtalo de nuevo.",
      photoSaveRetrying: "Conexión lenta. Reintentando…",
      photoCropTooLarge: "Este recorte es demasiado grande para guardarlo con la máxima calidad. Elige un encuadre más cerrado.",
      genericError: "Ha surgido un problema. Inténtalo de nuevo.",
      crop: {
        context: "Así te verán en tus conversaciones",
        edit: "Editar",
        back: "Atrás",
        next: "Siguiente",
        roundKicker: "2 de 2",
        kicker: "1 de 2",
        title: "Tu foto para esta noche",
        cancel: "Cancelar",
        chooseAnother: "Elegir otra foto",
        usePhoto: "Confirmar",
        processing: "Procesando…",
        exportFailed: "No se pudo preparar esta foto. Ajusta el recorte e inténtalo de nuevo.",
        loadFailed: "No se pudo abrir esta foto. Cancela y elige otra imagen.",
        sourceLoadFailed: "No se pudo cargar tu foto original. Intenta reencuadrarla de nuevo o elige otra foto.",
        help: "Arrastra para colocar tu cara · Pellizca para ampliar",
        imageAlt: "Foto que se está recortando",
        stale: "Tu foto cambió en otra sesión. Recarga tu perfil antes de volver a enviarla.",
        likePreview: "Me gusta",
        recrop: "Reencuadrar",
        roundTitle: "Tu foto redonda",
        roundHelp: "La hemos centrado por ti. Ajusta si lo necesitas.",
        legacy: "Esta foto antigua solo contiene el retrato guardado. Elige una foto nueva para recuperar las partes ya recortadas.",
        pending: "Editando la foto pendiente de revisión",
      },
      onb: {
        stepOf: (n, total) => `Paso ${n} de ${total}`,
        namePrompt: "¿Cómo te llamamos?",
        nameHelp: "El que se verá esta noche.",
        photoPrompt: "Una foto para reconocerte",
        photoHelp: "Elige una foto en la que se vea claramente tu cara.",
        genderPrompt: "Eres…",
        interestPrompt: "¿A quién quieres ver esta noche?",
        interestHelp: "Elige una o varias opciones.",
        bioPrompt: "Unas palabras sobre ti",
        bioHelp: "Opcional: algo que te apasiona, lo que te hace reír o lo que te trae aquí esta noche.",
        previewKicker: "Tu perfil para esta noche",
        changePhoto: "Cambiar foto",
        continue: "Continuar",
        skip: "Más tarde",
        reassure: "Nadie sabe a quién le das like, salvo si es mutuo.",
        resumeNote: "Guardamos lo que habías empezado.",
      },
    },
    genders: { woman: "Mujer", man: "Hombre", nonbinary: "No binario" },
    room: {
      enterKicker: "Bienvenida a la noche",
      enterLiveTag: "En curso",
      enterReassure:
        "Nadie sabe a quién le das like, salvo si es mutuo.",
      errorTitle: "La red va un poco cargada",
      loadError: "La red está saturada esta noche. La página sigue intentándolo sola.",
      retry: "Reintentar",
      notFoundTitle: "Este enlace no corresponde a ningún bar",
      venueNotFound:
        "Escanea el QR del bar para entrar en la noche.",
      closedTitle: "No hay ninguna noche abierta ahora",
      closedBody:
        "Vuelve a escanear el QR del bar durante una noche de Amourette.",
      removedTitle: "Ya no puedes unirte a esta noche",
      removedBody: "Si tienes alguna pregunta, habla con el personal del bar.",
      pausedTitle: "La noche está en pausa",
      pausedBody:
        "El acceso está en pausa por ahora. Esta página se actualizará si la noche se reanuda.",
      cancelledTitle: "La noche se ha cancelado",
      cancelledBody:
        "Ya no apareces en el bar en esta noche de Amourette.",
      endedTitle: "La noche ha terminado",
      endedBody: "Los «Me gusta» y los mensajes de esta noche han desaparecido. Tu perfil queda guardado para la próxima vez.",
      backHome: "Volver al inicio",
      preLaunch: {
          title: "Empieza pronto.",
        body: "Listo, ya estás aquí. En cuanto abra, verás quién participa y podrás dar «Me gusta».",
        deadline: (time) => `Empezamos como muy tarde a las ${time}`,
        earlier: "Abrimos antes en cuanto haya suficiente gente aquí.",
        count: (count) => `${count} ${count === 1 ? "persona esperando" : "personas esperando"}`,
      },
      justArrived: "Acaba de llegar",
      newArrivalCue: "Alguien acaba de llegar ↓",
      profileActions: "Más acciones",
      roomActions: "Opciones de la noche",
      editProfile: "Editar mi perfil",
      firstTimeHintTitle: "¿Te gusta alguien?",
      firstTimeHintBody:
        "Pulsa el corazón para dar «Me gusta». Si es mutuo, se abre una conversación. Si no, nadie lo sabe.",
      firstTimeHintDismiss: "Entendido",
      instagramTitle: "Sigue a @amouretteapp en Instagram",
      instagramBody: "Allí anunciamos las próximas fechas.",
      roomCount: (count) =>
        count === 1
          ? "persona en el bar ahora mismo (eres tú)"
          : "personas en el bar ahora mismo, contándote a ti",
      liveStatus: (count) => `${count} aquí ahora`,
      nightEnd: (time) => `hasta las ${time}`,
      nightEndMidnight: "hasta medianoche",
      matchesCount: (count) => `${count} match${count === 1 ? "" : "es"}`,
      empty: {
        aloneTitle: "Todo está tranquilo por ahora.",
        aloneBody:
          "De momento, nadie más participa en este bar.",
        emptiedTitle: "Ahora hay más calma.",
        emptiedBody:
          "De momento, ya no hay nadie más en la noche.",
        liveTitle: "Nadie que mostrar por ahora.",
        liveBody:
          "Pueden llegar más personas a lo largo de la noche.",
        kicker: "Mientras tanto",
        feedDrained: "Por ahora, no queda nadie más que mostrar.",
      },
      bio: {
        emptyTitle: "Unas palabras para conocerte",
        emptyBody:
          "Una pasión o una anécdota puede ayudar a iniciar la conversación.",
        emptyBadge: "Opcional",
        fullTitle: "¿Quieres añadir un detalle?",
        fullBody: "Edita tu bio para contar un poco más de ti.",
      },
      like: "Me gusta",
      liked: "Me gusta",
      removeLike: (name) => `Quitar mi «Me gusta» del perfil de ${name}`,
      likeRefreshNotice: "La página se ha actualizado. Revísala antes de intentarlo de nuevo.",
      likeRefreshFailed: "No hemos podido actualizar la página por ahora. Inténtalo de nuevo en un momento.",
      likeError: "No se ha podido enviar tu «Me gusta». Inténtalo de nuevo.",
      unlikeError: "No se ha podido quitar tu «Me gusta». Inténtalo de nuevo.",
      leave: "Salir",
      leaveError: "No se ha podido salir. Inténtalo de nuevo.",
      leaveConfirmTitle: "¿Salir?",
      leaveConfirmBody:
        "Dejarás de aparecer en el bar y los mensajes quedarán en pausa.",
      leavePreserved:
        "Tus conversaciones se conservan hasta el final de la noche. Los «Me gusta» no correspondidos se borran.",
      leaveStay: "Quedarme",
      leaveVenue: (venue) => `Salir de ${venue}`,
      leaving: "Saliendo…",
      giveFeedback: "Dar mi opinión",
      feedbackBeforeLeaving: "Dar mi opinión antes de salir",
      feedbackTitle: "¿Qué tal fue esta noche?",
      feedbackPrompt: "Cuéntanos qué funcionó y qué podríamos mejorar.",
      feedbackPlaceholder: "Tu opinión",
      feedbackSubmit: "Enviar opinión",
      feedbackSending: "Enviando…",
      feedbackThanks: "Gracias por ayudarnos a mejorar Amourette.",
      feedbackError: "No se ha podido enviar tu opinión. Inténtalo de nuevo.",
      feedbackPresenceError: "No hemos podido confirmar que sigues aquí. Actualiza la página e inténtalo de nuevo.",
      feedbackInvalid: "Escribe un mensaje de hasta 500 caracteres.",
      feedbackAlreadySent: "Ya has compartido tu opinión sobre esta noche.",
      feedbackDone: "Continuar",
      goInvisible: "Ocultar mi perfil",
      invisibleTitle: "Tu perfil está oculto",
      invisibleBody:
        "Ya no apareces en el bar y no ves los demás perfiles. Sigues aquí y tus conversaciones siguen abiertas. Los «Me gusta» no correspondidos se han borrado.",
      becomeVisible: "Hacer visible mi perfil",
      visibilityError: "No se ha podido cambiar la visibilidad de tu perfil. Inténtalo de nuevo.",
      matchKicker: "Conversación abierta",
      matchTitle: "Es mutuo.",
      matchBody:
        "Escribe unas palabras aquí primero. Si responde, ya veis cuándo encontraros en el bar.",
      matchDismiss: "Volver a la noche",
      leftTitle: "¿De vuelta en el bar?",
      leftBody:
        "Vuelve a unirte para aparecer de nuevo en el bar. Tus conversaciones podrán continuar en cuanto volváis a estar aquí antes del final.",
      departedTitle: "Has salido",
      departedBody:
        "Ya no apareces en el bar y los mensajes están en pausa. Tus conversaciones se conservan hasta el final de la noche; los «Me gusta» no correspondidos se han borrado.",
      rejoin: "Unirme a la noche",
      rejoinVenue: (venue) => `Unirme a ${venue} esta noche`,
      chat: "Abrir",
      openChat: "Escribir un mensaje",
      activeMatches: "Conversaciones",
      conversationHint:
        "Tus conversaciones aparecen aquí en cuanto es mutuo.",
      openConversation: (name) => `Abrir conversación con ${name}`,
      block: "Bloquear",
      blockTitle: (name) => `¿Bloquear a ${name}?`,
      blockBody:
        "Dejaréis de veros en Amourette y vuestras conversaciones se cerrarán. Esta persona no recibirá ningún aviso.",
      blockReasonOptional: "Añadir un motivo (opcional)",
      blockReason: "Motivo del bloqueo",
      blockSubmit: "Bloquear a esta persona",
      blockError: "No se ha podido bloquear a esta persona. Inténtalo de nuevo.",
      report: "Reportar",
      reportTitle: (name) => `Reportar a ${name}`,
      reportReason: "Motivo del reporte",
      reportNote: "Añadir detalles (opcional)",
      reportNoteRequired: "Explica qué ha pasado (obligatorio)",
      reportNoteRequiredError: "Si eliges «Otro», explica qué ha pasado.",
      noteTooLong: "Las notas deben tener 500 caracteres como máximo.",
      reportSubmit: "Enviar reporte",
      reportCancel: "Cancelar",
      reportClose: "Cerrar",
      reportSuccess: "Tu reporte se ha enviado.",
      reportError: "No se ha podido enviar tu reporte. Inténtalo de nuevo.",
      reportEligibilityError: "Solo puedes reportar a alguien que se haya unido a la misma noche que tú.",
      reportBlockPrompt: "¿Quieres bloquear también a esta persona?",
      reportAlready: "Ya lo has reportado. Los fundadores de Amourette están al tanto.",
      reportSending: "Enviando…",
      blockAlsoReport: "Reportar también a los fundadores de Amourette",
      reportSomeone: "Reportar a alguien de esta noche",
      reportSomeoneTitle: "Reportar a alguien",
      reportSomeoneBody: "Las personas que has visto esta noche, incluso tras un bloqueo, una salida o un perfil oculto. Solo los fundadores de Amourette ven tu reporte.",
      reportSomeoneEmpty: "Todavía no hay nadie que mostrar. Si alguien te molesta, avisa enseguida a un fundador de Amourette o al personal del bar.",
      reportSomeoneChoose: (name) => `Reportar a ${name}`,
      reportReasons: {
        harassment: "Acoso",
        fake_profile: "Perfil falso",
        underage: "Persona menor de edad",
        unsafe_behavior: "Comportamiento peligroso",
        other: "Otro",
      },
    },
    chat: {
      loading: "Abriendo la conversación…",
      unavailable: "No se ha podido abrir esta conversación.",
      loadFailed: "No se ha podido cargar esta conversación por ahora. Tus mensajes no enviados se conservan.",
      retry: "Reintentar",
      backToRoom: "Volver a la noche",
      expiresTonight: "Abierta por esta noche.",
      empty: "¿Un mensaje aquí antes de ir a hablar?",
      typing: (name) => `${name} está escribiendo…`,
      send: "Enviar",
      sendError: "No se pudo enviar tu mensaje. Inténtalo de nuevo.",
      deliverySending: "Enviando…",
      pendingLimit: "Espera a que vuelva la red y reenvía tus mensajes pendientes antes de continuar.",
      messageInvalid: "Tu mensaje debe tener entre 1 y 2000 caracteres.",
      deliveryFailed: "No enviado",
      deliveryRetry: "Reintentar",
      deliveryRetrying: "Reintentando…",
      deliveryRecovered: "Mensaje recuperado y enviado.",
      scrollToLatest: "Ir al último mensaje",
      newMessages: (count) =>
        count === 1 ? "1 mensaje nuevo" : `${count} mensajes nuevos`,
      closed: "Esta conversación ya no está disponible.",
      presence: "Aquí ahora",
      departed: "Ha salido",
      messagingPaused:
        "Los mensajes están en pausa. La conversación continúa en cuanto volváis a estar aquí antes del final.",
      openerTitle: "Es mutuo.",
      openerNote: "Esta conversación sigue abierta hasta el final de la noche.",
      openerNoteUntil: (time) => `Esta conversación sigue abierta hasta las ${time}.`,
      openerNoteMidnight: "Esta conversación sigue abierta hasta medianoche.",
      suggestions: ["¿Te está gustando la noche?","¿Me avisas cuando te apetezca?","¿Probamos a saludarnos en persona?"],
      viewProfile: (name) => `Ver el perfil de ${name}`,
      closeProfile: "Cerrar el perfil",
      backToConversation: "Volver a la conversación",
    },
    session: {
      reconnectingTitle: "Reconectando…",
      reconnectingBody: "Se ha cortado la red. Tu perfil y tus conversaciones se conservan. Amourette se reconecta solo en cuanto vuelva la red.",
      endedTitle: "Tu sesión ha terminado",
      endedBody: "Amourette ya no encuentra tu perfil en este teléfono y no puede recuperarlo. Si has reservado, tu reserva y su código QR siguen siendo válidos.",
      startAgain: "Crear un perfil nuevo",
      crashTitle: "La página se ha bloqueado",
      crashBody: "Recarga la página para seguir donde lo dejaste.",
      reload: "Recargar la página",
    },
  },
};
