# babyvc

A voice-first companion for older adults with early-stage memory loss, with a discreet Family view.

The senior sees one calm screen: the day, date and time, a greeting, and one large button to talk to.
The family sees today's status, can edit what the companion knows, and gets a gentle signal when the
same questions start coming back.

## Run it

```
npm install
npm run dev
```

Open http://localhost:5173 in Chrome or Edge.

Voice input uses the browser's speech recognition, which needs Chrome or Edge, microphone permission
and an internet connection. In other browsers, or if the microphone is blocked, the app offers a
typing field instead, and the three question buttons always work.

## Claude replies (optional)

Without any setup, replies come from a built-in engine that answers from today's notes.

To have Claude answer instead:

1. Copy `.env.example` to `.env.local`.
2. Set `ANTHROPIC_API_KEY` in `.env.local`. The dev server restarts by itself.

If Claude fails or takes longer than 4 seconds, the built-in engine answers that question, so the
senior always gets a reply. The check-in log in the Family view shows which one answered.

The key is read only by the dev server and is never sent to the browser. `.env.local` is gitignored;
do not commit a real key.

## 60-second demo

1. Tap **Did I take my morning pills?** The companion says not yet.
2. Tap the big button and say "I just took my pills". It confirms warmly.
3. Tap **Family** (top right). Morning pills now shows as taken, and the check-in is in the log.
4. Add a note, for example "Peter is coming for coffee at 6:30 PM", then go back.
5. Tap **What's happening today?** The answer now includes Peter.
6. Tap **When is Anna coming over?**, then open Family again. The repeated-questions counter shows 1,
   because the demo day already contains one earlier question about Anna.

**Reset demo data** at the bottom of the Family view restores the starting state.

## How it is built

- `src/views/SeniorView.tsx`, `src/views/FamilyView.tsx`: the two screens.
- `src/voice/useSpeech.ts`: listening, speaking at a calm rate, and live captions.
- `src/companion/companion.ts`: asks Claude, falls back to `localEngine.ts`.
- `src/state/`: today's data, the seeded demo day, and saving to the browser.
- `server/`: the `/api/companion` route and the companion's instructions for Claude.

## Limits

- Everything is stored in this browser only. There are no accounts and nothing syncs between devices.
- The Claude route exists only under `npm run dev` and `npm run preview`. A static deployment of
  `dist/` would use the built-in engine.
- This is a demo, not a medical device. The repeated-question counter is a conversation starter for
  the family, not an assessment.
