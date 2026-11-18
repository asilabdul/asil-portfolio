# asil — portfolio

An editorial one-pager (work / school / projects / skills / timeline / about / FAQ) with one twist: a basketball court you can use as the menu. Court zones are navigation. A plain recruiter view is always one click away, and the whole site works with JavaScript off.

Visual system: full-width bone pages alternating with true-black chapters (the court, skills, footer), one neo-grotesque sans, a mono for labels, film grain, 1px hairlines, sharp corners. Orange is rationed to the court and tiny active states.

## Open questions (`data._todo`)

> **Don't deploy until `src/Asil_Resume.pdf` is swapped for the version without the phone number.** The current PDF is for local preview only.

Nothing unconfirmed is ever rendered. Open questions live in the `_todo` array at the top of `data.json`, and `node build.mjs` prints them on every build. If a fact is missing, the matching UI is simply left out (no placeholder chip, no "coming soon"). Currently open:

- resume PDF without the phone number (see above)
- Devpost URL (Devpost is omitted everywhere until it exists)
- reply-time promise for the contact block, only if true
- other work / co-op terms
- Brain Pacer: public demo/poster link if permitted
- more projects, and OK to list coursework (`moreProjects` entries stay `"hidden": true`)
- iSky year
- confirm the "comfortable" skills list
- building now / last term (the About grid's "Building" and "Recently" columns appear once `currently.building` / `currently.recently` exist)
- FAQ: exact Summer 2027 months, location preference
- Python (in the redesign brief's skills list, but not in the real content)
- custom domain, if any
- any project to hide

Delete a line from `_todo` once it's answered.

## Run it

Needs Node 18+. No dependencies.

```bash
node build.mjs      # renders data.json -> dist/
node serve.mjs      # serves dist/ on http://localhost:4173 (gzip on, like the real host)
npm run dev         # both
```

The build fails if:

- any internal anchor or local file link is broken;
- the visible text contains `ask asil`, `ASK_ASIL`, `draft`, `placeholder`, `coming soon` or `devpost`;
- any rendered value still contains a `{{ASK_ASIL: ...}}` string.

When a real Devpost link exists, remove `devpost` from the leak-check pattern in `build.mjs` (search for `coming soon`) before adding it.

Testing the court: the WebGL court loads by default. Add `?court=3d`, `?court=portrait` or `?court=flat` to skip it and force a CSS court mode.

## Editing content

All content lives in **`data.json`**. Rendering reads only from it.

- **Identity:** `person.fullName` is the hero H1 (one word per line). `person.intro` is the hero paragraph, `person.eyebrow` the label under it, `person.lookingFor` the footer eyebrow. `affiliations` feeds the marquee.
- **Swap the resume:** drop the new PDF at `src/Asil_Resume.pdf` (or change `person.links.resumePdf` and put the file in `src/`), and update `person.links.resumeUpdated` (e.g. `"Jan 2027"`). The PDF is public: anything in it is public too.
- **Add a project:** add an object to `projects` with `id`, `name`, `date` (shown large on the right), `oneLiner`, `context`, `team`, optional `myPart`, `tech`, `links` (`github` / `live` / `demo` — only real ones), `built`, `learned`, optional `privateNote`. The first `featured: true` project gets the larger row; the first three projects become the three shots on the court's three-point arc. Projects are always open (no collapsed details).
- **Add a term / job:** add an object to `work` (`org`, `role`, `range`, `scope`, optional `logo`) and a line to `timeline`. The row shows only the one-line `scope`; `myPart`, `stack` and `note` are kept in the data but not rendered. Timeline entries with `"future": true` render grey/outlined.
- **Courses:** `school[0].thisTerm.courses` is a list of `{ "code", "name" }` objects (two-column mono grid). Campus items are plain strings in `campus`.
- **Skills:** `skills.lines` is the big list (`label` + `note` shown on hover/focus/tap). `skills.learning` and `skills.curious` form the mono line under it.
- **Experiments:** add up to 3 `{ "name", "href", "oneLiner" }` objects to `experiments`; `experimentsEmpty` is shown while there are none.
- **FAQ:** `faq` is a list of `{ "q", "a" }`.
- **Court zones:** labels, target sections and keyboard shortcuts are in `court.zones`.

## How it's built

- `build.mjs` — renders `data.json` into a static `dist/index.html` (all content is real HTML, so it works with JS disabled), generates the court SVG, copies assets, checks links and leaked placeholder text, prints `_todo`.
- `src/main.js` — live clocks (`Intl.DateTimeFormat`, `America/Toronto`, no API; the footer one shows seconds), theme toggles, recruiter-view toggles (persist in `localStorage`), header tone inversion over black chapters, scroll fade-rise, copy email, lazy-loads the court.
- `src/court3d.js` — the first-person WebGL arena (Three.js), loaded only when the court nears the viewport or on "See the court". It reads its content from a `#court-data` JSON block that `build.mjs` writes from `data.json`.
- `src/vendor/three.module.min.js` — Three.js r187, vendored as a tree-shaken ESM bundle of only the classes `court3d.js` uses (no npm install on deploy). To upgrade, re-bundle with esbuild from an entry that re-exports those names.
- `src/court.js` — the CSS-3D court, used if WebGL is unavailable or `court3d.js` throws. If that throws too, the flat SVG court (already working links) stays.
- `src/styles.css` — everything visual. Palette tokens: `--page-*` (bone) and `--ink-*` (black chapters); any element with `data-chapter="dark"` flips the header.
- `font-lab.mjs` — optional local typeface comparison page (`npm run lab`).

### Decisions worth knowing

- **A walkable WebGL arena.** The court section is a pinned scroll stage: scrolling flies the camera from a dark, wide establishing shot down into the arena while the light banks switch on, and the last stretch hands control to a first-person player (drag to look, WASD / arrows to walk, Shift to run, click or tap the floor to walk there, 1–7 to glide to a zone, Space to shoot). Shooting uses a timing meter: the first press starts a sweeping marker, the second releases. A release in the green window always goes in and sets off a green splash over the rim; the orange "good" window keeps the normal distance-based odds, and outside it early shots fall short and late ones go long. Zone labels are real `<a>` links projected over the 3D scene, so keyboards and screen readers still get the menu. Standing in a zone shows its card with an "Open" link (Enter also follows it). Scrolling past the stage releases the pin; the page scroll is never captured.
- **Fallback chain:** WebGL arena → CSS-3D court (`court.js`: tilted SVG diorama on desktop, rotated top-down SVG on phones) → flat SVG if JS is off or both modules fail.
- **Reduced motion** keeps the scroll-driven entrance (it only moves when you scroll) but makes it calm: a shorter scroll, a short straight descent with no sweep or zoom, no head bob, instant glides between zones, and no crowd sway; the marquee stops and wraps; sections don't fade in. (Windows with "animation effects" off counts as reduced motion.)
- **Wheel zoom is skipped** so the court never traps page scroll.
- **Fonts:** Inter Tight (display + body) and Xanh Mono (labels, dates, tags, court chips, clock), plus Instrument Serif italic for the "(eyebrow)" labels, from Google Fonts. No font toggle.
- **No status pill**, no analytics, no skill bars, no testimonials, no custom cursor, no scroll-jacking (the court's fly-in is a sticky element inside a tall section, driven by normal scrolling).

## Deploy

> **Don't deploy until `src/Asil_Resume.pdf` is swapped for the version without the phone number.**

Asil chose **Vercel**: import the repo; `vercel.json` already sets build command `node build.mjs` and output `dist`.

**GitHub Pages** also works: Settings → Pages → Source: **GitHub Actions**. `.github/workflows/deploy.yml` builds and publishes `dist/` on every push to `main`.

Custom domain: add it in the host's settings (and a `CNAME` file in `src/` + copy it in `build.mjs` for Pages). Nothing has been registered.

## QA checklist (redesign brief §8)

| Check | Status |
| --- | --- |
| First screen: name-only H1, court peeking | pass (1280×800 and 375 px) |
| Header is just four links (About / Work / Projects / Timeline) over a fade, no bar; inverts on black chapters. Resume one click from the top (hero link strip + footer); live time, theme and recruiter toggles in the footer | pass |
| Two black chapters + black footer, grain, hairlines, sharp corners | pass |
| Projects are open rows, nothing invented, zero "ask asil" / "draft" hits | pass (build-enforced) |
| Court: zones, tooltips, drag, reset, legend, shots, keys 1–7, Esc → recruiter view | pass |
| 375 px: top-down court, tap targets ≥44 px, no horizontal scroll, header = the same four links | pass |
| Recruiter view hides court, sticky identity column, persists, prints cleanly | pass |
| Dark + light AA, respects OS on first visit | pass |
| Marquee and fade-rise respect reduced motion | pass |
| JS disabled: all sections readable, flat court links work | pass |
| No broken internal links | pass (build-enforced) |
