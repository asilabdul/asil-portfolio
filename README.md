# Asil Abdul Azeez — Personal Portfolio

An interactive personal portfolio featuring a first-person Three.js WebGL basketball court navigator (with CSS-3D and flat SVG fallbacks) plus a clean recruiter view, built with a custom zero-dependency Node.js static site generator.

**Live site:** [ballindacourt.vercel.app](https://ballindacourt.vercel.app)

![Portfolio Basketball Court Demo](docs/screenshot-placeholder.png)
<!-- Replace with a screenshot or short GIF of the 3D court navigation + recruiter view -->

## Tech Stack
- **Frontend:** Vanilla JavaScript (ES Modules), HTML5, CSS3, Three.js (r187)
- **Build & Tooling:** Custom zero-dependency Node.js static generator (`build.mjs`), gzip local server (`serve.mjs`), data-driven content (`data.json`)
- **Deployment:** Vercel

## Run Locally
```bash
node build.mjs    # compiles data.json into dist/
node serve.mjs    # serves dist/ at http://localhost:4173
# or run both:
npm run dev
```

## What I Built & Learned
- Engineered a progressive-enhancement 3D scene (`WebGL / Three.js` → `CSS-3D` → `SVG`) so the site stays fast and usable on any device.
- Wrote a lightweight Node.js build pipeline (`build.mjs`) from `data.json` with automated build-time checks to prevent draft/TODO leaks.
- Added a dedicated recruiter-friendly view alongside the interactive court so visitors can scan experience, projects, and resume in seconds.
