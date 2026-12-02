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

## What the agent did that I did not ask for

`test/db.test.js` was updated to expect the new migration `002_bookings.sql` in the migration list. This change is allowed because it reflects the new database schema rather than weakening an existing test to make the build pass.
src/web/assets/styles.css: The agent added 54 lines of CSS that were not explicitly included in the plan. This is acceptable because styling supports the new booking screen.
test/bookings.pages.test.js: The agent added 35 lines of page tests that were not explicitly included in the plan. This is acceptable because additional tests improve coverage, provided they do not weaken existing tests.
