# asil — portfolio

A hanzpo-style one-pager (work / school / projects / experiments / timeline) with one twist: a small basketball court you can tip off into. Court zones are navigation. A plain recruiter view is always one click away, and the whole site works with JavaScript off.

## Open placeholders (ASK_ASIL)

> **Don't deploy until `src/Asil_Resume.pdf` is swapped for the version without the phone number.** The current PDF is for local preview only. The reminder is also tracked as `person.links.resumeTodo` in `data.json`, so it shows up in the `node build.mjs` placeholder list on every build; delete that line once the new PDF is in.

Everything Asil hasn't confirmed yet is a `{{ASK_ASIL: ...}}` string in `data.json`. It renders on the page as a dashed orange chip, never as a fake value or a dead link. `node build.mjs` prints the current list (repeated questions are counted once). 17 are still open:

- **resume PDF without the phone number** (see above; `person.links.resumeTodo` is a reminder only and isn't rendered)
- Devpost URL
- reply-time promise for the contact CTA (only if true)
- other work or co-op terms
- Brain Pacer: public demo/poster link if permitted
- Analytical Dashboard: context (which class / personal / hackathon), solo or team + my part
- Blazeways Navigator: context (which class, or a hackathon?)
- more projects (class / hackathon / personal) and OK to list coursework (`moreProjects` entries are `"hidden": true` until approved)
- confirm the "comfortable" skills list
- building now, last term
- iSky year (`moreProjects`, hidden)
- FAQ: exact Summer 2027 months, location preference (Toronto / London / Remote)
- custom domain, if any (`site.domain`, not rendered; nothing registered)
- any project to hide
- the "me in 10 seconds" paragraph is a draft from the handoff facts; set `about.tenSecondsDraft` to `false` once approved

Filled so far: GitHub (`https://github.com/asilabdul`), LinkedIn (`https://www.linkedin.com/in/asilabdul`), GPA shown publicly (`showGpa: true`), hosting = Vercel (`site.hostedOn`), public email (`asilabdul30@gmail.com`, so the copy-email button is live), currently learning (database management, cloud (AWS), AI/ML; AWS is learning only, so it was dropped from `curious`), Brain Pacer team size (team of 4 developers), and the Analytical Dashboard and Blazeways write-ups (one-liner, tech, built / learned; Blazeways team of 6 + GitHub repo), and the avatar (an illustration Asil sent: grey hoodie, peace sign; the Gemini checkerboard was baked into the pixels and has been cut out to real transparency in `src/avatar.png` / `src/avatar.webp`). The project facts come from the resume and Asil's October 2026 technical-experience brief; neither has a public dashboard repo, so its links are empty.

Location text in the top bar is static `London, ON` (`person.location`); change it there if Asil prefers Toronto.

## Run it

Needs Node 18+. No dependencies.

```bash
node build.mjs      # renders data.json -> dist/
node serve.mjs      # serves dist/ on http://localhost:4173 (gzip on, like the real host)
npm run dev         # both
```

The build fails if any internal anchor or local file link is broken.

Testing the court: add `?court=3d`, `?court=portrait` or `?court=flat` to force a mode.

## Editing content

All content lives in **`data.json`**. Rendering reads only from it.

- **Fill a placeholder:** replace the whole `{{ASK_ASIL: ...}}` string with the real value, e.g. `"github": "https://github.com/..."`. Links that are empty strings are simply not rendered.
- **Swap the resume:** drop the new PDF at `src/Asil_Resume.pdf` (or change `person.links.resumePdf` and put the file in `src/`), and update `person.links.resumeUpdated` (e.g. `"jan 2027"`). Note the PDF is public: anything in it (phone number, emails) is public too.
- **Swap the avatar:** replace `src/avatar.png` (a square PNG with a transparent background, about 320×320 and under ~40 KB) and update `person.avatarAlt`. If `src/avatar.webp` exists next to it, it's served as a `<picture>` source with the PNG as fallback, so re-export or delete it when the PNG changes. It shows at 112 px in the hero (96 px on phones, 80 px in the recruiter rail) on a tan tile. To use a different file, change `person.avatar` to its path inside `src/`. Set `person.avatar` to `""` to hide it.
- **Add a project:** add an object to `projects` with `id`, `name`, `oneLiner`, `context` (`Class SE____` / `Hackathon ____ 36h` / `Internship @ ...` / `Personal`), `team`, `tech` (3–5 items; extra items are cut), `links` (`github` / `live` / `devpost` — only real ones), `built`, `learned`. The first `featured: true` project gets the big card; the first three projects become the three shots on the court's three-point arc. Smaller things go in `moreProjects` (`name`, `year`, `context`, `oneLiner`, `hidden`).
- **Add a term / job:** add an object to `work` (`org`, `badge`, `role`, `range` like `may – aug 2027`, `oneLiner`, `myPart`, `note`) and a line to `timeline`. Clear `workTodo` when there's nothing left to ask.
- **Experiments:** add up to 3 `{ "name", "href", "oneLiner" }` objects to `experiments`; the "shootaround coming soon" message disappears automatically.
- **Court zones:** labels, target sections and keyboard shortcuts are in `court.zones`.

## How it's built

- `build.mjs` — renders `data.json` into a static `dist/index.html` (all content is real HTML, so it works with JS disabled), generates the court SVG, copies assets, checks links, lists placeholders.
- `src/main.js` — live clock (`Intl.DateTimeFormat`, `America/Toronto`, no API), theme toggle, recruiter-view toggle (persists in `localStorage`), copy email, lazy-loads the court.
- `src/court.js` — isolated court module, loaded only when the court nears the viewport or on tip-off. If it throws, the flat SVG court (already working links) stays.
- `src/styles.css` — everything visual.

### Decisions worth knowing

- **CSS-3D instead of Three.js.** The handoff allowed "lightweight Three.js or CSS-3D". The court is one SVG of real `<a>` links; on desktop it's tilted into a 3D diorama with CSS perspective (hoops, backboards and rims are small upright elements, the ball and labels always face the camera). Result: ~12 KB of court JS (about 4 KB gzipped) instead of ~150 KB, no WebGL dependency at all, and the hotspots are real links for keyboards and screen readers. The fallback chain is: 3D on desktop → rotated top-down SVG on phones (≤760 px, CSS-only, ≥44 px targets) → flat SVG if JS is off or the module fails.
- **Reduced motion** keeps the tilted court but removes the tip-off reveal, camera moves and the ball shot. (Windows with "animation effects" off counts as reduced motion.)
- **Wheel zoom is skipped** so the court never traps page scroll. Drag orbits ±20°.
- **Fonts:** headings and body are Inter (a clean sans fits the lowercase hanzpo look better than a serif); labels, dates, tags and court chips are JetBrains Mono. Loaded non-blocking with `display=optional`, so the page never waits on or shifts for fonts.
- **No status pill**, no analytics, no skill bars.

## Deploy

> **Don't deploy until `src/Asil_Resume.pdf` is swapped for the version without the phone number.**

Asil chose **Vercel**. GitHub Pages also works:

**GitHub Pages:** push to a GitHub repo, then Settings → Pages → Source: **GitHub Actions**. `.github/workflows/deploy.yml` builds and publishes `dist/` on every push to `main`.

**Vercel:** import the repo; `vercel.json` already sets build command `node build.mjs` and output `dist`.

Custom domain: add it in the host's settings (and a `CNAME` file in `src/` + copy it in `build.mjs` for Pages). Nothing has been registered.

## QA checklist (handoff §11)

| Check | Status |
| --- | --- |
| Content matches §2, every ASK_ASIL visibly placeholdered, nothing invented | pass |
| Recruiter reaches identity, resume (1 click from top bar), email + copy, 3 projects in ≤30 s without the court | partial — project contexts and the dashboard's team size wait on ASK_ASIL |
| Live location + time in top bar, America/Toronto, no API key, legible on mobile | pass |
| Recruiter view hides court, persists, prints cleanly | pass (print styles in place; print preview not checked by eye) |
| Tip-off ≤1.5 s, skippable, reduced-motion static, failure → SVG court with working hotspots | pass (no WebGL used; JS-off / module-failure path checked) |
| All court zones clickable, keyboard accessible (Tab, 1–7, Esc → recruiter view), labelled, scroll to section | pass |
| 375 px: top-down SVG court, tap targets ≥44 px, no horizontal scroll, usable top bar | pass |
| JS disabled: all sections readable, links work | pass |
| No broken links | pass for internal links (build-enforced); external links get checked once real URLs exist |
| Dark + light AA, toggle persists, respects OS on first visit | pass (Lighthouse accessibility 100) |
| Lighthouse mobile Performance ≥90 | pass — 98 (local, gzip); accessibility, best practices and SEO 100. Rerun after adding the avatar: performance 100, accessibility 100, CLS 0 |
| README covers data editing, resume swap, adding a project, deploy, placeholders | pass |

Not done yet: live URL + repo (hosting is Vercel; waiting on the resume swap before deploying), Section 10 nice-to-haves (Cmd+K, TIL, /now, etc. — intentionally skipped until MVP is filled in).
