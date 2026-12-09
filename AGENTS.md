# AGENTS.md

Guidance for coding agents that work in this repository.

## Project

`prodimo-vscode` is a VS Code extension ("ProDiMo - Tools", publisher `chrab`).
It adds editor support for three file types of the ProDiMo thermo-chemical disk code:

| Language ID    | Files                | Features                                       |
|----------------|----------------------|------------------------------------------------|
| `prodimoparam` | `*.in` (`Parameter.in`) | TextMate highlighting, outline, completion, hover |
| `prodimolinesel` | `LineSelection*.in`, `LineSelection*.out` | Same as `prodimoparam`, with its own keys (completion without description); outline per molecule |
| `prodimolog`   | `*prodimo*.log`      | Outline only                                   |

The extension has no commands, settings, or runtime dependencies.
`activationEvents` is empty: VS Code activates it from the `contributes.languages` entries.

## Commands

```bash
npm ci                    # install dev dependencies
npm run check-types       # tsc --noEmit
npm run lint              # eslint src
npm run compile           # check-types + lint + esbuild (dev build, sourcemaps) -> dist/extension.js
npm run package           # check-types + lint + esbuild --production (minified)
npm run watch             # esbuild watch + tsc watch in parallel
npm run test:unit         # unit tests (src/test/unit/) in plain Node with node:test, no VS Code needed
npm test                  # integration tests: pretest (compile-tests, compile, lint) + vscode-test
npx vscode-test --grep "<pattern>"   # run a subset of integration tests (run `npm run pretest` first)
npm run update-paramlist  # regenerate paramlist.json from ../prodimo.wiki (see below)
```

Run `npm run check-types`, `npm run lint` and `npm run test:unit` after every change to `src/`.
They must pass.

There are two kinds of tests:

- **Unit tests** (`src/test/unit/*.test.ts`, `node:test`): test the pure functions in
  `src/parsing.ts`. They run in plain Node in well under a second. Add a test here for every
  change to the parsing logic. Test input files are in `src/test/fixtures/`.
- **Integration tests** (`src/test/*.test.ts`, mocha via `vscode-test`): only for things that need
  VS Code (language detection by file name, provider registration). They need the VS Code test host,
  which downloads VS Code into `.vscode-test/` and needs a display, so they fail in a headless
  sandbox. `.vscode-test.mjs` only picks up `out/test/*.test.js`, not the unit tests.

To try the extension by hand, use the "Extension" launch configuration in `.vscode/launch.json` (F5).

## Layout

```plaintext
src/parsing.ts                    all parsing logic, no 'vscode' import (unit-tested)
src/extension.ts                  provider registration; converts parsing results to VS Code objects
src/test/unit/parsing.test.ts     unit tests (node:test)
src/test/fixtures/                test input files (LineSelection.in, prodimo.log excerpt)
src/test/extension.test.ts        integration tests for LineSelection.in (language, completion, hover, outline)
syntaxes/prodimoparam.tmLanguage.json   TextMate grammar for Parameter.in
syntaxes/prodimolinesel.tmLanguage.json only includes text.prodimoparam
language-configuration.json       comments (***), brackets, folding for prodimoparam and prodimolinesel
language-configuration-log.json   empty config for prodimolog
paramlist.json                    parameter database (generated, do not edit by hand)
lineselection.json                LineSelection.in keys (hand-written, same schema as paramlist.json)
esbuild.js                        bundler: src/extension.ts -> dist/extension.js (CJS, vscode external)
.vscodeignore                     files excluded from the .vsix
.github/workflows/                publish jobs for VS Code Marketplace and Open VSX
.github/copilot-instructions.md   older agent notes; keep in sync with this file
```

Build output (`dist/`, `out/`), `node_modules/`, and `*.vsix` files are git-ignored.
The `.vsix` files in the repository root are local build artifacts.

## Architecture

`src/parsing.ts` must not import `vscode`. It holds the logic as pure functions on strings
(`completionMode`, `paramCompletionText`, `paramNameAt`, `hoverMarkdown`, `findSections`,
`findLineSelectionBlocks`, `parseLogOutline`). The provider classes in `src/extension.ts`
only call these functions and build `CompletionItem`, `Hover` and `DocumentSymbol` objects.
New logic goes into `parsing.ts`, with unit tests.

`activate()` registers these providers:

- `ParameterDocumentSymbolProvider` (`prodimoparam`): one outline entry per line that matches
  `^----* <text> ----*$`. Dashes are required on **both** sides.
- `ParameterNameCompletionProvider` (`prodimoparam`): trigger characters `!` and `.`.
  - `.` with no `!` before the cursor: suggests only `.true.` / `.false.`.
  - `!` (`triggerKind === 1`): suggests parameter names, insert text starts with a space.
  - Ctrl+Space (`triggerKind === 0`) without `!` before the cursor: suggests `! <name>`.
  - Ctrl+Space after a `!`, with the cursor in the (partial) name (`.true.  ! new_`): suggests names;
    the item `range` (from `nameReplaceRange()`) replaces the partial name, `filterText` is the plain name.
    Ctrl+Space in the unit or the description suggests nothing.
  - No suggestions if a second `!` is on the line.
  - At end of line, the insert text also adds `[unit]` and `: description`.
- `ParameterHoverProvider` (`prodimoparam`): on `! <name>`, shows `desc`, unit, and wiki links.
  Wiki links use `https://prodimowiki.readthedocs.io/en/latest/` + the `wiki` path with `.md` -> `.html`.
- `LineSelectionSymbolProvider` (`prodimolinesel`): one outline entry per molecule block, which starts
  at a `! name` or `! custom_molecule` line and ends before the next block.
- For `prodimolinesel`, `activate()` also registers `ParameterDocumentSymbolProvider` and new instances of
  the completion and hover providers with `lineselection.json` instead of `paramlist.json`.
- `LogDocumentSymbolProvider` (`prodimolog`): builds the outline from fixed line prefixes in the
  ProDiMo log. A top-level `INIT` symbol is always first; `INIT*` sections (regex, case-insensitive,
  not `Initial`) become its children until ` total INIT CPU time`. After that, phases such as
  CHEMISTRY, CONTINUUM RT, SED, LINE TRANSFER, CALC_OPAC, and molecular-cloud steps are top-level.
  `INIT SYS ...` lines after `INIT_HEATCOOL` become children of that section.
  Before these nodes, `parseLogMessages()` adds `WARNINGS` / `ERRORS` nodes. VS Code sorts the outline
  by range start, then range end, then name. So these nodes get an empty range at the start of line 0
  (`atLineStart`), and `INIT` spans line 0 to `INIT END` (`endLine`); this keeps them above `INIT`.
  The nodes list lines with the upper-case words `WARN`/`WARNING` or `ERROR`. Lines that differ
  only in numbers are grouped (one child per group, count as detail, at most `MAX_MESSAGE_LINES` = 100
  lines listed per group), because some logs contain >50 000 identical warnings.
  `package.json` sets `outline.collapseItems: alwaysCollapse` for `prodimolog`.

The log matching uses exact strings from ProDiMo output, including leading spaces.
If ProDiMo changes a log message, the matching string here must change too.
The ProDiMo source tree is usually at `../prodimo/`.

## Parameter database (`paramlist.json`)

The completion and hover providers take the JSON file name as a constructor argument and read it
synchronously via `context.asAbsolutePath(dbFile)`. Entry schema:

```json
"Mstar": { "default": 1.0, "unit": "Msun", "type": "float", "desc": "stellar mass",
           "basename": null, "wiki": ["userguide/star.md"] }
```

`desc` and `unit` can be `null`; the code handles both.

The file is generated by `../prodimo.wiki/paramsindex.py`. That script needs the `prodimo` conda
environment and the ProDiMo source in `../prodimo/`. `npm run update-paramlist` runs the script and
copies the result here. Fix wrong parameter data in ProDiMo or in the wiki, not in this file.

## Line selection keys (`lineselection.json`)

Hand-written. The keys must match the `INDEX(line,"! <key> ")` checks in `read_line_selection`
(`../prodimo/src_develop/init_heatcool.f`). If ProDiMo adds or removes a key there, update this file.
`bandSelection`, `waveSelection` and `ESelection` take a count N; the next N lines hold the ranges.

`language-configuration.json` and the grammar are shared, so changes to them affect both languages.
`filenamePatterns` takes priority over `extensions`, so `LineSelection*.in` does not become `prodimoparam`.

## `Parameter.in` format

```plaintext
<value>    ! <paramname>    [<unit>]   : description text
--- Section name ---        (outline section; also a comment)
*** comment line
```

The TextMate grammar and the providers both depend on this structure (`! ` with one space before the name).

## Code style

- TypeScript `strict`, target ES2022, module Node16.
- ESLint rules (warnings): `curly`, `eqeqeq`, `semi`, `no-throw-literal`, import naming camelCase/PascalCase.
- 4-space indentation in `src/extension.ts`.
- esbuild bundles `src/extension.ts` and `src/parsing.ts` into one file.
- Do not add runtime dependencies unless necessary. The extension imports only `vscode` and `fs`.

## Release

1. Update `CHANGELOG.md` (and `README.md` for user-visible features).
2. `npm version patch` (or `minor`): bumps `package.json`, commits, and tags `v<version>`.
3. Push the commit and tag, then publish a GitHub release for the tag.
4. The release triggers `publish-marketplace.yml` and `publish-openvsx.yml`. Both use OIDC
   trusted publishing (no stored tokens), check that the tag equals `v` + `package.json` version,
   and run `vsce package` (which runs `vscode:prepublish` -> `npm run package`).

Each workflow file has comments with the one-time setup for its registry and GitHub environment.
