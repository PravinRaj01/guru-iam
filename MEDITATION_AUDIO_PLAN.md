# Guru: guided meditation audio plan

The three guided meditations on the Coping page sound robotic. This plan replaces the read-aloud voice with recorded audio: a natural voice made once with an open-source model, with a quiet background loop the member can switch off. Web and app.

Tracking issue: #278. Each part below gets its own branch and PR.

---

## Contents

1. [Today](#1-today)
2. [Decisions](#2-decisions)
3. [Scripts](#3-scripts)
4. [Voice](#4-voice)
5. [Background sound](#5-background-sound)
6. [Files and hosting](#6-files-and-hosting)
7. [Playback on the web](#7-playback-on-the-web)
8. [Playback in the app](#8-playback-in-the-app)
9. [Backend](#9-backend)
10. [Parts and order](#10-parts-and-order)
11. [Verification](#11-verification)
12. [Risks](#12-risks)
13. [Later](#13-later)

---

## 1. Today

| Piece | What it does |
|---|---|
| `src/components/coping/GuidedMeditations.tsx` | Web. Asks `POST /ai/meditation` for a script on every play, then reads it with the browser's `speechSynthesis` voice |
| `mobile/src/screens/recovery/coping/meditations.tsx` | App. The same request, read with `expo-speech` (the phone's own voice). Android can't pause speech, so it only plays or stops |
| `backend/app/api/routers/ai.py` (`/ai/meditation`) | Writes a new script from the English title, description and length |

The three meditations: Mindful Urge Surfing (5 min), Body Scan Relaxation (10 min), Self-Compassion Practice (8 min). The cards are translated; the spoken voice is English only (#181).

Problems: the built-in voices sound synthetic and differ by device, there's no pause on Android, no progress you can trust, no background sound, and every play costs an AI call.

## 2. Decisions

| Question | Choice | Why |
|---|---|---|
| Script | **Three fixed scripts**, written once and reviewed | Checked words suit a recovery app better than new AI text each time, and fixed text is what makes recording once possible |
| Voice | **Kokoro-82M**, run once on a PC | Natural preset voices, code and weights under Apache 2.0 (commercial use allowed), runs on a CPU, free with no limits |
| When audio is made | **Once, offline**, by a script in the repo | Every play is then just a file: free and unlimited, no runtime voice API |
| Background sound | **A separate loop** under the voice, on by default, with a switch | Some members find music distracting; one loop serves all three meditations |
| Hosting | **The web app's `public/` folder** on Vercel | Free, no new service, and the app streams from the same address |
| Languages | **English audio first** | Same as today (#181). Malay and Tamil come later (section 13) |

Rejected, from the research on #278:
- **A voice API on every play** (Azure, Gemini): the free tiers cover only a few dozen plays a month.
- **edge-tts**: unofficial, and can stop working without notice.
- **Running a voice model on our server**: Vercel functions can't run it, and free hosts sleep.
- **Free Mindfulness Project recordings**: CC BY-NC-SA, which rules out any future paid Guru.

## 3. Scripts

- One plain text file per meditation in `content/meditations/`: `urge-surfing.txt`, `body-scan.txt`, `self-compassion.txt`.
- Short paragraphs, one idea each. Pauses are written as `[pause 8]` (seconds). A blank line between paragraphs is a 2-second pause.
- Lengths are set so the finished audio lands within about 10% of the card's time (5, 10 and 8 minutes). Speech at a calm pace is about 110–130 words a minute, and roughly a third of a meditation is silence.
- Content follows the card descriptions, in plain words, with no medical claims. Urge surfing follows the standard pattern: notice the craving, place it in the body, breathe, watch it rise and fall like a wave, and let it pass without acting.
- **You review all three before any audio is made.**

## 4. Voice

- **Model:** Kokoro-82M (`hexgrad/Kokoro-82M`), with its Python package, pinned in `scripts/meditation-audio/requirements.txt`. It runs on this PC (Python 3.12 is installed).
- **Choosing the voice:** I make samples of the same paragraph in three or four of Kokoro's English voices, at a slightly slow speed (around 0.85–0.9). You pick one by ear.
- **Generator:** `scripts/meditation-audio/generate.py`. For each script it:
  1. splits the text into paragraphs and pause markers;
  2. makes each paragraph with Kokoro at the chosen voice and speed;
  3. joins them with silence of the marked length;
  4. evens out the loudness with ffmpeg (`loudnorm`, about −16 LUFS for speech);
  5. writes a mono MP3 at 64 kbit/s, which is plenty for speech.
- The generator isn't part of the web or the app build and isn't deployed. It's kept so the audio can be remade if a script changes.

## 5. Background sound

- **Sources, in order of preference:**
  1. A calm ambient track from Pixabay Music: commercial use allowed, no credit required.
  2. A CC0 nature recording from Freesound (rain, a stream), only ones marked CC0.
  3. If neither sounds right, a soft pad and gentle noise generated with ffmpeg. It belongs to us outright, with no licence to track.
- **Choosing:** two or three candidate loops, sent with the voice samples.
- **The loop:**
  - 60–120 seconds, cut so the end flows into the start;
  - its loudness is set well under the voice (about −32 LUFS), so it fills pauses without competing;
  - MP3 at 96 kbit/s.
- **Playback:** the loop plays under the voice and fades in and out. The **Background sound** switch is on by default and remembered on that device.
- Each file's source and licence goes in `public/audio/meditations/CREDITS.md`, along with the voice model's licence.

## 6. Files and hosting

```
content/meditations/                 # the reviewed scripts (text)
scripts/meditation-audio/            # generate.py, requirements.txt, README
public/audio/meditations/
  urge-surfing.v1.mp3                # about 2.5 MB
  body-scan.v1.mp3                   # about 5 MB
  self-compassion.v1.mp3             # about 4 MB
  background.v1.mp3                  # about 1–1.5 MB
  CREDITS.md
```

- **Served at:** `https://guru-iam.vercel.app/audio/meditations/...`
  - The version in each file name (`v1`) lets browsers cache a file forever; a changed recording gets `v2`.
- **App:** streams the same address (`EXPO_PUBLIC_WEB_URL`), so the app doesn't grow.
- **Shared catalogue:** the meditation list (id, card text keys, length, file names) moves to `@guru/shared/logic/meditations.ts`, so the web and the app read one list.
- **Bandwidth:** about 12 MB in total, and one full play streams one voice file plus the loop. Check Vercel Usage if plays grow; Cloudflare R2 (free egress) is the fallback.

## 7. Playback on the web

`GuidedMeditations.tsx`:
- One audio element plays the voice file and a second plays the loop on repeat.
- **Play / Pause / Resume**, a progress bar and the time left come from the voice file's real position.
- **Stop** ends both and resets.
- A **Background sound** switch on the card, remembered in `localStorage`.
- **Show the words:** an optional transcript of the script under the player, for members who can't hear it or want to read along.
- When the voice file ends, the play is recorded as finished, as today (#148).
- The `speechSynthesis` code and the voice picking go.

## 8. Playback in the app

`meditations.tsx`:
- Two `expo-audio` players, one for the voice and one for the loop (looping on). Both are already in the build, so **no new build is needed**.
- Real **pause and resume on Android**.
- A progress bar and the time left come from the player's position.
- The same **Background sound** switch and **Show the words** option as the web. The switch is remembered on the phone.
- The screen stays awake while it plays (as today). Playing with the screen locked needs a native setting and a new build, so it's in section 13.
- When the voice ends, the play is recorded as finished, as today.
- `expo-speech` is no longer used here.
- First play needs a connection. If there isn't one, it says so, with the existing message.

## 9. Backend

- **No change for this work.** `/ai/meditation` **stays**: app builds already installed on phones still call it.
- Removing it is a follow-up once no supported build uses it (section 13).

## 10. Parts and order

| Part | What | Output |
|---|---|---|
| 0 | This plan | docs PR |
| 1 | Write the three scripts | PR with `content/meditations/*.txt`, for your review |
| 2 | Samples: three or four voices, two or three loops | files sent to you (not committed); you pick |
| 3 | Generator, audio files, credits, shared catalogue | PR |
| 4 | Web player | PR |
| 5 | App player | PR |

Parts 4 and 5 are independent once Part 3 is merged.

## 11. Verification

- **Audio:**
  - Listen to each file all the way through: no clipped words, no odd pronunciations, no clicks at joins.
  - Each length is within about 10% of its card.
  - Speech loudness is about −16 LUFS and the loop about −32 LUFS (ffmpeg `ebur128`).
  - The loop repeats without an audible seam.
- **Web tests:** play, pause, resume and stop; the progress bar; the background switch remembered; finishing records the play. The audio element is mocked.
- **App tests:** the same, with the `expo-audio` mock extended for players.
- **By hand:**
  - Light, dark, phone width and Tamil (the card text is translated; the audio stays English).
  - Android: pause and resume.
  - The screen stays on while it plays.
- **UX laws:** the player sits inside the meditation's card (common region); controls are three or fewer (Miller's law); the progress bar and the time left show what's left (goal-gradient); buttons say what they do ("Pause", "Resume", "Stop") (Parkinson's law); the same card and button styles as the rest of the Coping page (aesthetic-usability).

## 12. Risks

| Risk | Plan |
|---|---|
| Installing Kokoro on Windows (PyTorch is a large download; some text may need espeak-ng) | Install in its own virtual environment under the scratchpad, kept out of the repo; fall back to WSL if needed |
| Kokoro's delivery is fairly even in tone | Slower speed, generous pauses and the background loop; pick the warmest voice from the samples |
| A word said oddly | Spell it out phonetically in the script, or rewrite the sentence |
| Music licence | Only Pixabay Content License, CC0 or self-generated, each recorded in CREDITS.md |
| Vercel bandwidth | Check Usage; move the files to R2 if needed |

## 13. Later

- **Malay and Tamil audio.** Translated scripts, then a voice: Azure's free tier lists Malaysian Malay and Tamil voices, or Sarvam (already used for the coach) for Tamil. Quality not yet checked.
- **Playing with the screen locked** in the app: the `expo-audio` background setting and a new build.
- **Saving the audio on the phone** for offline use (`expo-file-system`).
- **Retiring `/ai/meditation`** once no supported app build calls it.
- **More meditations** using the same generator.
