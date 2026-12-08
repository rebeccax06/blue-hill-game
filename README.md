# Who Gets the Street?

In this game, students decide how to share limited street space on Boston’s Blue Hill Avenue. They pick a design, interview residents and experts, respond to public pressure, recommend a final package, and see a simulated five-year outcome.

## Run locally

Use Node.js 22.13 or newer, which includes SQLite with FTS5. From the repo root, run

```sh
npm ci
npm run dev
```

Open the URL printed in the terminal, normally http://localhost:3000. If that port is busy, the server tries the next 19 ports. Setting `PORT` turns this off and uses exactly that port.

The repo includes the finished maps, models, comment index, and research index, so the game runs without Python or any API key. Without a key, characters share prerecorded introductions and say so.

## Configure

Copy the example settings and fill in the ones you need, then restart the server.

```sh
cp .env.example .env
```

| Setting                                         | Purpose                                                                                                                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CLAUDE_API_KEY`                                | Turns on live interviews, synthesis, review, and endings through the [Claude Messages API](https://platform.claude.com/docs/en/api/messages/create). `ANTHROPIC_API_KEY` also works. The street panel shows **Claude dialogue connected**. |
| `CLAUDE_MODEL`                                  | Defaults to `claude-sonnet-4-6`.                                                                                                                                                                                                           |
| `ELEVENLABS_API_KEY`                            | Turns on **Read aloud**. Needs Text to Speech access. `ELEVEN_LABS_API_KEY` also works. Optional `ELEVENLABS_VOICE_ID` and `ELEVENLABS_MODEL` (default `eleven_multilingual_v2`).                                                          |
| `DATABASE_URL`                                  | Supabase PostgreSQL connection for survey responses and admin settings. Without it, both are saved to private local files.                                                                                                                 |
| `ADMIN_PASSWORD`                                | Password for `/admin`, at least 12 characters. When it is unset, local development on 127.0.0.1 accepts any password.                                                                                                                      |
| `RESPONSE_DATA_DIR`, `COLLECTION_SETTINGS_PATH` | Where file storage keeps responses (default `data/responses/`) and the collection switch (default `data/collection-settings.json`). Use a persistent disk when hosting without a database.                                                 |
| `SURVEY_CONFIG_PATH`                            | Alternative to `data/surveys.json`.                                                                                                                                                                                                        |
| `PORT`, `HOST`                                  | Server address. `HOST` defaults to 127.0.0.1 locally and 0.0.0.0 on Render.                                                                                                                                                                |
| `PUBLIC_ORIGIN`                                 | The game’s exact origin when using a custom domain. Render’s own URL is allowed automatically.                                                                                                                                             |
| `NODE_EXTRA_CA_CERTS`                           | Path to Supabase’s CA certificate, if your environment needs it for verified TLS.                                                                                                                                                          |

All keys stay on the server and are never sent to the browser.

## How characters answer

Each interview allows one question and one optional follow-up. Application code, not the model, controls the game’s stages.

**Residents** answer in character from `data/specification.txt`, the selected block’s proposal notes, and up to four related community comments from `public/comment-index.json`. Comments are chosen by matching the character’s topics and the words in the question. They come from Reddit and from the public Q&A at two September 2026 meetings. Claude is told to treat them as unverified public opinion, and fictional characters are never presented as the real commenters.

**Experts** search the research index in `data/papers.sqlite` for each question:

1. The search combines meaning, using a bundled embedding model, with keyword matches. It keeps up to four passages above a relevance threshold, at most two from one source. A follow-up can reuse the passage cited in the previous answer.
2. Claude receives the passages split into numbered excerpts. Each claim it cites names a passage and an excerpt number, so every citation is verbatim.
3. The game checks every citation. If a check fails, Claude gets one retry. If that fails too, or nothing relevant was found, the expert gives a general answer without study claims, and the game adds a note that it couldn’t find a passage to cite.
4. Each citation links to the passage with the cited words highlighted.

The index has two kinds of source. Studies are cited like “Freemark et al., 2025, PDF p. 56”. The officials’ presentations from the two meetings are cited like “Sept 30, 2026 town hall notes, para. 17”. Experts must attribute meeting claims to the speaker and present them as stated plans, not findings.

## Update the sources

The source files live in two git-ignored folders: research PDFs in `UROP Papers/`, and the proposal PDFs, Reddit workbook, and meeting notes (`.docx`) in `info/`. Rebuilding needs Python 3.

**Research index.** Put text-based PDFs in `UROP Papers/`, then run

```sh
python3 -m pip install pymupdf
npm run papers:import
```

Scanned PDFs need OCR first. The import also adds the officials’ presentations from the meeting notes listed in `scripts/meeting_notes.py`. Unchanged sources keep their citation links. A running server picks up the new index on its next search. Commit the updated `data/papers.sqlite` when you deploy.

**Community comments.** Run `python3 scripts/build-comment-index.py`, which uses only the standard library. It reads `info/Reddit comments BHA.xlsx` and the public Q&A from the meeting notes. The note-takers’ own commentary is left out. Topic tags are keyword suggestions, not verified coding. `python3 scripts/export-comment-csv.py` writes the tags to `outputs/community-comment-classification.csv` for review.

**Block explorer and 3D models.** See [Build the block explorer](#3-build-the-block-explorer) below.

## Voice

Expand **Voice** and turn it on to show **Start microphone** and **Read aloud**. Read aloud needs `ELEVENLABS_API_KEY`. Narration text is sent to ElevenLabs, and up to 20 clips are cached in server memory. The microphone uses the browser’s own speech recognition, which needs a supporting browser, microphone permission, and localhost or HTTPS. The game does not record or store audio.

## Collect survey responses

Open `/admin` on the game’s URL and sign in. Use **Save player data** to turn collection on or off; turning it off stops future saves and keeps existing records. Use **Survey questions** to edit the pre-game and post-game surveys. Saving creates a new survey version. Reload open game tabs after editing. The defaults are in `data/surveys.json`.

When collection is on, the game saves survey answers and the full play record: choices, interview transcripts, reflections, the generated text, and field notes. Records are sent when a survey is completed and at the end of the game. Without `DATABASE_URL`, they are saved privately in `data/responses/`. No public endpoint reads them.

### Supabase setup

1. Create a Supabase project. In its SQL Editor, run the files in `supabase/migrations/` in order: `001_game_responses.sql`, `002_game_settings.sql`, and `003_survey_questions.sql`. Collection starts off.
2. Open **Connect → Session pooler** and copy the URI. Replace the password placeholder, URL-encoding special characters. Set it as `DATABASE_URL` with `sslmode=verify-full`. Never turn off certificate verification.
3. Set `ADMIN_PASSWORD`, restart or redeploy, and turn on collection at `/admin`. Submit a test survey and check **Table Editor → game_responses**.

When a database is configured, failed saves never fall back to files. The player’s answers stay in the browser so they can retry. See the [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).

### Troubleshooting saves

Server logs report `Survey save failed` with a diagnostic code, without connection strings or player text.

- `DB_AUTH`: check the database password and pooler username in `DATABASE_URL`.
- `DB_TLS`: configure the Supabase CA certificate with `NODE_EXTRA_CA_CERTS`.
- `DB_SCHEMA`: run the migrations in the same project as `DATABASE_URL`.
- `DB_PERMISSION`: check that the database role can insert and update `game_responses`.
- `DB_CONNECTION`, `DB_CONFIG`: check the pooler host, port, database name, and that the project is running.
- `FILE_STORAGE`: check write access and disk space for file storage.

## Data and privacy

Progress and notes are saved in the browser’s local storage. With a Claude key, the server sends Claude the question, the selected block, related comment or research excerpts, and game context. The ending receives only the final package. Nothing is submitted to the City of Boston or the MBTA. Remove the optional Google Fonts stylesheet for a fully offline presentation.

## Test

```sh
npm test
```

The browser checks need Chrome. Set `CHROME_PATH` if it is installed somewhere unusual. Screenshots go to the system temporary folder.

- `node scripts/qa-neighborhood.mjs`: all 20 3D block models, cameras, highlights, and mobile layouts.
- `node scripts/qa-game-3d.mjs`: in-game block views, interviews, commitments, and outcomes.
- `node scripts/qa-explorer.mjs`: a longer play-through.
- `node scripts/qa-admin.mjs`: admin sign-in, collection controls, and survey editing.
- `node scripts/qa-collection.mjs`: response saving, retries, and collection settings.

Format with `npm run format`. Python scripts use [Black](https://black.readthedocs.io/): `uvx black scripts/`.

## Recreate it for another town

### 1. Turn a local proposal into a decision

Gather a dated proposal, block drawings, and accounts from people who use the street. Find a tradeoff in those sources. For example, where a bus lane would take curb space near shops, a rider can explain what faster service would mean and a shopkeeper can explain how deliveries work.

Use [the game specification](data/specification.txt) as your writing template. Give each of three approaches a credible benefit and cost. Write fictional residents who experience those costs differently, experts who can explain the evidence, one public-pressure event per starting option, and one plausible five-year outcome per final option. Label the people, events, and futures as simulated. Use the town’s drawings to show what it actually proposed.

### 2. Put the scenario into the game

Edit [public/content.json](public/content.json) alongside the specification. The browser reads the JSON, and the server uses the specification for live narration. Keep the existing fields, the A/B/C option IDs, the 13 priority positions, and amendment IDs 1–13. Keep each amendment’s meaning consistent in the illustrations, block features, and offline ending code.

### 3. Build the block explorer

The build scripts read your town’s block plans and renderings from `info/`.

1. Adapt `scripts/build-explorer.py` to the PDF filenames, page layout, source dates, and rendering locations. It reads six notes per block in order: traffic, parking, turns and crossings, walking and biking, bus stops, and trees. Match that order or update the topic references in `public/block-play.js`.
2. Adapt `scripts/build-plan-assets.py` to where the drawing sits on the page and the colors in its legend. It creates the plan images and highlight layers.
3. For 3D, point `scripts/fetch-neighborhood.py` and `scripts/compact-neighborhood.py` at local street and building layers. Update the corridor bounds, coordinate system, and field names. Update the corridor name, curb positions, and landmarks in `scripts/build-neighborhood-context.py`.
4. Replace the custom block 12 geometry in `scripts/build-street-model.py` and its platform crop in `scripts/build-platform-mask.py`, or use the ordinary block treatment throughout.

Run the adapted scripts in a Python 3 virtual environment.

```sh
python3 -m pip install pymupdf pillow numpy scipy shapely
python3 scripts/build-explorer.py
python3 scripts/fetch-neighborhood.py
```

**Line up the town map with each drawing.** The model builder places streets and buildings using intersections that appear in both the drawing and the street map. Each block in [registration.json](data/neighborhood/registration.json) lists them as `["cross street", x, y]`, in order along the corridor. Here x and y are pixels from the left and top of the block’s drawing, `public/explorer/assets/section-NN-original.webp`. For example, block 3 records Almont Street as `["Almont", 665, 415]`.

First build the models once:

```sh
python3 scripts/build-platform-mask.py  # only if keeping a custom platform highlight
python3 scripts/build-street-model.py
```

Then ask an AI coding agent, such as Cursor’s, to fill in the intersections. Start from this prompt:

> For each block in `data/neighborhood/registration.json`, find at least two cross streets that meet the corridor in `public/explorer/assets/section-NN-original.webp`, ideally near opposite ends of the drawing. Record where each cross street’s centerline meets the corridor’s centerline, in drawing pixels, as `["ST_NAME", x, y]` in order along the corridor. Copy each name exactly from `ST_NAME` in `data/neighborhood/streets.json`. If a street meets the corridor twice, use `:N` or `:S` and check the cutoffs in `intersection()` in `scripts/build-neighborhood-context.py`. After each block, run `python3 scripts/build-neighborhood-context.py NN` and open `/tmp/bha-registration-NN.png`. Red dots are your intersections and blue shapes are the GIS building footprints. Adjust the points until the footprints sit on the buildings in the drawing, then tell me which blocks still look off.

Check the overlays yourself before moving on. An agent can misread a street label or place a point at the curb instead of the centerline. A small offset makes every building in the block land in the wrong place.

To place a point by hand, open the drawing in GIMP, set the units to pixels, and hover over the intersection. The two numbers at the lower left are x and y. See [GIMP pointer coordinates](https://docs.gimp.org/3.2/en/gimp-image-window.html).

When every block lines up, run `python3 scripts/build-street-model.py` again. Open the explorer and compare each block with its source page. A named intersection should line up across the drawing, the feature highlight, and the model. The models are approximate visualizations, not CAD.

### 4. Connect the evidence and update the screens

- **Interviews.** Put your comment workbook and meeting notes in `info/`. Adapt the filename, columns, and topic rules in `scripts/build-comment-index.py`, and list your meetings in `scripts/meeting_notes.py`. Map topics to your character names. For expert sources, add PDFs to `UROP Papers/`. Then rebuild both indexes as described in [Update the sources](#update-the-sources).
- **Map and illustrations.** In `public/`, update the corridor labels in `corridor-map.js`, the per-block street layouts in `section-illustration.js`, and the A/B/C drawings in `art.js`. Set a default block in `app.js` and `explorer.js`; both currently open block 12.
- **Feature actions and wording.** In `public/block-play.js`, connect each feature to a local question, resident name, and amendment ID. Update the custom highlight in `public/plan-viewer.js`. Search `public/` and `server.mjs` for old place names, agency names, dates, and block counts, including the welcome screen and offline ending.

### 5. Play one complete round

Update the Boston-specific expectations in `tests/` to match your sources, then run `npm test`. Restart the server and start a fresh game. Pick a block, open its source drawing, interview someone about a feature, and switch designs before confirming. Check that the pressure event follows the **starting** design and that the ending reflects the **final** design, amendments, and block.
