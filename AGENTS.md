# AGENTS.md

Guidance for coding agents that work in this repository.

## Project

`prodimo-vscode` is a VS Code extension ("ProDiMo - Tools", publisher `chrab`).
It adds editor support for two file types of the ProDiMo thermo-chemical disk code:

| Language ID    | Files                | Features                                       |
|----------------|----------------------|------------------------------------------------|
| `prodimoparam` | `*.in` (`Parameter.in`) | TextMate highlighting, outline, completion, hover |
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
npm test                  # pretest (compile-tests, compile, lint) + vscode-test
npx vscode-test --grep "<pattern>"   # run a subset of tests (run `npm run pretest` first)
npm run update-paramlist  # regenerate paramlist.json from ../prodimo.wiki (see below)
```

Run `npm run check-types` and `npm run lint` after every change to `src/`.
Both must pass with no output.

Tests need the VS Code test host (`@vscode/test-electron`). Do not run them with plain `mocha`:
the `vscode` module exists only inside the test host. The test host downloads VS Code into
`.vscode-test/` and needs a display, so it can fail in a headless sandbox.

To try the extension by hand, use the "Extension" launch configuration in `.vscode/launch.json` (F5).

## Layout

```plaintext
src/extension.ts                  all extension code (single file)
src/test/extension.test.ts        placeholder test only
syntaxes/prodimoparam.tmLanguage.json   TextMate grammar for Parameter.in
language-configuration.json       comments (***), brackets, folding for prodimoparam
language-configuration-log.json   empty config for prodimolog
paramlist.json                    parameter database (generated, do not edit by hand)
esbuild.js                        bundler: src/extension.ts -> dist/extension.js (CJS, vscode external)
.vscodeignore                     files excluded from the .vsix
.github/workflows/                publish jobs for VS Code Marketplace and Open VSX
.github/copilot-instructions.md   older agent notes; keep in sync with this file
```

Build output (`dist/`, `out/`), `node_modules/`, and `*.vsix` files are git-ignored.
The `.vsix` files in the repository root are local build artifacts.

## Architecture (`src/extension.ts`)

`activate()` registers four providers:

- `ParameterDocumentSymbolProvider` (`prodimoparam`): one outline entry per line that matches
  `^----* <text> ----*$`. Dashes are required on **both** sides.
- `ParameterNameCompletionProvider` (`prodimoparam`): trigger characters `!` and `.`.
  - `.` with no `!` before the cursor: suggests only `.true.` / `.false.`.
  - `!` (`triggerKind === 1`): suggests parameter names, insert text starts with a space.
  - Ctrl+Space (`triggerKind === 0`): suggests `! <name>`. If the line already has a `!`
    with only whitespace after it, the provider handles it as a `!` trigger.
  - No suggestions if a second `!` is on the line.
  - At end of line, the insert text also adds `[unit]` and `: description`.
  - The cache fields `completionItems0` / `completionItems1` exist but are unused (code is commented out).
- `ParameterHoverProvider` (`prodimoparam`): on `! <name>`, shows `desc`, unit, and wiki links.
  Wiki links use `https://prodimowiki.readthedocs.io/en/latest/` + the `wiki` path with `.md` -> `.html`.
- `LogDocumentSymbolProvider` (`prodimolog`): builds the outline from fixed line prefixes in the
  ProDiMo log. A top-level `INIT` symbol is always first; `INIT*` sections (regex, case-insensitive,
  not `Initial`) become its children until ` total INIT CPU time`. After that, phases such as
  CHEMISTRY, CONTINUUM RT, SED, LINE TRANSFER, CALC_OPAC, and molecular-cloud steps are top-level.
  `INIT SYS ...` lines after `INIT_HEATCOOL` become children of that section.

The log matching uses exact strings from ProDiMo output, including leading spaces.
If ProDiMo changes a log message, the matching string here must change too.
The ProDiMo source tree is usually at `../prodimo/`.

## Parameter database (`paramlist.json`)

Both the completion and hover providers read `paramlist.json` synchronously in their constructors
via `context.asAbsolutePath('paramlist.json')`. Entry schema:

```json
"Mstar": { "default": 1.0, "unit": "Msun", "type": "float", "desc": "stellar mass",
           "basename": null, "wiki": ["userguide/star.md"] }
```

`desc` can be `null`. The completion provider replaces `null` with `""`; the hover provider does not.

The file is generated by `../prodimo.wiki/paramsindex.py`. That script needs the `prodimo` conda
environment and the ProDiMo source in `../prodimo/`. `npm run update-paramlist` runs the script and
copies the result here. Fix wrong parameter data in ProDiMo or in the wiki, not in this file.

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
- Keep all code in `src/extension.ts` unless a change clearly needs a new module; esbuild bundles it anyway.
- Do not add runtime dependencies unless necessary. Only `vscode`, `fs`, and `path` are imported now.

## Release

1. Update `CHANGELOG.md` (and `README.md` for user-visible features).
2. `npm version patch` (or `minor`): bumps `package.json`, commits, and tags `v<version>`.
3. Push the commit and tag, then publish a GitHub release for the tag.
4. The release triggers `publish-marketplace.yml` and `publish-openvsx.yml`. Both use OIDC
   trusted publishing (no stored tokens), check that the tag equals `v` + `package.json` version,
   and run `vsce package` (which runs `vscode:prepublish` -> `npm run package`).

Each workflow file has comments with the one-time setup for its registry and GitHub environment.
