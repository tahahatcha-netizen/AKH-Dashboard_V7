---
name: speckle-csv-dashboard
description: Build a ready-to-use interactive dashboard from a Speckle model and related CSV data. Use when a user provides a Speckle URL, project/model ID, or model link and asks to visualize, join, filter, or deploy that model with tabular data.
---

# Speckle + CSV Dashboard

Create a production-ready web dashboard that joins user-provided CSV data to a Speckle model and presents both through coordinated 3D, chart, filter, and table interactions. Treat this as an implementation task: inspect the workspace, adapt its existing stack, build and test the result, and report exact join and deployment outcomes.

The dashboard should feel like a polished BI visual: clear metric colors, useful legends, contextual filtering, meaningful empty states, accessible controls, and responsive layout. Do not copy Power BI branding or claim that the result is a Power BI report.

## Safety and correctness requirements

- Never put Speckle tokens, signed artifact URLs, credentials, or other secrets in source code, browser URLs, logs, screenshots, or commits. Use the repository's existing authentication flow or ask the user to authenticate through the provider's secure UI.
- Treat CSVs containing names, contact details, patient or occupant information, or other identifiable records as private. Before any public repository or deployment, inspect the files that will actually be committed and built. Do not publish private data; exclude it or produce a reviewed, sanitized public copy while preserving the original local file.
- A `.gitignore` entry does not remove a file already tracked by Git. Check both tracked files and the deployment output. Never upload local-only CSVs merely because a build script can copy them.
- Do not guess missing values, invent cost rates, calculate unsupported compliance KPIs, or silently resolve ambiguous room matches. Label provisional classifications and unavailable metrics clearly.
- Preserve existing user changes. Inspect `git status` before editing, read the files you touch, and do not reset, overwrite, or delete unrelated work.
- Do not claim that a model loaded, a build passed, or a site was deployed until that exact outcome has been checked.

## 1. Confirm the inputs and expected outcome

Inspect the workspace before asking for information that may already be available there. Identify:

- The Speckle server and model from the supplied URL or ID. Resolve a project/model/version reference when possible; do not assume the latest version is the intended one.
- The CSV file or files, their purpose, and whether they are safe for local use, repository storage, or public deployment.
- The intended join field, if stated. Otherwise profile the available identifiers and propose a mapping based on evidence.
- The desired dashboard metrics, category rules, audience, hosting target, and whether publication is authorized.

Ask a focused question only when an unresolved choice materially changes behavior, data exposure, or deployment. In particular, ask before publishing a public site when data sensitivity or the intended audience is unclear. Do not ask the user to paste credentials into chat.

If requirements are clear, state a short implementation plan and the files expected to change, then proceed.

## 2. Inspect the project and Speckle loading path

Read the README, package/dependency manifests, build scripts, deployment workflow, viewer bootstrap, and relevant data-loading code. Search for existing Speckle loaders, object graphs, bridges, filtering/selection extensions, and data table patterns. Reuse the project's established stack and helpers rather than creating a parallel implementation.

Determine which Speckle path the project actually uses:

- Viewer SDK and object/stream loading
- Bundle/version loading through a bridge
- A hosted viewer fallback
- Another established repository-specific loader

Do not assume these paths are interchangeable. Follow the existing model/version resolution and preserve any bundle bridge or object graph that the viewer depends on. Confirm the configured server, project, model, and version against the supplied link.

Check model access and loading in a real browser. If loading fails, diagnose the exact failure (URL resolution, permissions, CORS, signed artifact retrieval, bundle version, or viewer initialization) before changing the loader. A hosted iframe can preserve geometry as a fallback, but clearly state that it does not provide object selection, object properties, or CSV synchronization.

## 3. Profile and normalize CSV data

Inspect headers, encodings, delimiters, row counts, missing values, and candidate keys without dumping sensitive rows into logs or assistant output. Handle common real-world CSV variations:

- UTF-8 with or without BOM and legacy encodings when indicated by the file
- Comma, semicolon, tab, quoted fields, and embedded delimiters
- German and other locale-specific decimal and thousands separators
- Blank, `TBD`, `N/A`, `n/a`, `—`, and equivalent placeholder values
- Duplicate room numbers, partial records, and numeric values containing units

Create explicit, case/diacritic/punctuation-tolerant header aliases for discovered columns. Keep source fields intact where feasible and map normalized values into a typed record shape. Do not hard-code a header name until it has been confirmed in the actual file.

Profile optional fields before enabling a metric. For example, enable cost-density coloring only when numeric cost and valid area, or a numeric cost-density column, are present. Do not substitute guessed rates. Show unavailable values as unavailable rather than zero.

## 4. Design and validate the model-to-data join

Use the strongest available room identity, usually:

1. Normalized room number as the primary candidate
2. Building name/code, floor/level, and plan as disambiguators
3. Room designation, room type, or other verified properties as supporting evidence

Inspect Speckle object properties and the repository's object graph to determine which IDs are stable and appropriate for matching and selection. Distinguish model node IDs, application IDs, version IDs, and display names; do not treat them as equivalent without verification.

Prefer deterministic joins with transparent rules. If multiple CSV records or model objects remain plausible, mark them ambiguous and leave them unlinked until disambiguated. Never silently choose the first match. Report counts for:

- Distinct CSV rooms/records
- Matched, ambiguous, and unmatched records
- Model objects indexed and linked to records

Avoid console noise for missing or partial IDs. Emit concise unmatched counts in a development/debug mode and keep the dashboard usable when some records cannot be linked.

## 5. Implement a coordinated dashboard

Use the repository's framework and visual language. A typical layout is a 50/50 split with the 3D viewer on one side and filters, KPIs, charts, and a synchronized table on the other; adapt it for the user's screen and project.

Centralize visual state in one controller or equivalent shared state layer. It should own:

- Active filter and selection state
- Color-by mode and consistent category/metric color tokens
- The set of all model object IDs and currently active IDs
- Ghost-versus-hide behavior for non-matching objects
- Selection reset and visual-state reset behavior

Apply the active metric consistently to model objects, chart legends, and table badges. Offer a default contextual mode that keeps non-matching objects visible as subtle ghosts, plus a user-selectable hide mode. Reset old filter/material state before applying a new state so stale hidden objects or colors do not persist.

Synchronize interactions in both directions:

- Table row selection focuses/highlights its linked model objects and keeps the row visible.
- Chart segment selection filters/highlights corresponding model objects and table rows.
- Model selection updates the matching row, charts, and active-selection details.
- Hover shows a compact tooltip without requiring a click.
- A compact selection drawer may expose secondary metadata without widening the main table.

Guard pick/hover logic against ghosted or hidden objects. When the viewer returns multiple hits, choose an active hit rather than letting an inactive foreground object block a valid object behind it. Keep keyboard-accessible chart controls and buttons, visible focus states, useful ARIA labels, and clear empty/error states.

## 6. Preserve data meaning and visual hierarchy

- Derive categories, color thresholds, and frequency recommendations from supplied data or user-approved rules. Mark inferred classifications as provisional.
- Keep missing/unclassified values distinct from real categories.
- Do not display a high-risk count as a compliance failure unless source data actually records compliance.
- Keep chart and table filtering coherent; a selected chart segment should be reversible and should not remove all ways to choose another segment.
- Use the same color mapping in the 3D view, chart legend, and table badges.
- Make active objects visually prominent while preserving context objects in ghost mode; do not use full-opacity styling for non-matches.

## 7. Build, test, and verify in the browser

Use the repository's existing package manager, build, lint, and test commands. Install or restore dependencies only when required by the existing workflow or a missing-dependency failure. Run the smallest relevant checks first, then the production build.

In the browser, verify the actual requested behavior:

- The target Speckle model/version loads and the viewer is interactive.
- The correct CSV loads; row count and mapping counts are credible.
- Building/floor/category/department/search filters update the table, charts, and model.
- Every available Color By mode changes model colors and matching legend/table badges.
- Cost-based options remain unavailable when required numeric inputs are absent.
- Ghost and Hide modes visibly behave differently and reset cleanly.
- Chart selection, model selection, and table selection synchronize in both directions.
- Hover tooltips and the selection drawer show available metadata and safe placeholders for missing values.
- Unmatched or missing IDs do not produce uncaught browser errors.
- The final build output excludes private data, local proxies, credentials, and unapproved source files.

Record actual row/object counts and any limitations. If the build or live model cannot be verified in the current environment, say so explicitly and provide the exact remaining check; do not describe an unverified dashboard as ready.

## 8. Publish only to the approved target

Before deploying, inspect the target repository, branch, GitHub Pages configuration, build workflow, and visibility. Do not change the user's existing production URL or repository unless requested.

For a public deployment:

- Confirm every CSV copied into the build is approved for public access.
- Keep private local files out of Git and out of `dist/`; sanitize public copies by removing identifying values, not merely by hiding UI columns.
- Check the built artifact or deployed files, not just `.gitignore`.
- Do not publish local-only proxies or server endpoints.

After an authorized deployment, verify that the GitHub Actions build and deployment succeeded, open the exact Pages URL, confirm the V7 title and CSV load, and test that the Speckle viewer status and interactive controls render. Report the repository and live URL separately.

## Repository-specific reference patterns

When working in the AKH Dashboard V7 repository, inspect the current files rather than assuming they have not changed. Useful prior art includes:

- `index.html` for the viewer bootstrap, CSV normalization, filters, charts, table, tooltips, and selection synchronization
- `src/bridge/` for the Speckle bundle loader and bridge
- `src/viewer/visualStateController.js` for shared coloring, filtering, ghosting, and selection state
- `scripts/build-site.cjs` for the static build and inclusion rules
- `.github/workflows/deploy-pages.yml` for the GitHub Pages deployment

The local 2026 logbook may contain identifying information and is intentionally excluded from public builds. The public V7 layout CSV blanks user and responsible-person fields. Do not restore or upload the unredacted source unless the user specifically establishes that it is approved for the exact target audience.

## Example request

> Build a ready-to-use dashboard from `https://app.speckle.systems/projects/<project>/models/<model>` and `./data/rooms.csv`. Infer a safe room join from the available identifiers, show area and department, synchronize the 3D viewer, charts, and table, and deploy to the existing GitHub Pages site after checking that the CSV contains no private data.
