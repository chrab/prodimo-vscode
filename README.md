# ProDiMo - VS Code Tools

A VS Code extension that might make working with ProDiMo a bit easier.

## Features

<p align="center">
    <img src="images/anim.gif" alt="Animated GIF showing the ProDiMo VS Code Tools extension: a short looping preview highlighting the extension icon and brief UI interactions. Environment: displayed in a code editor window. Text shown: ProDiMo VS Code Tools. Tone: informative and technical." width="90%" />
</p>

### Editing Parameter.in files

- Syntax highlighting for the comments, parameter names, values and units.
- Auto-completion for parameter names. Just press `!` or `Ctrl+Space` to see the suggestions
- Outline-View support. Just put some text between `---` and `---` to create a section in the outline view.

    Just do something like this:

    ```prodimoparam
    --- This will appear in the outline ---
    .true.     ! stop_after_init 


    --- Another block of parameters ---
    .false.    ! some Parameter 

    --- This will not appear in the outline, it is just an ordinary comment

    ```

### Editing LineSelection.in files

Files named `LineSelection.in` (or `LineSelection*.in`) and `LineSelection.out` (ProDiMo writes it in the same format; it can be used as `LineSelection.in` for the next model) use the "ProDiMo LineSelection.in" language mode.
For a file with another name, select this mode by hand (click the language name in the status bar).

- Same syntax highlighting as for `Parameter.in`.
- Auto-completion and hover tooltips for the line selection keys (e.g. `custom_molecule`, `bandSelection`, `ESelection`). In contrast to `Parameter.in`, the completion inserts only the key, without the description.
- Outline-View support: each molecule block (`! name` or `! custom_molecule`) appears in the outline.

### Outline-View for ProDiMo log files

If you open a log file produced by ProDiMo VS code will show the "structure" in the outline-view. The file has to have the extension `.log` and `prodimo` needs to be in the filename (e.g. `my_prodimo.log` or just `prodimo.log`); then VS code should automatically use the ProDiMo log file outline provider.

At the top of the outline, the nodes `WARNINGS` and `ERRORS` list all lines with `WARN`/`WARNING` or `ERROR` (upper case). Repeated messages that differ only in numbers are grouped and show how often they occur. Click an entry to jump to the line.

For log files the outline starts collapsed (only the top level is shown). To change this, set `"outline.collapseItems": "alwaysExpand"` for `[prodimolog]` in your settings.

## Requirements

 No particular requirements, I know of.

## Extension Settings

No particular settings are needed for this extension.

## Known Issues

It is my very first VS Code extension, so there are probably issues.
The auto-completion is still a bit basic, and buggy.

