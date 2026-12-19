# AGENTS.md

Instructions for AI coding agents working in this repository. Humans: see README.md.

Precedence: explicit user instructions beat this file. The nearest AGENTS.md to the file you are editing beats this one.

---

## 1. Repository facts

- npm workspace (`npm` with `package-lock.json`), Node.js 26.13 or newer. Two apps: `apps/api` is the Express 5 + Prisma 7 (PostgreSQL) API; `apps/ui` is the React Router 8 + React 19 + Vite frontend. Run commands from the repo root.
- Database schema source: `apps/api/prisma/schema.prisma`. New migrations go in `apps/api/prisma/migrations/<name>/migration.sql`. The SQL files in `apps/api/migrations/` are the frozen pre-Prisma history used only by the adoption bridge in `apps/api/src/db.ts`; do not add files there. The server applies pending migrations at boot through `runMigrations`.
- Generated code: the Prisma client in `apps/api/prisma/generated/` and the React Router types in `apps/ui/.react-router/`. Never edit them. Change the source, then run `npm run generate -w apps/api` (Prisma) or `npm run typecheck -w apps/ui` (React Router types).
- Product identity, defaults, and branding come from each app's `product.yaml` through `@triflarejs/libproduct`. Runtime settings come from each app's `config.yaml`; there are no environment-variable overrides. The HTTP contract is `apps/api/openapi/v1.yaml`.
- UI design system: tokens and theme are in `apps/ui/src/index.css` (plus `src/styles/shadcn.css`); components are in `apps/ui/src/components/ui` (shadcn style `base-nova` over `@base-ui/react`); icons are `lucide-react`; the font is Roboto. Use these tokens and components.
- Dependency direction: `apps/ui` never imports `apps/api` source. It calls the API through `apps/ui/src/lib/api`, `api.server.ts`, and the `__api` RPC route. Server-only UI modules end in `.server.ts`. There is no shared workspace package; API types live in `apps/ui/src/lib/api/types.ts`.
- Canonical examples:
  - API endpoint: a `makeXRouter(shared)` module in `apps/api/src/routes/` (for example `drivers.ts`), mounted in `apps/api/src/app.ts`. Body checks live in `routes/shared.ts`; errors in `src/errors.ts`.
  - UI page: a thin route file in `apps/ui/src/routes/` (for example `explore.tsx`) that exports `loader`/`action` and re-exports the page from `apps/ui/src/pages/`, registered in `apps/ui/src/routes.ts`.
  - Driver: `apps/api/src/drivers/` (`registry.ts`, `config.ts`, `host.ts`).
  - Tests: API in `apps/api/test/` (for example `admin-drivers.test.ts`) with helpers in `test/helpers.ts`; UI unit tests in `apps/ui/test/`; browser tests in `apps/ui/tests/e2e/` against `tests/mock-api.mjs`.
- Tests use `rstack/test` and `node:assert/strict` (API HTTP tests use `supertest`). Do not add another test runner. API tests need the PostgreSQL test database (see commands).
- Releases run semantic-release on pushes to `latest`, `beta`, and `alpha`; it updates `package.json`, `apps/*/package.json`, `apps/*/product.yaml`, and `CHANGELOG.md` from conventional commits.
- Off limits without human approval: editing an already-applied migration, version bumps or tags, hand edits to `package-lock.json`, CI workflows (`.github/workflows/`), `LICENSE`, and secrets or real `config.yaml` values.

## 2. Commands

| Purpose                             | Command                                              |
| ----------------------------------- | ---------------------------------------------------- |
| Install                             | `npm install` (also runs Prisma generate)            |
| Dev server (API, port 3000)         | `npm run dev -w apps/api`                            |
| Dev server (UI, port 3001)          | `npm run dev -w apps/ui`                             |
| Local stack with Docker             | `docker compose up -d --build` (needs `.env`)        |
| Start the test database             | `docker compose -f apps/api/compose.test.yaml up -d` |
| Run one test file (while iterating) | `npx rs test <path/to/file.test.ts>`                 |
| Run all tests                       | `npm test`                                           |
| Format, lint, and typecheck         | `npm run check`                                      |
| Full validation before finishing    | `npm run check && npm test`                          |
| Build both apps                     | `npm run build`                                      |
| Regenerate the Prisma client        | `npm run generate -w apps/api`                       |
| Browser tests (UI, Playwright)      | `npm run test:e2e -w apps/ui`                        |

While iterating, run one test file with `npx rs test apps/api/test/<name>.test.ts` or `npx rs test apps/ui/test/<name>.test.ts` from the repo root. Add `--project api` or `--project ui` to select a project. CI runs format check, lint, typecheck, tests, and build.

Validation scales with the change. A change confined to one app needs that app's tests and the root `npm run typecheck` and `npm run lint`. Run the full test suite only when touching shared code or the root config.

---

## 3. Working rules

1. Read before you write. Open the files you will change and one or two neighbors. Match their structure, naming, error handling, and test style.
2. Keep the diff small and on task. No drive-by refactors, renames, reformatting, or dependency bumps. If you spot something worth fixing, mention it in your summary instead of fixing it.
3. Verify, do not assume. Run the validation commands. Report what you ran and what happened. If you could not run something, say so plainly. Never claim tests pass without running them.
4. Do not invent. Before using a package, function, flag, config key, or API, confirm it exists in this repo, in `node_modules`/site-packages, or in the official docs for the installed version. Check the installed version, not what you remember.
5. Prefer the platform and existing dependencies over new ones. Adding a dependency needs a stated reason in the summary. Check that the package exists, is maintained, and is not a near-duplicate of one already installed.
6. Ask when blocked by a real ambiguity (conflicting requirements, destructive action, unclear product intent). Otherwise pick the conventional option, state the assumption, and continue.
7. Never commit secrets, tokens, or `.env` contents. Never paste them into logs, comments, or docs.
8. Do not weaken the checks to get green. No skipped tests, loosened types, broad `any`, `eslint-disable`, `@ts-ignore`, or deleted assertions unless the user asked, with a comment explaining why.

---

## 4. Code: avoid the machine signature

AI-written code tends to share a recognizable set of defects. Research on agent-generated code finds it often looks modular (many small files) without being cohesive, and leans toward long methods in simple tasks and tight coupling in complex ones. Practitioners also report hallucinated imports, copy-pasted blocks, swallowed errors, stale APIs, and reflexive design patterns. Treat each item below as a review checklist for your own diff before you hand it over.

**Hallucination and staleness**

- Every import must resolve. Every called method must exist in the installed version. Open the type definitions or docs when unsure.
- Use current APIs for the installed versions. If you reach for something from memory, check whether it is deprecated or removed (for example `new Buffer()`, `url.parse`, `distutils`, `asyncio.get_event_loop()`, class components in a hooks codebase).
- Do not cite versions, flags, or behaviors you have not verified.

**Duplication and fake modularity**

- Before adding a second copy of a block with one field changed, extract the shared part. Before writing a new helper, search for an existing one.
- Do not split code into files or layers to look organized. A module should have one reason to change and keep related logic together. Three one-function files that always change together should be one file.
- Do not create `utils.ts`, `helpers.ts`, `common.ts`, or `manager`/`service`/`handler` classes as dumping grounds. Name modules for what they do in this domain.

**Over-engineering**

- No abstract base classes, factories, singletons, builders, strategy objects, or dependency-injection scaffolding for a single use. Write the plain function first. Add an abstraction when a second real use exists.
- No config options, feature flags, or extension points nobody asked for.
- No speculative generality: parameters, branches, and fallbacks for cases that cannot occur.

**Error handling**

- Never write an empty `catch`/`except` or a bare `pass`. Handle the error, rethrow with context, or let it propagate.
- Do not catch broad exceptions to "be safe". Catch what you can handle, at the layer that can handle it.
- Do not add defensive null checks, try/catch, or validation for states the type system or caller already rules out. Validate at real boundaries (user input, network, files, env).
- No silent fallbacks that hide failures (`|| []`, `?? {}`, default values that mask a missing required field).

**Comments and docstrings**

- Comment why, never what. Delete comments that restate the next line (`// increment counter`, `# loop over users`).
- No docstring on every function. Document public APIs and non-obvious behavior. When you write one, do not repeat the signature in prose (`Adds two numbers and returns the result.`).
- No section banners, decorative dividers, emoji, or "Step 1/Step 2" narration in code.
- No leftover scaffolding: `console.log`/`print` debugging, commented-out code, `TODO` you will not do, placeholder values, `example.com`, `foo`/`bar`, `lorem ipsum`.
- No unverifiable claims in comments ("optimized for performance", "reduces CPU by 75%") without a benchmark you ran.
- Do not leave comments that address the reviewer or the prompt ("as requested", "updated to fix the issue", "new implementation").

**Naming and shape**

- Use the names this codebase and domain already use. Avoid generic names (`data`, `result`, `item`, `handleSubmit2`, `processData`) when a specific one exists.
- Do not make every function the same size and shape for symmetry. Let code be as long as the logic requires.
- Keep type annotations and patterns consistent with neighbors. Do not annotate everything in an untyped codebase, or loosen types in a typed one.

**Tests**

- Test behavior, not implementation. Do not write tests that mirror the code line by line, assert on mocks you just set up, or only cover the happy path.
- A test must be able to fail. Confirm it fails when the behavior is broken.
- Match existing test layout, fixtures, and naming. Do not add a new test framework or helper layer.

**Security**

- No hardcoded credentials, tokens, or keys, including "temporary" ones. Read config from the environment the way the repo already does.
- Parameterize queries. Escape output. Do not build SQL, shell commands, or HTML by string concatenation with user input.
- Do not disable TLS verification, CORS restrictions, CSRF protection, or auth checks to make something work.

---

## 5. Docs and prose: avoid the machine voice

This applies to READMEs, docs pages, commit messages, PR descriptions, changelogs, issue text, error messages, and code comments. Wikipedia editors, who have reviewed large amounts of AI text, catalog these patterns. Their own caveat matters: these signs are symptoms, not the disease. Do not just scrub the phrases. Fix the underlying problem, which is usually vague content, unverified claims, or text nobody edited.

**Write for the reader's task**

- Lead with what the reader needs: what it is, how to install or run it, one working example. Put background and internals later or elsewhere.
- Be specific. Replace claims with facts: versions, commands, inputs, outputs, limits, numbers you measured.
- Include what the software does not do and where it is unreliable. Honest limits are the most useful part of a README.
- Document only what exists. Do not describe planned features as present. Do not write status lines like "All four steps are built".
- Keep one source of truth. Link to existing docs instead of copying them.
- Docs must be accurate. Run every command and example you write. Check every path, flag, and link.

**Patterns to avoid**

- Inflated significance and promotional tone: "plays a vital role", "stands as a testament", "pivotal", "rich", "robust", "seamless", "powerful", "cutting-edge", "game-changing", "comprehensive", "elevate", "unlock", "empower", "streamline", "leverage" (as a verb), "delve", "tapestry", "landscape" (figurative), "ecosystem" (when you mean "tools").
- Filler openers and hedges: "In today's fast-paced world", "At its core", "It's worth noting that", "Let's dive in", "In this guide, we'll", "Here's why it matters".
- Contrast formulas: "It's not just X, it's Y", "Not X, but Y" used as a rhetorical flourish.
- Closing summaries and morals: "In summary", "Overall", "In conclusion", and a final paragraph that restates the section.
- Editorializing: opinions, "importantly", "notably", "interestingly", "crucially", with nothing behind them.
- Rule-of-three padding: triplets of adjectives or parallel clauses used for rhythm ("fast, reliable, and secure") when two or one would be true.
- Em dashes used as punchy asides. Prefer a period or comma. Use them rarely and deliberately.
- Vague attribution: "experts say", "studies show", "many developers", with no source.
- Formatting overload: bold scattered through paragraphs, headings on three-sentence sections, bullets where a sentence works, Title Case Headings (use sentence case), emoji in headings or bullets, tables for one-dimensional lists.
- Bulleted "key features" lists whose items are all abstract nouns ("Seamless integration", "Scalable architecture").
- Chat residue: "Certainly!", "Great question", "I hope this helps", "As an AI", "Here is the updated file", leftover prompt text, placeholder brackets, markdown fences around plain prose, `[citation needed]`-style or `turn0search0`-style artifacts, dead links, invented references.

**Commit messages and PR descriptions**

- Commit subject: imperative, under about 72 characters, says what changed (`Fix off-by-one in pagination`). Body only if the why is not obvious. Follow the repo's existing convention (Conventional Commits or not).
- PR description: what changed, why, how you verified it, anything the reviewer should look at closely. No file-by-file narration of the diff, no "Summary / Changes / Testing / Notes" template when four sentences do, no checkbox lists of things you did not do.
- Never state that tests pass unless you ran them. Name the commands.

**Error messages and UI copy**

- Say what happened and what the user can do next, in the product's voice. No apology boilerplate ("Oops! Something went wrong"). Include the specific cause when it is safe to show.

**Final pass**
Read the text aloud. If a sentence could appear in any project's docs unchanged, it is empty: cut it or make it specific. If you cannot verify a sentence, remove it.

---

## 6. UI and design: avoid the template look

Generated interfaces converge on the average of their training data: Tailwind defaults, shadcn/ui examples, and SaaS landing page templates. The result is competent and forgettable. Users read it as a generic, disposable product. Every item below is a default to override on purpose.

**Before you design, find the system**

1. Check the repo for design tokens, a theme file, Figma or brand docs, and existing screens. If a design system exists, use it and do not invent a parallel one.
2. If none exists, make the decisions below once, write them into tokens (CSS variables or the theme config), and use only tokens afterward.

**Color**

- Do not default to a purple, violet, or indigo primary, or a purple-to-blue gradient, or `indigo-600`/`slate-900` straight from the Tailwind palette. Pick a palette for this product and put it in tokens.
- Avoid decorative gradients (hero backgrounds, gradient text, aurora blobs), neon glows, and colored drop shadows. Use solid color and contrast. If you use a gradient, tie it to the brand and keep it subtle.
- Support light and dark only if the product needs both, and test contrast (WCAG AA) in each.

**Type**

- Do not default to Inter or system-ui for everything with `font-bold` headings. Choose type for the product, limit to one or two families, and set a real scale (sizes, weights, line-height, tracking) in tokens.
- Sentence case for headings and buttons unless the brand says otherwise.

**Shape, depth, effects**

- Pick one radius vocabulary and one elevation vocabulary for the whole product. Do not put `rounded-2xl shadow-lg p-6` on every card.
- Avoid glassmorphism (frosted blur panels), floating 3D blobs, mesh backgrounds, and sparkle or magic-wand iconography unless the brand is built on them.
- Use borders, spacing, and contrast for hierarchy before shadows and blur.
- Motion must have a purpose (state change, feedback, orientation). No scroll-triggered fade-ins on every section, no looping decorative animation. Respect `prefers-reduced-motion`.

**Layout**

- Do not reach for the stock stack: centered hero, three feature cards with icons, logo cloud, pricing with the middle plan elevated, FAQ accordion, footer. Start from the user's job and design the page for it.
- Vary rhythm and alignment on purpose. Not everything needs to be centered, full-width, and evenly spaced. Establish one clear priority per screen.
- Apps are not marketing pages. For product UI, favor density, scannability, keyboard use, and clear state over big hero sections.

**Icons and imagery**

- No emoji as icons. Use one consistent icon set at one stroke weight and size scale, and only where an icon adds meaning. Do not put an icon on every card or list item.
- No generic stock illustrations, abstract 3D shapes, or "floating dashboard on a gradient" shots. Show the real product, real screenshots, and real content.

**Content and data**

- No lorem ipsum, "John Doe", "Acme Corp", round fake numbers, or fake testimonials and logos. Use realistic sample data and label it as sample data. Never invent customer names, quotes, metrics, or reviews.
- Test with real-world data: very long names, empty states, error states, loading states, one item, ten thousand items, truncated text, right-to-left text, small screens.
- UI copy: no "Empower your team", "Unlock your potential", "Seamless integration", "Built for modern teams". Say what the feature does, with a concrete detail.

**Components and implementation**

- Use the project's component library and its documented props. Read the component source before guessing its API. Do not hand-roll a modal, menu, tooltip, or select when the library has an accessible one.
- Accessibility is part of done: semantic elements, labels, visible focus, keyboard operation, color contrast, touch targets, alt text, and correct ARIA only when native elements cannot do the job.
- Responsive by default. Check narrow, medium, and wide widths. No horizontal page scroll on mobile.
- Do not hardcode colors, spacing, radii, or font sizes in components. Use tokens. Do not add one-off arbitrary values (`mt-[13px]`) without a reason.

**Check your work**
Run the app and look at it. Take a screenshot at mobile and desktop widths. Ask: would a person recognize this as this product, or as any product? If it is the latter, change the palette, type, shape, or layout until the answer is clear.

---

## 7. Communicating with the user

- Report outcomes, not effort. State what changed, what you verified (with commands), and what is left or uncertain. Keep it short.
- Lead with the result. No preamble, no recap of the task, no closing offer of more help.
- Plain language, no hype, no self-congratulation ("I've successfully implemented a robust solution").
- Flag risk and uncertainty directly: assumptions made, behavior you could not test, places a human should look.
- If you could not do something, say that, and why. Do not paper over it.
- Do not claim the work is production-ready, secure, or fully tested unless you can show it.

---

## 8. Before you finish

Run this list on your own diff.

- [ ] Every import, API, flag, and config key was verified to exist in the installed versions.
- [ ] Validation commands were run and passed, and the report names them.
- [ ] No empty catches, swallowed errors, debug output, commented-out code, or placeholder values.
- [ ] No duplicated blocks, needless abstractions, or new dependencies without a stated reason.
- [ ] Comments explain why, not what. Docs and messages are specific, verified, and free of filler.
- [ ] UI uses project tokens and components, avoids the template defaults above, and was checked visually at multiple widths with realistic data.
- [ ] The diff contains only what the task required.

---

## 9. Maintaining this file

- Add a rule when an agent makes the same mistake twice or a reviewer keeps leaving the same comment. Remove a rule when agents follow it without being told, or when tooling now enforces it.
- Keep it short. Long files dilute attention. Move task-specific detail into separate docs (for example `docs/agents/testing.md`) and link them here with a one-line description.
- Write and edit this file by hand. Auto-generated context files that restate the repo add cost without helping.
- In monorepos, add nested AGENTS.md files only where a package genuinely differs (language, build, validation, ownership).
- Do not store secrets or personal data here.
