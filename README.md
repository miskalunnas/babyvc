# babyvc

A voice-first companion for older adults with early-stage memory loss, with a discreet Family view.

The senior sees one calm screen: the day, date and time, a greeting, and one large button to talk to.
The family sees today's status, can edit what the companion knows, and gets a gentle signal when the
same questions start coming back. The senior can also say "take a picture" and text it to family by
iMessage, all by voice.

## Run it

Needs Node.js 20.19 or newer (22 recommended). Check with `node -v`.

```
npm install
npm run dev
```

Open http://localhost:5173 in Chrome or Edge.

To send pictures by iMessage, start the server from the Terminal app as described in
[Pictures and iMessage](#pictures-and-imessage-mac-only).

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

## Pictures and iMessage (Mac only)

### Taking a picture

Say or type anything about taking a picture: "take a picture", "snap a photo of me", "I want a
selfie" or "open the camera". The camera opens instead of the companion answering. The browser asks
for camera permission the first time.

The camera is run entirely by voice: there are no buttons. Two seconds after the camera is showing,
it takes the picture by itself, with a large "2, 1" countdown on screen.

| When | Say |
| --- | --- |
| During the countdown | "close" to stop without taking a picture |
| "Would you like to send it to someone?" | "yes", a name like "Anna", or "no" |
| "Who should I send it to?" | a name, like "Anna" |
| "Send this picture to Anna?" | "yes" or "no" |
| Looking at the picture | "send it to Anna", "save" (downloads it) or "again" (counts down and takes another) |
| Any time | "done" or "close" to leave the camera |

If the microphone is blocked or speech recognition is unavailable, buttons appear instead so the
camera can still be used and closed.

Right after the picture, if any photo contacts are set up, the companion asks "Would you like to send
it to someone?". Saying "yes" makes it ask who, listing the people it can send to. Before sending, the
companion always asks "Send this picture to Anna?" and sends only after "yes",
so a misheard name never sends a picture to the wrong person. Anything the microphone picks up while
the companion is talking is ignored, so its own voice cannot trigger a command.

### Sending by iMessage

Pictures go out through the Messages app on the Mac running the server, so that Mac must be signed in
to iMessage. They can only go to people the family has added under **Family → Photo contacts**: a
name the senior will say, and that person's iMessage phone number or email. Every sent picture is
also kept in `~/Pictures/BabyVC`.

### Run it from Terminal to send through Messages

Sending through Messages needs a macOS permission, and macOS gives it to the app that started the
server. Start it yourself from the **Terminal** app, not from an editor's built-in tool or an AI
assistant's background shell, which may be blocked:

1. Open **Terminal** (Applications → Utilities → Terminal, or press Cmd+Space and type "Terminal").
2. Run:
   ```
   cd ~/Documents/babyvc/babyvc
   npm run dev
   ```
   Change the first line if the project is somewhere else. Leave this window open while you use the
   app; press Ctrl+C in it to stop the server.
3. Open http://localhost:5173 and go to **Family → Photo contacts**.
4. Type the person's name and their iMessage phone number or email, then click **Add**.
5. Take a picture and say "send it to" plus their name, then "yes". The first time, macOS asks
   whether Terminal may control Messages: click **OK**.

If you clicked **Don't Allow** by mistake, turn it back on in **System Settings → Privacy & Security
→ Automation** (under Terminal, switch on Messages), then restart the server.

Photo contacts are saved in `contacts.local.json` in the project folder. Git ignores this file, so
phone numbers are never committed.

## How it is built

- `src/views/SeniorView.tsx`, `src/views/FamilyView.tsx`: the two screens.
- `src/voice/useSpeech.ts`: listening, speaking at a calm rate, and live captions.
- `src/companion/companion.ts`: asks Claude, falls back to `localEngine.ts`.
- `src/state/`: today's data, the seeded demo day, and saving to the browser.
- `server/`: the `/api/companion` route and the companion's instructions for Claude.
- `src/views/CameraView.tsx`, `src/camera/photoCommands.ts`: the camera screen and the phrases it
  listens for.
- `src/components/PhotoContacts.tsx`: the Photo contacts card in the Family view.
- `server/messagesApi.ts`: the photo contact list and sending pictures through Messages.

## Limits

- The day's data is stored in this browser only. There are no accounts and nothing syncs between
  devices. Photo contacts are kept in `contacts.local.json` on the computer running the server.
- Sending pictures works only on a Mac, with the server running from Terminal.
- The Claude route exists only under `npm run dev` and `npm run preview`. A static deployment of
  `dist/` would use the built-in engine.
- This is a demo, not a medical device. The repeated-question counter is a conversation starter for
  the family, not an assessment.
