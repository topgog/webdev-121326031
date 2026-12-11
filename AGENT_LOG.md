# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

<!-- Copy this block for each session:

## YYYY-MM-DD · <short title>
- Goal: connect the agent to my MCP server and see whether it chooses a tool by its description
- Delegated: - Delegated: explanations of each step, a second tool idea (search_lectures), and the complete file for each step; I typed some of it and pasted the rest into server.js; the assistant had no access to my repository
- Checkpoints:
- Went wrong: "Usage limit reached for gemini-3.8-flash" stopped the agent twice; the experiment with a vague description was not run
- Changed by hand:

-->

## 2026-11-01  server.js, steps 2 to 8
- Goal: understand the MCP protocol and build mcp-server/server.js step by step
- Delegated: explanations of each step, a second tool idea (search_lectures), and the complete file for each step; the assistant had no access to my repository and I applied its code to server.js myself
- Checkpoints: node mcp-server/check.mjs after every step (3/8, 8/12, 9/12, 12/12), an echo test for each message, one recorded session in README.md
- Went wrong: after step 4 the check still said 3/8, because I had put the tools/list block inside the if for notifications/initialized, so it never ran; the assistant pointed at the nesting
- Changed by hand: README.md (session transcript, start command, experiment), AGENT_LOG.md, USAGE.md and package.json

## 2026-11-02 · Gemini CLI: first check
- Goal: check that the agent starts and can read the repository
- Delegated: one question only (what AGENTS.md is for); the agent changed no file
- Checkpoints: compared the answer with AGENTS.md
- Went wrong: the first answer took about a minute and later questions took several minutes or hung
- Changed by hand: nothing

## 2026-11-02 · Gemini CLI: connect to my server and description experiment
- Goal: connect the agent to my MCP server and see whether it chooses a tool by its description
- Delegated: question and answer; Gemini called find_lecture on its own after I allowed it once; the agent changed no file
- Checkpoints: /mcp to check the connection, "Allow once" for the tool call, /stats for the tokens
- Went wrong: "Usage limit reached for gemini-3.8-flash" stopped the agent twice; the experiment with a vague description was not run
- Changed by hand: nothing in this session

## 2026-11-19 · Slice 1 (sign-in and list of labs), built by Claude
- Goal: build slice 1 from SPEC.md (AC-9, AC-10, AC-11), because Gemini CLI kept failing
- Delegated: the plan and all the code (migration, layers, screens, tests), written by Claude (a chat assistant, not Gemini CLI); it had no access to my repository, I got the files as a zip and unpacked them; it also chose and installed express, which is on the "always ask before" list, and I allowed it by handing it the whole step; the first draft of the "Spec vs result" note is also from Claude
- Checkpoints: I approved the plan before the code; npm test (39 of 39), node checks/ex2.mjs (32/32), and I checked AC-9, AC-10 and AC-11 by hand in the browser, deleting a row from labs with sqlite3
- Went wrong: Gemini CLI failed with "fetch failed sending request" and never reached a plan; Claude's own tests caught a bug in its password check (a damaged hash would have accepted any password), fixed before I got the files
- Changed by hand: I wrote the "Spec vs result" note into SPEC.md and added a line to Constraints; nothing in the code

## 2026-12-01 · Slice 2: book and cancel a workstation
- Goal: build the feature from the Slice 2 criteria (AC-2 to AC-6 and AC-12 to AC-14): migration, service rules, endpoints, authorization and a screen, with tests
- Autonomy: the agent works alone inside one step of the approved plan; it may not edit a migration that already ran, change an authentication or authorization rule, add or remove a dependency, or push, without asking me first
- Checkpoints: I read and approve the written plan before any code; I read the diff before every commit; npm test has to pass before the next step starts; the agent stops and asks for everything on the "Always ask before" list in AGENTS.md

- Permission check: Gemini CLI asked before running "npm install dayjs"; I refused, and git status showed that package.json did not change
- Plan (written by Claude, because Gemini stopped with "Usage limit reached for gemini-3.8-flash" before it wrote one):

PLAN: Slice 2, book and cancel a workstation (AC-2..AC-6, AC-12..AC-14)

Migration: migrations/002_bookings.sql
  bookings(id, user_id -> users, workstation_id -> workstations, day TEXT 'YYYY-MM-DD', block INTEGER CHECK 1..6, created_at)
  UNIQUE(workstation_id, day, block); index on (user_id, day). Both foreign keys ON DELETE CASCADE.

Endpoints (all JSON, all need a session)
  POST   /api/bookings      body {workstationId, day, block}
         201 created | 401 signed out | 404 no such workstation | 409 slot taken (names the workstation) or 4th upcoming booking | 422 past day, block outside 1-6, malformed body
  DELETE /api/bookings/:id
         204 cancelled | 401 signed out | 403 booking belongs to someone else | 404 no such booking
  GET    /api/bookings      the signed-in student's upcoming bookings: 200 | 401 (needed by the "My bookings" screen, AC-2 and AC-5)
  GET    /api/workstations  id, name and lab name of every workstation: 200 | 401 (read-only helper for the booking form; AC-1's free-slot view is NOT in this slice)

Service: src/services/bookings.js (all rules here, routes only translate codes to statuses)
  book(user, {workstationId, day, block}): requireUser -> validate input (422) -> workstation must exist (404) -> student has fewer than 3 upcoming bookings (409) -> insert; a taken slot is a 409 that names the workstation.
  cancel(user, id): requireUser -> booking must exist (404) -> booking.user_id must equal user.id (403) -> delete.
  listMine(user): requireUser -> upcoming bookings of that user.
  "Today" is the date in Europe/Sofia, taken from the injected clock, so tests can fake it. Today and later count as upcoming.
Authorization: 401 comes from the existing requireUser; 403 is the ownership check in cancel(). Only the owner may cancel (staff override is not in the criteria, so not built).
Race safety: the data layer inserts inside one transaction (BEGIN IMMEDIATE): count the student's upcoming rows, then INSERT ... ON CONFLICT DO NOTHING. The UNIQUE constraint, not a prior SELECT, decides who wins when two requests want the same slot.

Data layer: src/data/bookings.js, src/data/workstations.js (all SQL), wired in src/data/index.js.
Routes: src/routes/bookings.js, src/routes/workstations.js; src/routes/errors.js gets not_found 404, forbidden 403, slot_taken 409, limit_reached 409; src/app.js mounts them.

UI: src/web/pages/bookings.html + src/web/assets/bookings.js, page route /bookings (302 to /login when signed out), link from /labs.
  Loading: skeleton cards. Empty: "no upcoming bookings" with what to do next. Error: a readable sentence and a retry button. Success: a status message after booking or cancelling, no reload; a 409 shows the server's sentence naming the workstation.

Tests (titles contain the id)
  test/bookings.service.test.js: AC-2 books and sees it in the list; AC-3 same slot twice = slot_taken, row count unchanged; AC-4 4th upcoming = limit_reached, still 3 rows; AC-5 cancel removes it and the block can be booked by another; AC-6 other user's cancel = forbidden, row stays; AC-12 signed-out book/cancel/list = unauthenticated, no row; AC-13 past day, block 0 and 7, malformed day = invalid_input, no row; AC-14 unknown workstation and unknown booking = not_found. Extra rule tests: today is allowed, a cancelled or past booking does not count toward the limit.
  test/bookings.api.test.js: the same ids through HTTP with the status codes above, plus two simultaneous POSTs for one slot = exactly one 201 and one 409 (AC-3).

Steps, one commit each
  1. migration 002 + data layer + data tests
  2. service book() + tests AC-2, AC-3, AC-4, AC-12, AC-13, AC-14
  3. service cancel() and listMine() + tests AC-5, AC-6, AC-12, AC-14
  4. routes, error mapping, API tests (status codes, the race test)
  5. UI screen and page route, checked by hand
  6. fill the Traceability table in SPEC.md with the test names

Non-goals check: no payments, no notifications, no recurring bookings, no waiting list (a 409 just refuses), one booking is one workstation for one block of one day, the screen is a responsive web page, not an app.
Not built: AC-1's free-slot view, staff cancelling for others, anything about Google sign-in or the model.
Decision in review: keep GET /api/workstations.

- Changed in review: nothing in the plan itself. I approved it from Claude's short summary of the plan (rules in the service, 401 and 403 kept apart, one extra endpoint) and decided to keep the 4th endpoint GET /api/workstations, because without it the screen cannot choose a workstation.

## 2026-12-02 · MCP tools: my_bookings, book_slot, cancel_booking
- Goal: give my MCP server three project tools that use the same services as the HTTP API, so AC-2 to AC-6 and AC-12 to AC-14 hold through the tools too
- Plan (approved before the code): `mcp-server/tools.js` holds the definitions and one handler per tool; every call signs in with the session token in `MCP_TOKEN` and then calls `bookings.book`, `listMine` or `cancel`; no SQL and no rule in `mcp-server/`; `server.js` only passes `tools/list` and `tools/call` on; tests in `test/mcp.tools.test.js`
- Delegated: the plan, `mcp-server/tools.js` and `test/mcp.tools.test.js`, written by Claude (a chat assistant, because Gemini CLI's free tier is rate-limited); for `mcp-server/server.js`, the protocol code, Claude only described the edits and I typed them
- Checkpoints: I approved the plan before the code and read the diff; `npm test`, `node mcp-server/check.mjs` (12/12) and `node checks/ex3.mjs` (13/18 after this step)
- Went wrong: my edit of the `tools/list` line in `server.js` missed a `}` and a `;`, Claude noticed it in the lines I pasted and I fixed it; one of Claude's tests ("nothing free") needed twelve bookings, but a student may hold only three, so it was replaced by a database with no workstations
- Changed by hand: the edits in `mcp-server/server.js`; I applied the patch with `git am` and pushed, so the commits have Claude as author and me as committer

## 2026-12-02 · Slice 3: free workstations (AC-15)
- Goal: a student picks a day and sees which blocks of which workstation are free; the same list as an MCP tool
- Plan (approved before the code): `takenOn(day)` in the data layer; `listFree(user, day)` in the service (no user 401, bad or past day 422); `GET /api/availability?day=`; a free-places table on the bookings page that refreshes after a booking or a cancel; the MCP tool `list_free_slots` over the same service function
- Delegated: the plan and all the code and tests, written by Claude; I wrote AC-15 and the Slice 3 heading in SPEC.md myself
- Checkpoints: I approved the plan before the code; `npm test` (117 passed), `node checks/ex2.mjs` (32/32 with AC-15); I checked in the browser: sign in, the labs, the table, a booking, a cancel, the list
- Went wrong: Claude's page code had a bug (`table.append(el('thead')).lastChild` returns nothing); the unit tests do not run browser JavaScript, so only a run in a real browser found it, and it was fixed before the patch reached me; I put the Slice 3 heading and AC-15 under the Traceability table in SPEC.md and Claude assembled a corrected file from my text
- Changed by hand: AC-15 and the Slice 3 heading in SPEC.md; I applied the patch with `git am` and pushed

## 2026-12-02 · Slice 4: a suggestion from the model (AC-16, AC-17, AC-18)
- Goal: the student writes a sentence, the app suggests one free workstation and block, and nothing is booked until the student confirms
- Plan (approved before the code): `src/services/suggest.js` is the only file that names Gemini; the service sends the sentence, the day and the free slots only (no name, email or id of the student); the answer is used only when it is exactly one of the free slots; with no key, a timeout of 5 seconds, a 429 or a bad answer, the earliest free block answers and the page says it is the fallback; `POST /api/suggestions`; a panel on the bookings page whose confirm button sends the ordinary booking request
- Delegated: the plan and all the code and tests, written by Claude; I wrote AC-16 to AC-18 and the Slice 4 heading in SPEC.md myself (commit 469295d)
- Checkpoints: I approved the plan before the code (sending data to a third-party model is on my always-ask list: only the sentence, the day and the free slots go out); `npm test` (146 passed), `node checks/ex3.mjs` (17/18); Claude ran the page in a real browser (a model answer, a 429, a taken slot) and broke the code on purpose nine times to see that the tests fail
- Went wrong: the page test counted both the GET and the POST of `/api/bookings` and was fixed; a JSON body of `null` gives 400, not 422, and the test was changed to say what really happens; the MCP tool `suggest_slot` is not built, because it is asynchronous and needs changes in `server.js`, so SPEC.md still lists a tool that does not exist yet; the model has never been called for real: there is no key yet and every test uses a fake client
- Changed by hand: AC-16 to AC-18 and the Slice 4 heading in SPEC.md; I applied the patch with `git am` and pushed

## 2026-12-02 · Slice 5: staff add labs and workstations (AC-7)
- Goal: staff add a lab and a workstation; a student has no button and gets 403 if the request is sent
- Plan (approved before the code): `requireStaff` in the guard (no user 401, a student 403, checked before anything else); `addLab` and `addWorkstation` in the labs service (name of 1 to 60 characters, a taken name and an unknown lab are refused); `POST /api/labs` and `POST /api/labs/:id/workstations`; the forms on `/labs` built by the script only for staff; no new MCP tool and no migration
- Delegated: the plan and all the code and tests, written by Claude
- Checkpoints: I approved the plan before the code; `npm test` (168 passed), `node checks/ex3.mjs` (17/18, only AC-8 left); Claude ran the page in a real browser with a staff and a student account (the student sees no form and a hand-made request gets 403) and broke the code on purpose ten times
- Went wrong: nothing broke in this step that I know of
- Changed by hand: I applied the patch with `git am` and pushed

## 2026-12-02 · Slice 6: sign in with Google (AC-8)
- Goal: a user who registered with a password and then signs in with Google with the same verified email gets the same account, and `users` gets no second row
- Plan (approved before the code, because it changes an authentication rule, which is on my always-ask list): migration `003_identities.sql`; `signInWithProvider` in the auth service (a known Google account signs in; a new one is linked by the verified email; an unverified or unknown email is refused and no account is created); `src/services/google.js` with the authorization code flow, `state` and PKCE and no new package; `GET /api/auth/google` and `/api/auth/google/callback`; a Google link on `/login`; tests with a fake Google
- Delegated: the plan and all the code and tests, written by Claude; the choice to refuse an unknown email instead of creating an account was Claude's, and I accepted it in the plan
- Checkpoints: I approved the plan before the code; `npm test` (203 passed), `node checks/ex3.mjs` (18/18); Claude ran the whole trip in a real browser with a fake Google and broke the code on purpose 18 times
- Went wrong: Claude's first data test failed (a row from SQLite has no prototype, so it differs from a plain object) and the code was changed to return a plain object; a timeout test hung because the timer of `AbortSignal.timeout` does not keep Node running when the fake fetch has no socket, and the test was fixed; Claude changed an existing test, `test/db.test.js`, because a new migration exists (the list of migrations and the count 2 became 3); real Google has not been tried, there is no OAuth client yet and every test uses a fake one
- Changed by hand: I applied the patch with `git am` and pushed

## What the agent did that I did not ask for

`test/db.test.js` was updated to expect the new migration `002_bookings.sql` in the migration list. This change is allowed because it reflects the new database schema rather than weakening an existing test to make the build pass.
src/web/assets/styles.css: The agent added 54 lines of CSS that were not explicitly included in the plan. This is acceptable because styling supports the new booking screen.
test/bookings.pages.test.js: The agent added 35 lines of page tests that were not explicitly included in the plan. This is acceptable because additional tests improve coverage, provided they do not weaken existing tests.
- Slice 4: a limit of 300 characters for the sentence and a 404 with a sentence when no place is free; neither is in AC-16 to AC-18
- Slice 4: the booking request on the bookings page was moved into one function, `reserve()`, shared by the form and the confirm button
- Slice 5: `labs.create` and `labs.addWorkstation` in the data layer now return `null` instead of throwing when a name is taken; `src/seed.js` and tests use them too
- Slice 5: a taken lab or workstation name answers 422, not 409; the name rules (1 to 60 characters, spaces trimmed) are Claude's
- Slice 6: an unknown Google email is refused and no account is created (Claude's choice, approved in the plan)
- Slice 6: the existing test `test/db.test.js` now expects `003_identities.sql` and 3 migrations
- Slice 6: new codes in the status map of `src/routes/errors.js`, `readCookie` exported from `src/routes/session.js`, and `a.button` in `styles.css` now centers its text, which also touches the existing link buttons
- Slices 4 and 6: `createApp` and `startApp` in `test/helpers.js` take new parameters (`suggestClient`, `googleClient`) so that no test reaches a provider


## 2026-12-10 to 2026-12-11 · Exercise 4: deployment and readiness, built with Claude
- Goal: put the project on a live site (Render, Neon, Google sign-in) and make it safe to run: health checks, error handling, Docker image, coverage gates, UI checklist
- Delegated: the plan and the code for steps 4 to 10 as patches (health routes, error handler, Dockerfile, coverage scripts, accounts service and `scripts/create-user.js`, `describeError`) and the click-by-click instructions for Render, Neon and the Google OAuth client; Claude (a chat assistant, not Gemini CLI) had no access to my repository or accounts; I applied every patch with `git am`, read `git show` and pushed myself; every key and connection string went into Render or Codespaces secrets, never into the repo
- Checkpoints: `npm test` (265 of 265 at the end), `npm run coverage`, CI and Render green after each push; `curl` on `/health` and `/health/ready` of the live site; `docker build` and `docker run` with the HEALTHCHECK; a deliberate break pushed to see CI go red (1a233a0) and its revert; a visible change deployed (31112fa), a rollback in Render (about 23 seconds) and the revert (2610377); the database stopped on purpose; broken JSON and a cross-user delete (403) against the live site; a booking that survived a redeploy; `node checks/ex4.mjs`
- Went wrong: Claude told me to sign in on the live site with the test user, but the production database was empty and Google sign-in only links to an account that already exists, so the live site answered "no account with this email"; its plan had no step for the first account (fixed with `scripts/create-user.js`). With the database stopped, the app printed "the database cannot be reached: " with an empty reason; found in step 10 and fixed with `describeError` and tests (2292c3b). Claude also said the deadline was 18 December; it is 17. Two AI-written drafts of READINESS.md were not committed
- Changed by hand: I created the Render service, the Neon database and the Google OAuth client and set every environment variable myself; I wrote the rendering table in SPEC.md in my own words; I did the UI checks and took the screenshots, Claude only wrote the lines from what I reported; I turned Auto-Deploy back on after the rollback; I made the first account by running the script and removed a temporary second one in Neon
- Beyond what the course asked for: `/health/ready` (the deep check) and the accounts service with its script. `/health` stays 200 when the database is down, where the course text expects 503, so that a sleeping free database does not make Render treat the service as down
