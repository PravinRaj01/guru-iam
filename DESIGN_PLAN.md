# Guru: frontend redesign plan

**Status: agreed (22 Dec 2026).** Tracked in epic #134. Built from a survey of every page in the code and the single reference image. Decisions are in section 3.

**Contents**

1. Why
2. Direction
3. Decisions
4. Theme and tokens
5. Navigation and app shell
6. Shared building blocks
7. Page by page
8. Admin screens
9. Cross-cutting rules
10. Parts, size and order
11. Verification
12. References

---

## 1. Why

The look comes from the Lovable template and grew one screen at a time. The survey found:

| # | Finding | Where | Rule it breaks |
|---|---|---|---|
| 1 | **White text on the brand teal is 2.43:1** in light mode and 1.97:1 in dark mode. AA needs 4.5:1 for normal text and 3:1 for large text, so every primary button fails. White on `warning` is 1.92 and on `success` 2.08 | `src/index.css`, `ui/button.tsx` | Aesthetic-usability (readability) |
| 2 | Cards and dialogs are 5–10 % white glass with `backdrop-blur`. On a plain background, grey text has little to sit on (#115) | `ui/card.tsx`, `ui/dialog.tsx` | Aesthetic-usability |
| 3 | **There is no way to switch to dark mode.** The dark tokens exist, and `next-themes` is installed, but nothing sets the `dark` class (#119) | `src/index.css` (`@custom-variant dark`) | — |
| 4 | **The background image code can't show anything any more.** There's no upload since Part 5, and Part 9 set the one saved `background_image_url` to NULL. The code still draws it on the Dashboard only (#120) | `BackgroundContext.tsx`, `Dashboard.tsx` | — |
| 5 | The sidebar has 12 items | `AppSidebar.tsx` | Miller's law |
| 6 | Settings is one page of about 1,100 lines with 7 cards. The Notifications card alone holds about 14 controls | `Settings.tsx` | Common region, Miller's law |
| 7 | 178 hard-coded palette classes (`text-green-600`, `bg-amber-500/20`, …) in 24 files, plus 5 inline hex colours. They ignore the theme and dark mode | e.g. `CheckIn.tsx` mood colours | Aesthetic-usability |
| 8 | The Dashboard has no "what now": a counter, then 5 stat cards (two show the same days-sober number), then 6 more cards in two columns | `Dashboard.tsx` | Parkinson's law, goal-gradient |
| 9 | Each page builds its own header, loading and empty states. `PageHeader` exists, but only some pages use it | `src/pages/*` | Aesthetic-usability |
| 10 | Two chat entry points. The Dashboard has its own `ChatbotButton` and `ChatbotDrawer`. Every other page has the global chat head, which is hidden on the Dashboard on purpose and **off by default**, so most members reach the coach only from the Dashboard or the AI coach page. A design question, handled in Part B | `App.tsx`, `Dashboard.tsx` | Common region |
| 11 | The Sonner toaster is mounted, but nothing uses it (all 30 toast users go through `use-toast`), and `/settings` is declared twice in the routes (#121) | `App.tsx` | — |
| 12 | Onboarding shows a progress bar but no "Step N of M" text | `OnboardingWizard.tsx` | Goal-gradient |

Findings 3, 4 and 11 are filed on their own: #119, #120 and #121 (Part 0). The redesign builds on their fixes.

## 2. Direction

The reference is a calm wellness dashboard. Guru takes its ideas, not its design, and keeps its own identity:
- the teal brand in light and dark;
- the `guru.` wordmark;
- the tagline "Become who you want to be."

| In the reference | How it looks in Guru |
|---|---|
| Pill navigation across the top | 5 sections (section 5); Settings under the avatar |
| Greeting plus a one-line status | "Good morning, Pravin. Day 42, and you're calmer than last week." Real data only, never an invented figure; the status line is left out when there's no data for it |
| Week date strip | Each day shows whether you checked in and your mood colour. Tapping a day opens its check-in and journal |
| Grid of small metric cards with an arrow to the detail page | Streak, mood, sleep, resting heart rate, goals, AI insight. Each card links to its page |
| Dark "Program" band | **Today's plan:** check-in, the next goal and a coping exercise, with "2 of 3 done" and a bar |
| Soft solid cards, big numbers, small sparklines | Solid cards, a display type size for numbers, sparklines in the chart tokens |
| Photo hero (the meditating figure) | Not copied. The space goes to the sobriety counter, or to the user's background (section 3) |

## 3. Decisions (made 22 Dec 2026)

| # | Question | Chosen |
|---|---|---|
| 1 | Navigation | **Top pills on desktop, a bottom bar on phones.** Settings sits under the avatar |
| 2 | Order | **After the Vite 7 and Tailwind 4 upgrade** (Part 10, #12), so tokens are written once, in Tailwind 4's CSS theme |
| 3 | Backgrounds | **A few calm built-in backgrounds** in `public/` (WebP, under 150 KB each), picked in Settings → Appearance and shown on every page behind solid cards. No uploads (#120) |

## 4. Theme and tokens

### Modes

- **Settings → Appearance** gets **System / Light / Dark**, using `next-themes`, which is already installed. Default: System.
- The choice is stored on the device (#119). It stays per device on purpose: a member may want dark on the phone and light on the desktop. The background choice is the one that follows the profile (#120).

### Surfaces

Glass only where something sits over a photo or over the page.

| Token | Use | Light (target) | Dark (target) |
|---|---|---|---|
| `--background` | page | 200 25% 97% | 200 25% 7% |
| `--card` | default card, solid | 0 0% 100% | 200 20% 11% |
| `--card-raised` | hover, selected, metric hero | 200 30% 99% + shadow | 200 20% 14% |
| `--band` | the dark "today's plan" band, both modes | 200 25% 10% | 200 25% 4% |
| `--glass` | overlays on a background image, the chat head, toasts | card at 80 % + blur | card at 75 % + blur |

### Text and brand

Contrast was computed against the target surfaces (WCAG formula). Part A (#123) set the values below; `src/test/contrast.test.ts` recomputes every pair from `src/index.css`, so a later change can't quietly break one.

| Token | Light | Dark | Contrast |
|---|---|---|---|
| `--foreground` | 200 15% 15% | 200 15% 92% | > 12:1 |
| `--muted-foreground` | **200 12% 38%** (was 45%) | 200 10% 62% | light 5.7:1 on the page, 6.1:1 on cards, 5.3:1 on muted; dark 7.1:1, 6.4:1, 5.4:1 |
| `--primary` (buttons, links) | **180 70% 28%** with white text | 180 60% 50% with **dark** text (200 25% 8%) | 5.2:1 / 9.3:1; as link text 4.9:1 on the page |
| `--brand` (icons, large numbers, rings) | **180 65% 36%** | 180 60% 50% | 3.1:1 or more on every surface / 8.6:1 |
| `--accent` | a soft teal tint behind hovered and focused items, with dark teal text | grey-teal tint | 8.7:1 / 11.2:1 |
| `--success` | **150 65% 30%** with white text, also readable as text | 150 60% 55% with dark text | 5.1:1 / 9.4:1 |
| `--warning` | amber fill with dark text | the same | 9.1:1 / 10.2:1 |
| `--warning-strong` | **26 90% 37%**, amber as text | 40 90% 60% | 5.0:1 / 9.5:1 |
| `--destructive` | 0 72% 45% with white text | **0 75% 65% with dark text** | 5.8:1 / 5.6:1 |

The bright teal stays as the brand colour; only text on it changes. The plan first kept `--brand` at 180 60% 45%, but that is 2.4:1 on white, under the 3:1 icons need, so light mode uses a deeper step. Amber can't be both a fill with readable text and readable text itself, hence `--warning-strong`. The chart tokens keep their own validated values.

### Type, space and shape

- **Type scale:**
  - display 48/56 (hero numbers)
  - title 24/32
  - heading 18/26
  - body 15/22
  - caption 12/16
  - numbers use `tabular-nums`
- **Spacing:** 4 px steps. Cards pad 16 px on phones and 20 px on desktop; grid gaps are 12 and 16 px.
- **Radius:** 12 px for cards, 999 px for pills, 8 px for inputs.
- **Shadows:** one soft shadow and one raised shadow, replacing the three teal-tinted ones.

### Mood and chart colours

- Five **mood tokens** replace the hard-coded `green-500`…`red-500` in Check-in, Journal and Progress: `--mood-great` … `--mood-difficult`. Each comes in a light and a dark step and is checked with the dataviz validator. Moods always carry their emoji and label too, never colour alone.
- Set in Part A as a diverging scale: a teal arm (Good, Great) and a red arm (Struggling, Difficult) around a grey Okay. Each arm passes the validator's ordinal checks in both modes, and the two arms stay apart for colour-blind readers (ΔE 8.4 to 13.2). The pages switch to them in Parts E and J.

  | Mood | Light | Dark |
  |---|---|---|
  | Great | `#0e7f74` | `#63d6c7` |
  | Good | `#5cbcb0` | `#2a8f84` |
  | Okay | `#8a969c` | `#7f8a90` |
  | Struggling | `#ec9a73` | `#a8553a` |
  | Difficult | `#c2402c` | `#f27c62` |
- The `--chart-1..5` tokens from #85 stay. Sparklines use `--brand`.

## 5. Navigation and app shell

### Sections

At most 5 on any bar, at most 4 pages inside a section.

| Section | Pages | Icon |
|---|---|---|
| Today | Dashboard | Home |
| Recovery | Check-in, Journal, Goals, Coping tools | Heart |
| Progress | Progress, Achievements, Wearables | TrendingUp |
| Coach | AI coach (plus AI insights while the developer view is unlocked) | Bot |
| Community | Community | Users |
| **Avatar menu** | Settings, Appearance, Language, Sign out | — |

- **Desktop (≥ 1024 px):**
  - a top bar with the wordmark, the 5 pills, then search (later), notifications and the avatar;
  - a section with several pages shows its pages as tabs under the page header.
- **Tablet:** the same top bar; pill labels collapse to icons with tooltips below 1180 px.
- **Phone:** a short top bar (wordmark, avatar) and a **bottom bar with the 5 sections**, 56 px high plus the safe area.
- **Sidebar order editor** (`SidebarOrderEditor`): reordering pages inside 5 fixed sections adds little. Proposed: remove it.
- **Kept working:**
  - `RequireAuth` and the developer-view guard;
  - push-notification links (`sw-push.js` → `window.location`);
  - deep links such as `/settings#ai-model`;
  - the level-up dialog and proactive interventions.
- **One chat entry point:** the global chat head. The Dashboard's own button and drawer go (finding 10).
- **Page header** (`PageHeader`, extended): title, one-line "what to do here", optional actions on the right, optional section tabs. Every page uses it.

## 6. Shared building blocks

| Block | What it is | Used by |
|---|---|---|
| `AppShell` | top bar, bottom bar, avatar menu, background layer | every signed-in page |
| `PageHeader` | title, instruction line, actions, tabs | every page |
| `MetricCard` | icon, label, big value, unit, sparkline or dots, arrow link, empty state | Dashboard, Progress, Wearables, admin |
| `WeekStrip` | 7 days with check-in state and mood colour; arrows move by week | Dashboard, Progress |
| `PlanBand` | today's 3 steps with "N of 3 done" and a bar | Dashboard |
| `Section` | bordered region with heading and instruction (common region) | Settings, forms |
| `EmptyState` | icon, one line, the action that fills it | all lists |
| `ErrorState` | message and Retry | all data pages |
| `PageLoading` / skeletons | skeletons shaped like the content | all data pages |
| `Stepper` | "Step N of M" plus bar | Onboarding, Google Health connect, multi-step dialogs |

Each block gets a Vitest test: it renders, its empty state shows, its link targets are right.

## 7. Page by page

Each row lists what the page has today, what it becomes, and the UX notes. "Regions" is the list of bordered sections; every list stays at 7 items or fewer.

### Today

**Dashboard** (`/`, 238 lines)
- **Today:** header with sign-out; sobriety counter; 5 stat cards (days sober and streak repeat the same number); milestones; weekly patterns; motivation; then health status, recent community and activity feed in a second column.
- **Becomes:**
  1. Greeting and status line
  2. Week strip
  3. Hero: the sobriety counter with the relapse action kept but quieter
  4. Metric grid of 6: streak, mood, sleep, resting HR, goals, AI insight
  5. Today's plan band
  6. One row: community and activity
- **UX notes:**
  - Removes the duplicate number.
  - Sign-out moves to the avatar menu.
  - The plan band gives the goal-gradient.
  - Cards without data say how to fill them ("Connect Google Health to see sleep").

### Recovery

**Check-in** (`/check-in`, 197 lines)
- **Today:** one card with 5 moods (hard-coded colours), urge intensity, notes.
- **Becomes:** a 3-step flow with Stepper: mood → urge → notes and save. "Save check-in" returns to the Dashboard and ticks the plan.
- **UX notes:** mood tokens; one decision per step (Miller); the button names the outcome.

**Journal** (`/journal`, 383 lines)
- **Today:** a form (title, content), the entry list, sentiment analysis, a trigger detector.
- **Becomes:**
  1. Write (an editor region)
  2. Entries (list with sentiment badges)
  3. Insights (sentiment and triggers, collapsed until asked)
- **UX notes:** the AI action says what it sends ("Analyse this entry"); empty state.

**Goals** (`/goals`, 530 lines)
- **Today:** form, goal cards, AI suggestions dialog, delete confirm.
- **Becomes:**
  1. Active goals with progress rings
  2. Add a goal (collapsed)
  3. Completed (collapsed)
- **UX notes:** progress on every goal; suggestions dialog with Stepper if it has steps.

**Coping tools** (`/coping`, 299 lines)
- **Today:** affirmations, guided meditations, personalised strategies.
- **Becomes:** 3 regions as tabs: Breathe and meditate, Strategies for you, Affirmations.
- **UX notes:** each tool card says how long it takes (Parkinson); at most 6 cards a tab.

### Progress

**Progress** (`/progress`, 501 lines)
- **Today:** 3 summary cards, then charts and biometric trends in about 12 cards.
- **Becomes:**
  1. Summary as a MetricCard row of 3–4
  2. Mood and urges over time
  3. Health trends
  4. Patterns
- **UX notes:** a date range filter in one row above the charts (dataviz rules); one axis per chart.

**Achievements** (`/achievements`, 81 lines)
- **Today:** grid of achievement cards, level-up dialog.
- **Becomes:** a level and XP bar at the top (goal-gradient), then the grid grouped by category with "N of M earned".
- **UX notes:** locked items show what earns them.

**Wearables** (`/wearables`, 314 lines)
- **Today:** Google Health card, then tabs Manual entry and History.
- **Becomes:**
  1. Connection (Google Health card, already UX-checked in #106)
  2. Today's readings as a MetricCard grid
  3. Add a reading manually
  4. History
- **UX notes:** keeps the 3-step connect checklist.

### Coach

**AI coach** (`/ai-agent`, 436 lines)
- **Today:** conversation list and chat view.
- **Becomes:** two panes on desktop and a list-then-chat flow on phones. Quick actions (at most 4) sit above the input.
- **UX notes:** shows which model answers (shared or own); crisis resources stay one tap away.

**AI insights** (`/ai-observability`, 922 lines, developer view)
- **Today:** tabs with pie, line and bar charts in 9 cards.
- **Becomes:** the same data in the admin chart style (section 8), at most 4 charts a tab.
- **UX notes:** developer-only, so lower priority.

### Community

**Community** (`/community`, 316 lines)
- **Today:** tabs Latest, Most supported, This week, My posts; milestone cards; share, comments and stats dialogs.
- **Becomes:** the same 4 tabs (Miller-safe), a "Share a milestone" action in the header, and stats as a small row instead of a dialog.
- **UX notes:** empty state per tab with the action that fills it.

### Settings

**Settings** (`/settings`, 1,094 lines)
- **Today:** 7 stacked cards: Language, Profile, Notifications (about 14 controls), Privacy, sidebar order, AI features, AI privacy, AI model, Account.
- **Becomes:** a section list (left on desktop, its own screen on phones), each with at most 7 controls:
  1. Profile (name, recovery focus)
  2. Appearance (mode, background, language)
  3. Reminders (daily, weekly report, milestones)
  4. Coach and check-ins (proactive check-ins, quiet hours, chat head)
  5. Sharing (journal, check-ins, milestones, supporters)
  6. AI model and privacy
  7. Account (reset, delete, sign out)
- **UX notes:**
  - `/settings#ai-model` and other hash links keep working.
  - Each section saves on its own, with a button named for the outcome.
  - Destructive actions get their own bordered region.

### Outside the app shell

**Sign-in** (`/auth`, 207 lines)
- **Today:** the `guru.` wordmark and the sign-in and sign-up form.
- **Becomes:** a two-panel layout on desktop (form, and a calm panel with the tagline); a single column on phones. Not a lone form in an empty page.

**Onboarding** (`/onboarding`, 153 lines)
- **Today:** 2 steps with a bar.
- **Becomes:** Stepper with "Step N of 2" and named steps.

**Install, Privacy, Terms, 404**
- **Today:** plain cards.
- **Becomes:** same tokens. Legal pages get a contents list. 404 links back to Today.

## 8. Admin screens

5 pages under `AdminLayout` and `AdminSidebar` (5 items, Miller-safe).

| Page | Today | Becomes |
|---|---|---|
| Admin dashboard (`/admin`) | 5 stat cards and 5 chart cards | MetricCard row, then charts in 2 columns |
| AI analytics | 4 metric cards, tokens, model comparison, cost | same, with a date filter row above, one axis per chart |
| Error logs | 4 stat cards, errors by function, categories | same, plus a table view with filters |
| Interventions | 5 metric cards and 3 charts | same |
| User stats | streak and level distribution | same |

The admin area keeps its sidebar: it's a work tool, not the member app. It gets the new tokens, the MetricCard and the dataviz rules. Lowest priority.

## 9. Cross-cutting rules

- **Languages:** English, Malay and Tamil (`src/i18n`).
  - Measured on the 287 shared keys:

    | Language | Median length vs English | 1 in 10 strings longer than | Longest |
    |---|---|---|---|
    | Malay | 1.09× | 1.37× | 2.2× |
    | Tamil | 1.20× | 1.60× | 2.4× |

    Tamil glyphs are also wider. Pills, buttons and metric labels must wrap or truncate with a tooltip, never overflow.
  - Every new string goes into all three files.
  - Check each new screen in Tamil at phone width.
- **Accessibility:**
  - visible focus rings (`--ring`);
  - every icon-only button has a label;
  - `prefers-reduced-motion` turns off counters, sparkline draws and page transitions;
  - colour is never the only signal (moods carry emoji and text, status carries an icon);
  - hit targets of at least 44 px on phones.
- **Background image** (built-in set, section 3):
  - one background layer in `AppShell` for every page, not only the Dashboard;
  - a 70–80 % background overlay;
  - cards stay solid on top of it, and only the shell bars use `--glass`;
  - `BackgroundContext`'s colour extraction (`--bg-primary`) is dropped or limited to the overlay tint, so a photo can never make text unreadable.
- **Performance:**
  - no large hero images;
  - backgrounds under 150 KB and lazy;
  - icons from `lucide-react` only;
  - charts lazy-loaded per page;
  - the main bundle must not grow more than 10 % (measured with `vite build` before and after).
- **PWA:** the manifest's theme colour follows the new `--background`. Each PR is checked so the service worker still serves the new assets after an update (see the stale-tab problem on 22 Dec).
- **Copy:** plain words. Buttons are named for what happens ("Save check-in", "Connect Google Health"). No invented figures.

## 10. Parts, size and order

One issue, one branch and one PR per part, under epic #134. Every part that changes a screen:
- runs the `ux-laws` skill before and after;
- is checked in light, dark and at 412 px, plus Tamil at 412 px;
- lists in the PR where each rule is used, with screenshots.

Size: **S** is under a day, **M** 1–2 days, **L** 3+ days.

| Part | What | Size | Depends on |
|---|---|---|---|
| **0** | #119 dark mode toggle, #120 built-in backgrounds, #121 unused toaster and duplicate route | S each | — |
| **A** (#123) | Tokens: surfaces, text contrast, brand vs primary, type, space, radius, shadows, mood tokens; restyle `button`, `card`, `dialog`, `badge`, `input`, `tabs`, `select`; Appearance mode setting. Closes #115 | M | Tailwind 4 (#12) |
| **B** (#124) | App shell: top bar, bottom bar, avatar menu, PageHeader, one background layer, one chat entry | L | A |
| **C** (#125) | Building blocks: MetricCard, WeekStrip, PlanBand, Section, Empty, Error and Loading states, Stepper, with tests | M | A |
| **D** (#126) | Dashboard | M | B, C |
| **E** (#127) | Recovery: Check-in (stepper), Journal, Goals, Coping | L (2 PRs) | C |
| **F** (#128) | Progress, Achievements, Wearables | M | C |
| **G** (#129) | AI coach, Community | M | C |
| **H** (#130) | Settings split into 7 sections | L | C |
| **I** (#131) | Sign-in, Onboarding, Install, legal, 404 | M | A |
| **J** (#132) | Replace the remaining hard-coded colours (finding 7) | M | A |
| **K** (#133) | Admin screens and AI insights | M | C |

**Rollout.** Parts A and B change every screen at once, so each is checked on all pages before merging. From D on, each PR changes only its own pages, and the app keeps working in between. Old components are deleted in the PR that replaces their last use.

**Relation to the other epics.**
- Part 11 (#13), feature and page connectivity: its shared states come from Part C here.
- Part 12 (#14), docs: needs new screenshots after Part D.

## 11. Verification

- **Commands:** `bun run lint`, `bun run typecheck`, `bun run test` and `bun run build` pass, and the Frontend CI job is green.
- **Screenshots:** every changed screen in light, dark, 412 px and Tamil at 412 px, in its PR.
- **Contrast:** every text and surface pair meets 4.5:1; large numbers and icons meet 3:1. Computed, not eyeballed.
- **Charts:** chart and mood colours pass `validate_palette.js` in both modes.
- **Nothing lost:** every button, link and setting on the old page has a home on the new one. The PR lists them.
- **Bundle size:** within 10 % of the size before.
- **Links:** push-notification links, `/settings#…` links and the Google Health return to `/wearables` still work.

## 12. References

- **Reference 1** (22 Dec 2026), a wellness dashboard:
  - pill navigation, greeting and status line;
  - week date strip;
  - metric card grid with arrow links and sparklines;
  - a dark program band with progress;
  - soft light surfaces.
- No other references: this is the only one.
