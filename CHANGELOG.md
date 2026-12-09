# Change Log

All notable changes to the "prodimoparam" extension will be documented in this file.

## [Unreleased]

- Change: `LineSelection.in` completion inserts only the key, without the description.
- Change: Hover texts updated for the new `LineSelection.in` rules of ProDiMo (allowed keys for built-in molecules, optional `iso`/`mass`, `method` also for built-in molecules); new key `number`.
- Feature: `LineSelection.out` files use the LineSelection.in language mode.

## [0.4.0] - 01.12.2026

- Feature: Auto-completion, hover tooltips and outline for `LineSelection.in` files.
- Feature: The log file outline shows `WARNINGS` and `ERRORS` nodes at the top; repeated messages are grouped.
- Feature: Syntax highlighting for single-quoted strings (e.g. HITRAN band selections).
- Bugfix: `Ctrl+Space` now completes a partly typed parameter name after `!` (e.g. `.true.  ! new_`).
- Change: Requires VS Code 1.125.0 or newer (was 1.104.0).

## [0.3.x] - 06.12.2025

- Feature: Added some more outline symbols (e.g. CALC_OPAC)
- Bugfix: Enhance log symbol recognition for chemistry and add finished block.
- Feature: added hover tooltips support for parameters.

    Shows the description, unit and a list of wikipages, where this parameter is documented.
