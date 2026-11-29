# Brand voice and participant-facing lexicon

Founder-approved wording rules for Amourette's participant-facing copy (landing page, interface strings, emails and notifications), established November 27, 2026. The complete marketing and campaign voice guide lives in `getamourette/amourette-marketing` (`brand/voice.md`).

Read this guide before writing or editing French participant copy (and keep the same framing principles when adapting to English).

## 1. Naming, angle and tone

- **What to call Amourette:** **« une soirée »**, never an app (*une app*, *une appli*) or a concept (*un concept*).
- **Core angle (two inseparable sides):**
  - **Discreet reciprocity:** if a like is not mutual, no one knows.
  - **Comfort and control (Women first):** no one can message you unless you liked them back, and chat opens only to facilitate a real conversation in person.
- **Tone rules:**
  - Spoken French written for the ear: natural, concise and understated, with light warmth.
  - No em dashes (`U+2014`) in any copy.
  - No agency or AI clichés: no symmetric slogans, no twist punchlines, no hollow buzzwords (*expérience*, *connexion*, *authentique*).

## 2. Participant lexicon (French, written UI and landing)

### Use

- **Amourette:** *une soirée*.
- **QR and web access:** *un QR sur place* (do not hardcode *« à l'entrée »*), *une page web*, *rien à télécharger*, *ça s'ouvre directement dans ton navigateur*.
- **People participating:** *les gens qui participent*, *les gens de la soirée*, *quelqu'un dans le bar*, *autour de toi*.
- **Action:** *liker*, *un like*, *envoyer un like*.
- **Reciprocity:** *c'est réciproque*, *dans les deux sens*.
- **After a mutual like:** *une discussion s'ouvre* or *une conversation s'ouvre*, then *aller se parler*.
- **Visible identity:** *ton prénom et ta photo* (prefer over *ton profil* where natural).
- **End of night:** *les likes et les messages disparaissent à la fin de la soirée* (or *s'effacent à la fin de la soirée*). Never write *tout s'efface*, because the profile persists for future nights.
- **Deposit:** *entrée gratuite, 10 € de caution remboursés sur ta carte à l'arrivée*. Never write *gratuit* alone without the deposit in the same sentence.
- **Gender:** use *quelqu'un*, *la personne*, or impersonal turns (*personne ne le sait*, *si c'est réciproque*). Avoid assuming *il* by default and avoid *il ou elle*.

### Avoid

| Avoid | Use instead |
| --- | --- |
| *célibataires* | omit, or *les gens qui participent* |
| *app*, *appli* (for Amourette) | *une soirée* (for the web flow: *un QR*, *rien à télécharger*) |
| *rencontres*, *rencontres IRL*, *dating* | *aller se parler*, *boire un verre* |
| *speed dating* | never, even to deny it |
| *liker en douce*, *sans te griller* | *personne ne le sait, sauf si c'est réciproque* / *ça reste entre toi et ton téléphone* |
| *via* | *avec*, *en scannant*, or rephrase without it |
| *dans la salle* | *dans le bar*, *autour de toi* |
| *vous pouvez vous parler* (after a like) | *une discussion s'ouvre* |
| *tout s'efface* (in writing) | *les likes et les messages disparaissent à la fin de la soirée* |
| *osez*, *le premier pas* | retired tone |
| *concept*, *expérience*, *connexion*, *authentique*, *communauté* | omit |

## 3. Approved landing copy (`getamourette.com`, French)

Keep the primary booking button clearly visible near the top on mobile.

### Hero

Since #603 the hero is the headline then a ticket for the next night (date, `au bar <venue>`, address, hours, deposit, refund on arrival). The former eyebrow and subhead are no longer shown (`docs/decisions/2026-11-28-landing-billet-doux.md`). When no night can be booked, the ticket waits for its date (see "No night to book" below).

- **Headline:** `Savoir si tu lui plais aussi.`
- **CTA:** `Réserver sa place`
- **Line under CTA:** `Entrée gratuite · 10 € de caution remboursés sur ta carte à l'arrivée.`

### No night to book (#609)

The same ticket, waiting for its date, with the email form in its stub (`docs/decisions/2026-11-29-landing-no-night-state.md`).

- **Ticket:** `Prochaine soirée`, handwritten `Date à venir`, then `Un bar à Paris`.
- **Field:** label `Ton e-mail`, button `Recevoir la date`.
- **Under the button:** the recorded landing consent sentence, verbatim: `Laisse ton email pour connaître les prochaines soirées. Tu peux te désinscrire à tout moment.` Changing it needs a new consent version (`lib/email-subscriptions.ts`) and its migration.
- **Once saved:** a `Sur la liste` stamp and `C'est noté. On t'écrit dès que la prochaine soirée est annoncée.` An address already on the list reads `C'est déjà noté. On te prévient dès la prochaine soirée.`

### How it works

1. **Tu viens prendre un verre.** En solo ou avec des amis, dans un bar normal. Tu scannes le QR sur place, rien à télécharger.
2. **Tu vois qui participe.** Ton prénom et ta photo apparaissent uniquement aux personnes présentes ce soir-là qui ont scanné le QR.
3. **Tu likes, sans malaise.** Si c'est réciproque, une discussion s'ouvre pour aller se parler au bar. Sinon, ça reste entre toi et ton téléphone.
4. **À la fermeture, on tourne la page.** Les likes et les messages disparaissent à la fin de la soirée. Ton profil reste prêt pour une prochaine fois.

### Reassurance (`Tu gardes la main.`)

- **Aucun message non sollicité.** Personne ne peut t'écrire tant que tu n'as pas liké en retour.
- **Aucune obligation.** Un like réciproque ouvre une discussion, jamais un engagement.
- **Uniquement sur place.** Impossible d'écrire depuis chez soi avant ou après la soirée.
- **Des gens qui viennent vraiment.** La caution de 10 € est remboursée sur ta carte dès ton arrivée.

### Short FAQ

- **Pourquoi 10 € de caution ?** Pour que les personnes qui réservent viennent vraiment. Le remboursement sur ta carte est déclenché dès ton arrivée au bar.
- **Je dois télécharger quelque chose ?** Non. Tu scannes le QR sur place et la page s'ouvre directement dans ton navigateur.
- **Je peux venir avec des amis ?** Oui, c'est même l'idée : tu viens boire un verre comme un jeudi normal. Chacun réserve sa place.
- **Que deviennent mes messages après la soirée ?** Les likes et les messages disparaissent à la fermeture. Ton prénom et ta photo restent enregistrés si tu reviens une autre fois.
