# Albertinen Krankenhaus Dashboard V7

A static web dashboard that pairs the Speckle Revit model (`https://app.speckle.systems/projects/cdc6ab8d3b/models/f678e2b160`) with hospital hygiene and room-planning data.

## Repository Layout

- `index.html` — Speckle WebGL viewer, hygiene analytics, synchronized room table, and local CSV join logic.
- `akh-logo.png` — Header logo displayed by the dashboard.
- `src/bridge/` — Speckle bundle reader and Viewer loader used for current bundle-based model versions.
- `scripts/build-site.cjs` — Builds the browser bridge at `bridge/bundleLoader.js` and copies it with the static site to `dist/`.
- `data/AKH_Hyg_v1.csv` — Hygiene room schedule joined with the layout logbook on building, plan/floor, and room number; room designation helps disambiguate duplicate locations.
- `data/Logbuch_testv1.csv` — Public layout and `AKH m²` area source. In the V7 public repository, values in user and responsible-person columns are blanked before upload.
- `AKH Logbuch_2026 - Logbuch.csv` — Local 2026 room schedule, joined to Speckle by room number and shown with its source `Kategorie`, building, Etage, Fachbereich, and related room fields. It is git-ignored and the local preview serves it only over loopback; the site build does not copy it to `dist/` because it contains named user/occupant data.
- `data/sample_rooms.csv` — Sample hospital room schedule keyed by `room_number`.
- `.github/workflows/deploy-pages.yml` — Builds and deploys `dist/` to GitHub Pages on pushes to `main`.
- `.gitignore` — Ignores OS/IDE artifacts and local secret/env files.

## Working Locally & With Claude Code

1. Download and extract the project files into your local repository directory.
2. Run `npm ci`, then `npm start`. This builds the Speckle bundle loader and starts the local preview at `http://localhost:8080/`. When the 2026 logbook is present in the project root, the local preview loads it automatically; otherwise it falls back to the bundled hygiene and layout CSV files. Opening `index.html` directly as a `file://` URL will not load the bundled CSVs or bridge.
3. The app opens as a 50/50 split: Speckle on the left, filters/analytics/table on the right. Filter the 2026 logbook by building name, Etage, source category, Fachbereich/KST, and room search. The table shows the original `Kategorie`, building, Etage, plan, Fachbereich, room number, and additional record details. Model matches use room number, with building/floor/room designation used to disambiguate duplicate room numbers when available.
4. The table uses `AKH m²` from the layout logbook. Use **Color by** to color matched model rooms by hygiene risk, cleaning frequency, Fachbereich, KST description, or area; cost-density coloring is enabled only when the loaded CSV has numeric cost data. **Ghost unselected** keeps non-matching model objects visible as context, while **Hide unselected** removes them. Risk and frequency chart segments filter the table and model together; **Reset Selection / Filters** clears those filters and any active room selection. Expand a row for society, office-user, IT/WLAN, renovation, Speckle object ID, and the hygiene-file join status; the compact selection drawer provides the same metadata for the active room. Clicking a row selects and focuses the corresponding model object when an unambiguous match exists; clicking a model object selects and scrolls to its matching row. Hover tooltips show room identity, provisional risk/frequency, cleaning assignment, and area.
5. Risk and routine-frequency labels are provisional mappings based on the supplied hygiene rules and room/category text. Sanitärflächen map to High (B/C); NF 6 isolation, ICU, OP, emergency, and laboratory spaces to High/Critical (C); NF 6 standard care and traffic areas to Medium (B); NF 1 to Low/Medium (A/B); NF 2, technical, and storage areas to Low (A). Suggested schedules are: NF 2 2–3×/week; NF 1 3–5×/week; VF/NF 7 daily 5–7×/week; standard NF 6 daily; isolation daily plus terminal after discharge; ICU daily plus frequent touch points; OP between procedures plus daily terminal; emergency daily and between patients as required; labs daily plus process-specific cleaning; sanitary areas daily, often more than once; technical areas weekly to monthly; storage weekly or as required. Pauschale/Keine-Reinigung assignments receive neutral model colors. Unmapped records are labeled for review.
6. The source files do not contain inspection outcomes, compliance records, or pending cleaning tasks. The hygiene score, compliant-zone count, and pending-task KPI therefore display unavailable rather than estimated values; high-risk counts are not compliance failures. Ambiguous and unmatched joins are shown explicitly. Area comes from the logbook for hygiene analytics; the separate viewer selection-area indicator continues to use Speckle room properties.
7. The app uses its interactive WebGL viewer when Speckle artifacts are available. If that loader fails, it falls back to the hosted Speckle model viewer so the geometry remains visible; this fallback does not support room selection, properties, or CSV-to-model synchronization. The dashboard links data in the browser and does not write changes back to Speckle. The local preview routes signed Speckle artifact downloads through a localhost-only proxy to avoid object-storage CORS failures. Run `npm run build` to prepare `dist/`; the private 2026 CSV and local proxy are not included in that output. `npm start` serves the preview at `http://localhost:8080/` and exposes local-only data to localhost.

## Reusable AI Assistant Skill

The [Speckle + CSV dashboard skill](./.github/skills/speckle-csv-dashboard/SKILL.md) gives AI coding assistants a detailed workflow for building, joining, testing, and safely deploying interactive dashboards from a Speckle model and CSV data. Provide an assistant with a Speckle link or model ID and the CSV path; it guides the assistant to inspect the project, validate the join, synchronize the 3D viewer with charts and tables, and verify the build. The Markdown skill can be loaded directly by other assistants or copied into their documented skills directory.

## GitHub Pages Deployment

- For initial setup, enable GitHub Pages in repository **Settings → Pages** and select **GitHub Actions** as the source. Pushes to `main` then trigger the workflow to run `npm ci`, build the static site, and deploy `dist/`.
- The build also writes `bridge/bundleLoader.js` at the repository root so branch-based Pages builds can load the viewer bridge.
- The GitHub Pages site and every file in `data/` are publicly accessible; this project includes sample data approved for public access. Do not replace it with confidential or personal data.
- The app has no built-in authentication. Speckle project permissions are separate from GitHub Pages access.
- For local testing, run `npm ci` and `npm start`; `server.js` serves the built site at `http://localhost:8080/`.

Use Claude Code in the repository folder to customize room columns, 3D room mappings, or Speckle viewer integration.

The bundle bridge follows Speckle's [Viewer bundle loading guide](https://docs.speckle.systems/developers/viewer/loading-bundles) and its [official example](https://github.com/specklesystems/speckle-docs-new/tree/main/examples/viewer-bundle-bridge). The vendored SGEO decoder's license/source details are retained in `src/bridge/vendored.ts`.
