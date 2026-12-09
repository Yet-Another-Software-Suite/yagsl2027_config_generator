# YAGSL Config Generator

A form-based tool for generating the JSON config files [YAGSL](https://github.com/Yet-Another-Software-Suite/YAGSL) expects in `src/main/deploy/swerve`, plus a step-by-step guide for actually getting a swerve robot tuned and running with them. No YAML/JSON hand-editing, no guessing at what field names YAGSL wants.

Live at whatever GitHub Pages URL this repo is deployed to. Runs entirely in the browser — nothing is sent to a server, the zip is built and downloaded client-side.

## Stack

- Next.js (App Router, static export via `output: "export"`) — this is a client-side app with no backend, exported to static HTML/JS and served from GitHub Pages
- React + TypeScript
- Tailwind CSS + shadcn/ui (Radix primitives) for the components
- JSZip + file-saver for building and downloading the config zip, and reading one back in on upload
- pnpm for package management

Because this ships as a static export, there's no API routes, no server components doing real work, no database. Everything — config state, zip generation, validation — happens in the browser.

### GitHub Pages basePath

GitHub Pages serves this repo at `https://<org>.github.io/yagsl2027_config_generator/`, not at the domain root, so every absolute asset path needs that repo name prefixed on or it 404s. `next.config.mjs` computes this automatically from `GITHUB_REPOSITORY` when running in Actions (empty locally). `next/link` and the router pick this up on their own; anything that emits a raw path string — `next/image` with `unoptimized: true`, `metadata.icons` — doesn't, so those use the `withBasePath()` helper in `lib/base-path.ts` instead. If this ever moves to its own domain, `basePath` collapses to `""` and `withBasePath` becomes a no-op — nothing else needs to change.

## Two halves of this app

**The config generator** (`/`, i.e. `app/page.tsx`) — the form itself. Six tabs: Gyro, the four modules, and Properties (physical + PIDF). Edit here if you're changing what fields the generator collects, adding a new motor/encoder/gyro type, or changing what goes into the exported zip.

- `app/page.tsx` — top-level state (the whole `ConfigData` object lives here), tab navigation, download/upload buttons, mascot header
- `components/gyro-config.tsx`, `module-config.tsx`, `physical-properties.tsx`, `pidf-properties.tsx` — one form per tab
- `lib/types.ts` — the TypeScript shape of the config. This should always match the JSON Schemas below
- `lib/zip-utils.ts` — `generateZip()` builds the zip (swervedrive.json + modules/*.json) and triggers the download; `uploadZip()` reads a zip back into form state, with `validateConfig()` doing basic sanity checks so a malformed upload fails with a useful error instead of silently corrupting the form
- `public/schemas/*.json` — the actual YAGSL JSON Schemas (swervedrive, module, physicalproperties, pidfproperties). These are the source of truth for valid enum values (gyro types, motor types, encoder types, etc). If YAGSL adds a new motor controller or encoder type, it shows up here first, and the dropdowns in the form components need updating to match.

If a dropdown is missing an option YAGSL supports, or the exported JSON doesn't match what YAGSL's schema expects, this is the half to fix.

**The Quick Start Guide** (`/guide`, i.e. `app/guide/page.tsx`) — walks a user through what to do with the zip they just downloaded: setting up the YAGSL example project, running in sim, connecting to a real robot, measuring module locations, aligning absolute encoders, tuning PID, verifying on the field, and ongoing maintenance. This is FRC-domain instructional content, not config-generation logic.

- `components/tuning-guide.tsx` — all the guide logic: the 9 tabs, step sequencing within each tab, the skip/back/next flow, and the `#hash` deep-linking so a URL can be copy-pasted to jump straight to a specific step
- `components/tuning-step.tsx` — the individual step/checklist UI each tab is built from
- `components/*-animation.tsx`, `module-location-diagram.tsx`, `tuning-comparison.tsx`, `json-diff.tsx` — visual aids embedded in specific steps (module rotation animation, gyro CCW+ check, field alignment, before/after PID comparisons, etc.)

If something's wrong with the instructions themselves (a step is in the wrong order, a diagram is misleading, a doc link is stale), this is the half to fix. If you're adding a new step, add its id to both the tab's step array and `tabSteps` in `tuning-guide.tsx`.

**Guided Setup, a beta** (`/beta`, i.e. `app/beta/page.tsx`) - the config with a swerve widget beside it, a whole robot project built in the browser, then a verifier that checks the robot live and helps tune it. A disclaimer and AI acknowledgement come first; a demo robot can stand in for a real one.

- `components/beta/guided-setup.tsx` - the steps, the saved progress (browser storage) and the editor that opens from the widget
- `components/beta/beta-checks.tsx` - the checks: turn each module, roll each wheel, rotate the robot, offsets
- `components/beta/swerve-widget.tsx` - the widget; `components/beta/demo-breaker.tsx` - the demo robot's fault toggles
- `lib/beta-project.ts` - builds the project from the latest YAGSL example, which each YAGSL release uploads to the CDN and config.yagsl.com serves at `/yagsl-examples/` (the SystemCore package carries its own copy)
- `lib/demo-nt.ts` - the demo robot, standing in for the NetworkTables connection

## Local dev

```
pnpm install
pnpm dev
```

`pnpm run build` does the static export into `out/`, which is what actually gets deployed. `next.config.mjs` has `typescript.ignoreBuildErrors: true`, so a bad build won't fail on type errors alone — run `pnpm exec tsc --noEmit` if you want that check.

Deployment is automatic on push to `main` via `.github/workflows/nextjs.yml` — installs with `pnpm install --frozen-lockfile` (never `pnpm update` in CI; that silently ignores the lockfile), builds, and pushes `out/` to GitHub Pages.

## SystemCore package

The site can be installed on SystemCore as a package (`yagsl-config`), so it is served from the robot itself at `http://<systemcore>:5813/`. Install it by dragging the `.ipk` onto the SystemCore web interface at http://robot.local, then open the `yagsl-config` tile. On the robot, Live mode connects to the robot serving the page by default, from any browser.

- `systemcore/` holds the package: the control scripts, the socket activated systemd units, the small Python web server, and the tile image.
- `.github/workflows/build-ipk.yml` builds the site with `NEXT_PUBLIC_SYSTEMCORE=1` and packages it with opkg-build. It runs on every push and pull request.
- The Pages deploy builds the package too and serves it beside the site, so the **Download for SystemCore** button at the bottom of each page gets the package built from the same commit. The version shown beside it links to that commit.
- `.github/workflows/release.yml` (run by hand from the **Actions** tab) builds a package with a release version and attaches it to a GitHub release.
