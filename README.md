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

Testing the court: add `?court=3d`, `?court=portrait` or `?court=flat` to force a mode.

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
- `src/court.js` — isolated court module, loaded only when the court nears the viewport or on "See the court". If it throws, the flat SVG court (already working links) stays.
- `src/styles.css` — everything visual. Palette tokens: `--page-*` (bone) and `--ink-*` (black chapters); any element with `data-chapter="dark"` flips the header.
- `font-lab.mjs` — optional local typeface comparison page (`npm run lab`).

### Decisions worth knowing

- **CSS-3D instead of Three.js.** The court is one SVG of real `<a>` links; on desktop it's tilted into a 3D diorama with CSS perspective. ~12 KB of court JS, no WebGL, and the hotspots are real links for keyboards and screen readers. Fallback chain: 3D on desktop → rotated top-down SVG on phones (≤760 px, ≥44 px targets) → flat SVG if JS is off or the module fails.
- **Reduced motion** keeps the tilted court but removes the tip-off reveal, camera moves, drag and the ball shot; the marquee stops and wraps; sections don't fade in. (Windows with "animation effects" off counts as reduced motion.)
- **Wheel zoom is skipped** so the court never traps page scroll. Drag orbits ±20°.
- **Fonts:** Inter Tight (display + body) and JetBrains Mono (labels, dates, tags, court chips, clock), from Google Fonts. No serif, no font toggle.
- **No status pill**, no analytics, no skill bars, no testimonials, no custom cursor, no scroll-jacking.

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
