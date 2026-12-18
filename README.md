# Relay | HACK DAY 2026

Challenge 04, Team Task Tracker. A local full-stack team workspace for student groups to organize projects, manage encrypted accounts, invite teammates, switch across Board, List, Timeline, and Team views, inspect an interactive 3D mechanical key rack, and prepare Google Gemini-assisted drafts.

## Run locally

Use Node.js 22.13 or newer. No `npm install` step or internet access is required because local dependencies (`three.mjs`, `gsap.mjs`, and `Archivo`, `Plus Jakarta Sans`, and `IBM Plex Mono` font files) are bundled under `public/vendor/`. From the `app` directory run:

```bash
node server.mjs
```

Open the printed loopback address (`http://127.0.0.1:5173`, or the next available loopback port). Run the test suite in another terminal:

```bash
node --test test.mjs
```

## Accounts and authentication

Home (`/`) and sign-in (`/login`) share a navigation bar with **Sign in**, **Create account**, and **Guest access**. Signed-in users can also choose **Open Board**.

Relay starts in dark mode on every fresh load. Use the theme toggle to switch to light mode while browsing.

- **Guest access** opens `/login?mode=guest`. Choose **Continue as guest** to open your isolated `Campus showcase` board (expires after 24 hours). If you're signed in with an account, the confirmation switches your session to the sample board.
- **Create account** registers a local account with salted `scrypt` password hashing (`N=32768`, `r=8`, `p=1`, `timingSafeEqual` verification). The first local password account is the local administrator for Gemini API settings and inherits any legacy board projects.
- **Sign in** authenticates with email and password and issues a 32-byte random session token stored as a SHA-256 hash in `.local/sessions.json` (`HttpOnly; SameSite=Lax` cookie, 7-day expiry).
- **Join code** lets a registered teammate join a shared project on the same server using its eight-character `XXXX-XXXX` invite code.
- **Google Sign-In** requires a Google Cloud OAuth Web application client ID. Add the exact preview origin (for example, `http://127.0.0.1:5173`) under **Authorized JavaScript origins**, set `GOOGLE_CLIENT_ID` in `.env`, and restart Relay. The button uses Google Identity Services and Relay verifies the ID token before opening a local session.
- **Profile and security** lets you update display name, accent badge swatch, rotate your password (revoking prior sessions), and view or revoke active sessions.

## Core workflow and views

The `Campus showcase` sample includes three members (`Asha`, `Prashanth`, `Dev`) and five tasks anchored to `Asia/Kolkata` calendar dates (`2 of 5` completed, `40%`).

- Switch projects from the header dropdown, create a named project, join with an invite code, or select `Create sample copy` in the footer to append an independent sample without overwriting existing data.
- Add team members by name (case-insensitive duplicates are rejected) or join an account via the invite code shown in the Team view.
- Create tasks with a title, assigned member, `YYYY-MM-DD` due date, status (`Pending`, `Ongoing`, or `Completed`), and priority (`Low`, `Normal`, or `High`).
- Switch between **Board** (drag-and-drop Kanban columns plus inline status selects), **List** (dense sortable table), **Timeline** (`Asia/Kolkata` 7-day horizon plus overdue bucket), and **Team** (per-member workload bars, invite code management, and activity log).
- Filter by search query, owner, status, and priority, and sort by order added, due date, priority, owner, or status. The filtered bar reports visible counts separately while whole-project completion stays `Math.round(100 * completed / total)`. `Ongoing` tasks and subtasks never count as partial completion.
- Open any task in the **Task details** drawer to edit fields, add notes, manage checklist subtasks, post comments, generate suggested steps, or delete with an inline two-step confirmation.
- Interact with the orthographic Three.js + GSAP mechanical key rack (first 9 tasks in creation order, explicit subset count when more exist, calibrated studio drafting rings, orbiting cobalt specular light, embedded front-lip live progress lightbar, `Iso`, `Front`, and `Top` presets, drag-to-orbit, double-click reset, arrow-key navigation, card-to-key hover cross-highlighting, completion shockwave rings, and reversible scroll framing). Append `?no3d=1` to inspect the CSS 3D fallback used when WebGL is unavailable.
- Inspect the **Insights and network** band below the workspace views:
  - **Live cursor presence**: shows the active tab count. Guest workspaces also show four labeled sample teammate cursors.
  - **Delay and rework graph**: smooth animated SVG line graph toggling between cumulative scheduled-vs-completed-vs-overdue tasks (plus total delay days) and recorded updates vs reopened rework transitions (reopening a completed task increments `reopenCount`).
  - **Live sync topology globe**: original, offline, draggable 3D dotted globe anchored to `Asia/Kolkata` displaying the local server hub, connected browser clients, and flowing status-coded arcs.
  - **Connected systems and update status**: administrator-only view (`GET /api/admin/systems`) comparing every connected tab's revision and build stamp against the server (`Up to date`, `Behind`, or `Reload needed`), with one-click sync broadcast (`POST /api/admin/systems/sync`).
- Scroll to the **Why Relay** neon-tube reveal band featuring an interactive workspace Bento showcase, a three-row capability marquee, a three-step onboarding walkthrough localized for Indian student squads on IST, and the interactive particle-text `RELAY` footer.
- Press `Ctrl K` for the command palette, toggle optional procedural Web Audio clicks (muted by default), switch between obsidian dark and anodized light themes, or export the active project as formula-safe CSV or invite-code-redacted JSON.

## Google AI Studio and Gemini integration

With `GEMINI_API_KEY` configured, the server calls the Gemini Interactions API with `store: false` when you invoke a handoff or AI action. Relay allows two free-tier models, Gemini 3.1 Flash-Lite by default and Gemini 3.5 Flash-Lite. The Analyst tries the other model once if the selected model is at capacity, rate-limited or unreachable, then uses a labeled local summary if Gemini is still unavailable. The drawer shows which model answered and the redacted payload.

- **Analyst side chat** (`POST /api/ai/chat`): click **Ask AI** in the bottom-right corner of the board. The drawer offers starter prompts, a free-tier model selector, reasoning effort, optional voice input, and charts based on the current project.
- **Prepare handoff**: deterministically picks the earliest incomplete task (or the task opened in the drawer), supports `Friendly`, `Direct`, and `Check in` tones, validates a single plain-text question ending in `?` (max 240 characters, exact task title once, no HTML, links, or em/en dashes), and offers `Copy draft` and optional browser speech playback.
- **Capture**: extracts up to 8 proposed structured tasks from natural-language notes (with optional browser dictation) for checkbox review before applying.
- **Scan image**: accepts a PNG, JPEG, or WebP upload up to 4 MB and sends inline multimodal input to extract proposed tasks. Reports `Unavailable` without a live key.
- **Brief**: pairs deterministic server metrics with a concise readiness headline, risks, workload note, and next actions.
- **Rebalance**: inspects open-task skew across members and proposes at most one single-task reassignment when uneven.
- **Suggest steps**: inside the Task details drawer, drafts 3 to 5 plain checklist items for confirmation before saving.

Copy `.env.example` to `.env` to configure `GEMINI_API_KEY`, `GEMINI_MODEL`, or `GOOGLE_CLIENT_ID`. Never commit `.env` or share secrets in browser code or logs.

## Persistence, sync, and limits

State is saved atomically to `.local/board.json`, `.local/users.json`, and `.local/sessions.json` (`0o600` permissions on auth/env files) via temporary file rename, protected by a single-writer `.local/.board.lock` file. Multiple tabs receive live updates and presence counts over Server-Sent Events (`/api/events`). Every mutation includes the prior `revision`; stale edits return HTTP `409` with the latest snapshot while preserving open modal or drawer input.

This server binds strictly to loopback (`127.0.0.1`). It does not provide public HTTPS hosting, password-reset email delivery, or cross-machine replication. Do not expose it publicly without TLS, an external reverse proxy, and hardened session transport.

## Bundled third-party assets

See `public/vendor/LICENSES.txt` for exact versions and licenses of the offline bundles (`three`, `gsap`, `@fontsource-variable/archivo`, `@fontsource-variable/plus-jakarta-sans`, and `@fontsource/ibm-plex-mono`). The living background canvas, kinetic hero chamber canvas, animated vault lock dial, dotted sync globe, animated delay/rework line graph, staggered text, live cursor presence text, neon-tube reveal, particle-text footer, Arclight-inspired home screen layout, and AI side-chat UI blocks are original zero-dependency offline ES modules written for this project (no React Bits Pro license or shadcn registry files are bundled).

Official Google reference: https://ai.google.dev/gemini-api/docs/interactions
