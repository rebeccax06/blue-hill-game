# Blue Hill Avenue: Who Gets the Street?

An interactive implementation of the Bluehill Avenue game.

## Run locally

Requires Node.js 22.13 or later with built-in SQLite and FTS5.

```sh
npm install
npm run dev
```

Open the URL printed in your terminal (normally **http://localhost:3000**). If the port is occupied, the server automatically tries the next available port, up to 20 ports. You can set the starting port with `PORT=3001 npm run dev`.

## Enable AI dialogue

Copy the example configuration and add your own API key:

```sh
cp .env.example .env
```

Edit `.env`:

```dotenv
CLAUDE_API_KEY=your-key-here
CLAUDE_MODEL=claude-sonnet-4-6
PORT=3000
```

Restart the server. The street panel will say **Claude dialogue connected**. The key stays on the server; never put it in a browser file. The implementation uses the [Claude Messages API](https://platform.claude.com/docs/en/api/messages/create). The model is configurable with CLAUDE_MODEL. ANTHROPIC_API_KEY is also accepted.

Without a key, the game runs in **offline preview mode**. Characters explicitly share prerecorded introductions rather than claiming to generate answers. Synthesis and outcomes are assembled from the source and actual recorded choices. Live API calls were not tested without a configured key.

### Papers for expert interviews

The original PDFs live in `UROP Papers/`. The searchable SQLite database, `data/papers.sqlite`, contains their extracted text, filename, and PDF page numbers. Each live expert question runs a full-text search and sends up to four passages to Claude. A follow-up can revisit the previous source. Each study citation opens a passage with the supporting words highlighted. Research in other cities can inform discussion, but a block-specific forecast requires local evidence.

To add or replace a paper, put its text-based PDF in `UROP Papers/` and run `npm run papers:import`. The importer uses Python 3, PyMuPDF (`python3 -m pip install pymupdf`), and SQLite with FTS5. Scanned PDFs need OCR first. The game can run directly from the included database, without Python or an embeddings service. Include the updated database in your deployment. Re-imports reuse unchanged papers and preserve earlier citation links. The two Word files are meeting notes and are outside the research index.

## Text and voice

Expand **Voice**, then turn its switch on to reveal **Start microphone** and **Read aloud**. Turning it off stops listening and playback. Start the microphone to dictate into the current answer or say “choose option A”, B, or C when design cards are visible. Review and confirm or send manually; text remains editable.

Choose a paragraph from the narration menu or press its ▶ button to start there. Narration continues through the following paragraphs. Pause/resume stays beside Read aloud while a clip is playing. Expand **Playback options** for paragraph selection, 0.75×–2× speed, and a position slider.

Read aloud uses ElevenLabs through the local server. Set `ELEVENLABS_API_KEY` in `.env` (`ELEVEN_LABS_API_KEY` is also accepted), then restart the server. Optional `ELEVENLABS_VOICE_ID` selects a voice. `ELEVENLABS_MODEL` defaults to `eleven_multilingual_v2`. The API key needs Text to Speech access. Narration text is sent to ElevenLabs; up to 20 generated clips are cached in server memory to avoid repeated charges. The key stays on the server.

Microphone input uses browser speech recognition without a paid transcription API. It requires a supporting browser, microphone permission, and localhost or HTTPS. The app does not record or store audio; dictated text becomes part of saved answers. Unsupported browsers retain typing and ElevenLabs playback. Real microphone and speaker behavior needs manual testing on the target devices.

## Section explorer

Choose **Explore the avenue** on the welcome screen or in the header. Select any of the 20 numbered blocks on the clickable corridor diagram, or search by street/landmark. The explorer opens at section 12, Harvard Street to Vesta Road / Happy Supermarket. Click model features or use Overview, Street level, and Top view cameras.

Explore all 20 blocks in 3D, highlight proposal features, and compare with Street sketch, Clear plan, or Aerial context. Drag to orbit and scroll or pinch to zoom. The 3D models combine proposal drawings with Boston GIS buildings; alignment and visual details are approximate. Use Clear plan or Aerial context for the original design geometry.

The complete embedded drawings are extracted directly from the September 2026 PDF, including areas covered by slide legends. The clear view reduces faded aerial detail and emphasizes original linework; it preserves the drawing geometry. Color matching is a visual aid, not semantic reconstruction: green combines bike space, trees, and added parking, and yellow combines platforms and daylighting. The original drawing, full source slide with its legend, and related existing/proposed renderings remain available alongside.

All rendered assets and metadata are included in `public/explorer/`. The Three.js runtime is installed with `npm install` and served locally from a small explicit module allowlist; no CDN or external model service is needed. To regenerate after replacing the source PDFs in `info/`, run `python3 scripts/build-explorer.py` with PyMuPDF, Pillow, and NumPy installed. This also runs `scripts/build-plan-assets.py` to recover the complete drawings and create high-contrast plans and source-color highlight masks. Run `python3 scripts/build-street-model.py` (also requires SciPy and Shapely) to regenerate all 20 models from the source-color masks. Colored boundaries are traced and simplified within 1.5 source pixels. Existing context comes from the [City of Boston building layer](https://gis.bostonplans.org/hosting/rest/services/Boston_Buildings/FeatureServer/9) and [Boston street segments](https://gisportal.boston.gov/arcgis/rest/services/Infrastructure/OpenData/MapServer/8). The available `BLDG_HGT_2010` field is converted from feet to meters; it is historical context and may differ from present buildings. Offline snapshots and the editable image/GIS intersection controls live in `data/neighborhood/`. Refresh with `python3 scripts/fetch-neighborhood.py`, then regenerate all models. `scripts/build-neighborhood-context.py` adds the GIS context after the proposal tracing pass. The visualization is not a CAD model.

## Included

- The three defensible base options, thirteen starting priorities, eight residents, six optional experts, and thirteen authorized amendments from the source document.
- Responsive, original SVG street illustrations with perspective views, labeled callouts, proportional street-space strips, lane explanations, and selected physical amendment markers. Both major-redesign illustrations retain bike space; C visibly allocates more room to parking and loading, while B has more bike and public space. T
- Illustrated characters, player-authored questions, AI responses grounded in the specification, and one optional follow-up per consultation.
- Three distinct resident interviews, zero to three experts, initial-option-specific public pressure, personalized synthesis, final recommendation, sequential benefit/cost questions, and mandatory review of proposed changes before implementation.
- An animated before/after street reveal at Five Years Later, with replay, a manual slider, and reduced-motion support in perspective view.
- Balanced five-year outcomes based on the frozen final package, followed by four sequential feedback prompts. No scores, winning option, votes, or persuasion meters.
- Browser-local progress, a field notebook, downloadable notes, and an explicit restart confirmation.

The interface makes selections through buttons rather than requiring conversational parsing of policy names. During mitigation review, the player explicitly chooses whether to revise the package; suggested amendments are never automatically added. AI generation controls prose, while application logic controls stage transitions and completion gates.

## Focused game layout

Interviews, expert selection, priorities, pressure, reflections, and follow-up questions put the current task first, with the map available under **View your block & proposal**. Initial design comparison, resident selection, and final recommendation keep the map beside the task. The five-year outcome and final reflection keep the simulated before/after street visible beside the question on desktop and above it on mobile; the actual block proposal remains available for comparison. Feature cards show a one-sentence summary, with the full source note under **Proposal details**. Resident actions appear only when they can start an eligible interview or draft a question for the current resident. Commitment controls appear only during recommendation editing; selected commitments can still be reviewed afterward.

## Interactive in-game block views

All 20 blocks use their own 3D neighborhood model during play. The selected block stays visible during design selection, resident selection, and recommendation editing, and remains available under **View your block & proposal** during focused tasks. Each block has its own proposal notes, feature highlights, and drafted interview questions. Block 12 retains its detailed Happy Supermarket access and Vesta Road platform guide. Clear plan and aerial context remain available beside the 3D controls. The five-year outcome includes an expandable 3D comparison with the frozen final block’s actual proposal; the before/after policy illustration remains explicitly simulated.

During resident selection, feature cards can open an eligible interview with a drafted question. During an interview, the current resident’s feature button drafts a question for review before sending. During the final recommendation, feature cards add or remove authorized commitments, with the same two-amendment cap and confirmation step. Selected commitments remain visible beside the drawing without altering its source geometry. The same feature actions and two-amendment cap apply to every block.

## Community sources and block focus

The block chosen in the explorer stays alongside the game with its exact proposal plan and topic details. It grounds AI conversations and is saved in the final package and field notes. You can change the focus before confirming a recommendation; afterward the focus stays fixed. A/B/C remain simulated policy approaches rather than alternate source engineering plans.

`public/comment-index.json` indexes all 232 supplied Reddit comments, including original workbook rows, thread titles, source IDs, authors, dates, reply references, and suggested topics based on the workbook codebook. Rebuild with `python3 scripts/build-comment-index.py`. Topic matching is heuristic, not verified qualitative coding. Each character shows related themes and a searchable source panel. AI dialogue receives up to four relevant comments as unverified public opinion, alongside canonical block facts. Fictional residents are never presented as the real commenters. Reddit comments are not a representative survey.

## Data and privacy

Progress and notes are saved in this browser's local storage. AI mode sends the question, selected block, relevant indexed comment excerpts, and game context through the local server to Claude. Ending generation receives only the final package, so interview choices and reflections do not determine outcomes. When `collectionEnabled` is on, survey completion saves the research record described below to the configured backend storage. When off, no research record is stored. There is no submission to Boston or the MBTA. The optional Google Fonts stylesheet can be removed for a fully local offline presentation; system font fallbacks are provided.

## Validation

```sh
npm test
```

Tests cover completion gates, unresolved follow-ups, the two-amendment cap, frozen-package snapshots, content completeness, visual variations, static/API routes, and transparent offline behavior. The section explorer was also checked in headless Chrome at desktop and mobile widths. Run `node scripts/qa-neighborhood.mjs` for all 20 full 3D models, cameras, highlighting, source comparison, and mobile checks. `node scripts/qa-game-3d.mjs` checks the in-game views for all blocks, interviews, commitments, frozen outcomes, and mobile layouts. `node scripts/qa-admin.mjs` checks admin login, live collection controls, persistence, and mobile layout. `node scripts/qa-collection.mjs` checks transcript submission, retries, collection controls, and question-free collection using temporary local storage. `node scripts/qa-explorer.mjs` covers the longer game journey; set `CHROME_PATH` if Chrome is installed elsewhere. Screenshots are saved in your system temporary directory.

Source text: `data/specification.txt`. Browser content: `public/content.json`. Original Word file is not required at runtime.

## Surveys and response storage

Use **`/admin`** on your game’s URL to turn collection on or off. Sign in, change **Save player data**, and click **Save collection setting**. Supabase stores the setting across deployments; changes take effect for future saves without editing JSON or redeploying. Turning collection off does not delete existing records.

One-time setup: run `supabase/migrations/002_game_settings.sql` in Supabase’s SQL Editor and set `ADMIN_PASSWORD` (at least 12 characters) in Render’s environment, then deploy the admin-page code. The migration starts collection off. Local development on `127.0.0.1` accepts any password when `ADMIN_PASSWORD` is unset. Sessions use an eight-hour signed, HttpOnly, SameSite cookie, with secure cookies over HTTPS and rate-limited password attempts.

Open **Survey questions** in `/admin`, then select **Pre-game** or **Post-game** to edit prompts, choose answer types, add or remove questions, and control whether that survey appears. **Save questions** applies both tabs together and creates a new survey version. Reload existing game tabs after edits.

The post-game survey can ask players to rate how well each person they interviewed or consulted addressed each of their starting priorities. The **Post-game** tab controls these 1–10 ratings.

For Supabase, run `supabase/migrations/003_survey_questions.sql` after migration 002 to enable editing. The editor starts from **`data/surveys.json`** and saves an override to Supabase or to a private `survey-questions.json` next to the local collection settings file.

- `collectionEnabled`: the initial collection default until an admin setting exists. The `/admin` switch then overrides this value for survey answers and the full game record, including text transcripts, follow-ups, reflections, and field notes. Surveys and local play can still run with storage off.
- `pre.enabled` / `post.enabled`: independently show or skip surveys before play and after the five-year outcome.
- `questions`: ordered questions with a unique stable `id`, `label`, and `type` (`rating` for integer 1–10, or `text`). Default: no pre-game questions; only enjoyment 1–10 afterward.

Without `DATABASE_URL`, records are saved privately in `data/responses/` (gitignored). Use a persistent disk and set `RESPONSE_DATA_DIR` when deploying with file storage; ephemeral hosting will lose files on redeploy. There is no public endpoint to read responses; inspect/export files on the server or use your database tools.

Stored fields: random session ID, survey version and question labels, survey answers, server timestamp, initial/final option, final amendment IDs, starting priority IDs, consulted character/expert names, and final block ID. The `game` JSON also contains `transcripts` (each character’s introduction, the player’s question, reply, and optional follow-up), pressure response/reason, reflection, benefit/cost answers, generated synthesis/review/outcome, and field notes. No separate transcript switch is needed. Collection-on notices appear before play and in the survey. Audio, API keys, source plans, and arbitrary browser state are not stored; typed or dictated text may include whatever participants enter.

Pre-game answers are saved when the pre-survey is completed; an empty or disabled pre-survey skips storage so it cannot block starting the game. The post-game record is saved at completion even when post-survey questions are disabled, not on every message. The full played record is saved with the post-game phase; abandoned games are not automatically uploaded. The browser rechecks the collection switch before uploading, and the server checks it again before storage. Setting collection off stops future research writes and does not delete previously collected data. Anonymous sessions persist on that browser until a new game is started. Submission failures retain the local record for retry.

The existing `game` JSONB column stores transcript data. The separate `game_settings` table stores the organizer’s collection switch. Records are capped at 1 MiB per submission, with bounded text/array fields; oversized records are rejected rather than silently truncated. One upsert per session/phase makes retries replace the same record, and the PostgreSQL connection pool is capped at five connections per backend process. For large studies, monitor database size, page through exports, and archive old records as needed. Capacity depends on average transcript size, query patterns, database storage, and compute; no production load benchmark has been run.

### Supabase (recommended hosted storage)

1. Create a Supabase project and run `supabase/migrations/001_game_responses.sql` in its SQL Editor.
2. Open **Connect → Session pooler** and copy the PostgreSQL URI. Replace its password placeholder with your database password (URL-encode special characters). Set it as `DATABASE_URL` in the backend `.env` or hosting environment. Use `sslmode=verify-full` for TLS with certificate verification; if your environment needs Supabase's CA certificate, configure `NODE_EXTRA_CA_CERTS` with that certificate's path. Never disable certificate verification.
3. Restart the Node server. Submit a survey and check **Table Editor → game_responses**.

With a database configured, write failures never silently fall back to files; the player can retry. Pre/post answers share the anonymous `session_id`; the primary key makes retries update the existing phase record. Survey responses and game choices are stored in JSONB columns for flexible questions and SQL analysis. RLS is enabled and browser roles have no table access. Use the trusted database credentials only on the backend. Existing local response files are not migrated automatically.

For local testing without `DATABASE_URL`, the admin setting is saved in private, gitignored `data/collection-settings.json` (or `COLLECTION_SETTINGS_PATH`). This file may be lost on hosted redeployments; use Supabase for persistent hosted controls. If settings cannot be read during a database outage, the game remains readable and completed answers are retained for retry rather than silently dropped.

Official connection guidance: https://supabase.com/docs/guides/database/connecting-to-postgres


### Troubleshooting response saves

Save failures retain local answers for retry. Render logs report `Survey save failed` with safe diagnostic codes, without connection strings or player text:

- `DB_AUTH`: check the database password and pooler username in `DATABASE_URL`.
- `DB_TLS`: configure the Supabase CA certificate; keep certificate verification enabled.
- `DB_SCHEMA`: run the table migration in the same Supabase project used by `DATABASE_URL`.
- `DB_PERMISSION`: check that the backend database role can insert/update `game_responses`.
- `DB_CONNECTION` / `DB_CONFIG`: check the pooler hostname, port, database name, and project availability.
- `FILE_STORAGE`: check write access or disk space for local file storage.

Validation failures are shown directly in the browser, including stale survey versions. If using a custom domain, set `PUBLIC_ORIGIN` to the game’s exact origin; Render’s normal URL is allowed via `RENDER_EXTERNAL_URL`.
