// Pure parsing logic for the ProDiMo file types.
//
// This module must not import 'vscode': it is unit-tested in plain Node (node:test),
// see src/test/unit/. The providers in extension.ts convert the results to VS Code objects.

/** One entry of paramlist.json or lineselection.json. */
export interface ParamInfo {
    default: unknown;
    unit: string | null;
    type: string;
    desc: string | null;
    basename?: string | null;
    wiki: string[];
}

/** Parameter database: parameter (or key) name -> metadata. */
export type ParamDb = Record<string, ParamInfo>;

/** Base URL of the ProDiMo wiki; the wiki paths in the database are relative to it. */
export const WIKI_BASE_URL = 'https://prodimowiki.readthedocs.io/en/latest/';

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

/**
 * What the completion provider should offer.
 *
 * - `none`: nothing.
 * - `bool`: only `.true.` / `.false.` (a `.` was typed where a value is expected).
 * - `param`: parameter names, inserted without `!` (the `!` is already in the line).
 *   For Ctrl+Space, nameReplaceRange() gives the text to replace (e.g. a partly typed name).
 * - `paramWithBang`: parameter names, inserted as `! name` (Ctrl+Space with no `!` in the line).
 */
export type CompletionMode = 'none' | 'bool' | 'param' | 'paramWithBang';

/**
 * Decide what to complete for a cursor position in a Parameter.in-style line.
 *
 * @param lineText - The full text of the line.
 * @param character - The cursor column (0-based).
 * @param triggerKind - VS Code CompletionTriggerKind: 0 = invoked (Ctrl+Space),
 *   1 = trigger character, 2 = re-trigger for incomplete completions.
 * @param triggerCharacter - The character that triggered the completion, if any.
 * @returns The completion mode.
 */
export function completionMode(
    lineText: string,
    character: number,
    triggerKind: number,
    triggerCharacter?: string,
): CompletionMode {
    // '.' only completes the logical values, and only before any '!'
    if (triggerCharacter === '.') {
        return lineText.substring(0, character).includes('!') ? 'none' : 'bool';
    }

    let kind = triggerKind;
    const lastBangPos = lineText.substring(0, character).lastIndexOf('!');

    // Ctrl+Space with a '!' before the cursor: handle it as if '!' was typed,
    // but only if the cursor is in the name, i.e. only whitespace and a (partial) name
    // are between the '!' and the cursor (not in the unit or the description)
    if (kind === 0 && lastBangPos >= 0) {
        if (!PARTIAL_NAME.test(lineText.substring(lastBangPos + 1, character))) {
            return 'none';
        }
        kind = 1;
    }

    if (kind === 1) {
        // a real '!' trigger: no other '!' before the one just typed
        if (triggerKind !== 0) {
            if (character - 1 !== 0 && lineText.substring(0, character - 1).includes('!')) {
                return 'none';
            }
        }
        // no '!' after the cursor
        if (lineText.substring(character).includes('!')) {
            return 'none';
        }
    }

    return kind === 0 ? 'paramWithBang' : 'param';
}

/** Text between `!` and the cursor while the cursor is in the parameter name. */
const PARTIAL_NAME = /^\s*\w*$/;

/** Range in a line that a name completion replaces (columns, 0-based, end exclusive). */
export interface NameReplaceRange {
    start: number;
    end: number;
    /** True if the name starts directly after the `!`, so a space must be inserted. */
    needsSpace: boolean;
}

/**
 * For Ctrl+Space after a `!`: return the range of the (partial) parameter name to replace.
 *
 * The range starts after the `!` and its spaces, and ends at the end of the name, including
 * word characters right of the cursor. So Ctrl+Space on `! new_` replaces `new_`, and
 * Ctrl+Space in the middle of a name replaces the whole name.
 *
 * @param lineText - The full text of the line.
 * @param character - The cursor column (0-based).
 * @returns The range, or undefined if there is no `!` before the cursor or the cursor is not
 *   in the name.
 */
export function nameReplaceRange(lineText: string, character: number): NameReplaceRange | undefined {
    const bangPos = lineText.substring(0, character).lastIndexOf('!');
    if (bangPos < 0) {
        return undefined;
    }
    const between = lineText.substring(bangPos + 1, character);
    if (!PARTIAL_NAME.test(between)) {
        return undefined;
    }
    const spaces = between.length - between.trimStart().length;
    const start = bangPos + 1 + spaces;
    const end = character + (/^\w*/.exec(lineText.substring(character))![0].length);
    return { start, end, needsSpace: spaces === 0 };
}

/**
 * Build the label and the insert text of one parameter completion item.
 *
 * @param name - The parameter name.
 * @param param - The parameter metadata.
 * @param prefix - Text inserted before the name: `'! '` (mode `paramWithBang`), `' '` (mode `param`
 *   after a typed `!`), or `''` (the name replaces a nameReplaceRange()).
 * @param endOfLine - True if nothing follows the inserted name in the line; then the unit and the
 *   description are appended as `[unit]` and `: description`.
 * @param appendDescription - False: never append the unit and the description (LineSelection.in).
 * @returns The label and the text to insert.
 */
export function paramCompletionText(
    name: string,
    param: ParamInfo,
    prefix: string,
    endOfLine: boolean,
    appendDescription: boolean = true,
): { label: string; insertText: string } {
    const label = (prefix === '! ' ? '! ' : ' ') + name;
    let insertText = prefix + name + ' ';
    if (endOfLine && appendDescription) {
        if (param.unit) {
            insertText += '   [' + param.unit + '] ';
        }
        const desc = param.desc ?? '';
        if (desc.trim() !== '') {
            insertText += '   : ' + desc;
        }
    }
    return { label, insertText };
}

// ---------------------------------------------------------------------------
// Hover
// ---------------------------------------------------------------------------

/**
 * Return the parameter name under the cursor in a line like `<value>  ! <name>  ...`.
 *
 * @param lineText - The full text of the line.
 * @param character - The cursor column (0-based).
 * @returns The parameter name, or undefined if the cursor is not on the name or the line
 *   does not contain exactly one `! `.
 */
export function paramNameAt(lineText: string, character: number): string | undefined {
    const elements = lineText.split('! ');
    if (elements.length !== 2) {
        return undefined;
    }
    // cursor before the '!'
    if (elements[0].length > character) {
        return undefined;
    }
    const paramName = elements[1].trim().split(' ')[0];
    if (!paramName) {
        return undefined;
    }
    // cursor after the name
    if (paramName.length + elements[0].length + 2 < character) {
        return undefined;
    }
    return paramName;
}

/**
 * Build the Markdown text of the hover card for a parameter.
 *
 * @param param - The parameter metadata.
 * @param wikiBaseUrl - Base URL for the wiki links.
 * @returns Markdown with the description, the unit (if any) and links to the wiki pages.
 */
export function hoverMarkdown(param: ParamInfo, wikiBaseUrl: string = WIKI_BASE_URL): string {
    let text = (param.desc ?? '') + '\n\n';
    if (param.unit && param.unit.trim() !== '') {
        text += '**Unit:** ' + param.unit + '\n\n';
    }
    text += '**Wiki pages:**\n\n';
    for (const wiki of param.wiki) {
        text += '- [' + wiki.replace('.md', '') + '](' + wikiBaseUrl + wiki.replace('.md', '.html') + ')\n';
    }
    return text;
}

// ---------------------------------------------------------------------------
// Outline: Parameter.in sections and LineSelection.in blocks
// ---------------------------------------------------------------------------

/** A `--- Section name ---` line. */
export interface Section {
    name: string;
    line: number;
}

/**
 * Find the outline sections `--- text ---` (dashes on both sides) in a Parameter.in-style file.
 *
 * @param lines - The lines of the file.
 * @returns One entry per section line.
 */
export function findSections(lines: string[]): Section[] {
    const regex = /(^----*) \b(\S.*)\b (----*)$/;
    const sections: Section[] = [];
    lines.forEach((text, line) => {
        const result = regex.exec(text);
        if (result) {
            sections.push({ name: result[2], line });
        }
    });
    return sections;
}

/** One molecule block in a LineSelection.in file. */
export interface LineSelectionBlock {
    /** Molecule name (first token of the start line, quotes removed). */
    name: string;
    /** `name` (built-in molecule) or `custom_molecule`. */
    key: string;
    /** Line of `! name` / `! custom_molecule`. */
    start: number;
    /** Last line of the block (line before the next block, or last line of the file). */
    end: number;
}

/**
 * Find the molecule blocks in a LineSelection.in file.
 *
 * A block starts at a line with `! name` or `! custom_molecule`, the same keys that
 * ProDiMo's read_line_selection looks for. Lines that start with `---` or `***` are comments.
 *
 * @param lines - The lines of the file.
 * @returns The blocks in file order.
 */
export function findLineSelectionBlocks(lines: string[]): LineSelectionBlock[] {
    const regex = /^\s*(\S+)\s+! (name|custom_molecule)(\s|$)/;
    const blocks: LineSelectionBlock[] = [];
    lines.forEach((text, line) => {
        if (text.startsWith('---') || text.startsWith('***')) {
            return;
        }
        const result = regex.exec(text);
        if (!result) {
            return;
        }
        const previous = blocks.at(-1);
        if (previous) {
            previous.end = line - 1;
        }
        const name = result[1].replace(/^['"]|['"]$/g, '');
        blocks.push({ name, key: result[2], start: line, end: lines.length - 1 });
    });
    return blocks;
}

// ---------------------------------------------------------------------------
// Outline: ProDiMo log file
// ---------------------------------------------------------------------------

/** Symbol kind of a log outline node; extension.ts maps it to vscode.SymbolKind. */
export type LogNodeKind = 'class' | 'method' | 'variable' | 'event' | 'string';

/**
 * One node of the log outline.
 *
 * VS Code sorts the outline by the start of the range, then by its end, then by name.
 * `endLine` and `atLineStart` control this order for nodes on the same line.
 */
export interface LogNode {
    name: string;
    detail: string;
    kind: LogNodeKind;
    /** First line of the node; a click on the node jumps here. */
    line: number;
    /** Last line of the node's range (default: `line`). */
    endLine?: number;
    /** True: empty range at the start of `line`, so the node sorts before other nodes on that line. */
    atLineStart?: boolean;
    children: LogNode[];
}

/**
 * Build the outline of a ProDiMo log file.
 *
 * The first node is always `INIT` (line 0). INIT_* sections become its children until the line
 * ` total INIT CPU time`. After that, phases (chemistry, continuum RT, SED, line transfer, ...)
 * are top-level nodes. `INIT SYS ...` lines after INIT_HEATCOOL become children of INIT_HEATCOOL.
 * The line prefixes are exact strings from the ProDiMo output, including leading spaces.
 *
 * @param lines - The lines of the log file.
 * @returns The top-level nodes in file order.
 */
export function parseLogOutline(lines: string[]): LogNode[] {
    const node = (name: string, kind: LogNodeKind, line: number, detail: string = ''): LogNode =>
        ({ name, detail, kind, line, children: [] });

    const nodes: LogNode[] = [node('INIT', 'class', 0, 'section')];
    const init = nodes[0];

    let initDone = false;
    let heatcoolHook: LogNode | undefined = undefined;
    let chemistryHook: LogNode | undefined = undefined;
    let contRTHook: LogNode | undefined = undefined;

    // INIT sections (INIT INIT_ etc. Init_ Init, but not Initial)
    const regexInit = /^ {0,1}(INIT(?!ial)[ a-z0-9_]*)(?::|[ ])/i;
    const regexInitSys = /^ *(INIT SYS \S*) .../;

    for (let line = 0; line < lines.length; line++) {
        const text = lines[line];

        if (chemistryHook) {
            if (text.startsWith('   max element conservation error   :')) {
                nodes.push(node('CHEMISTRY END', 'class', line));
                chemistryHook = undefined;
                continue;
            }
        }
        else if (contRTHook) {
            if (text.startsWith(' RT total time=')) {
                nodes.push(node('CONTINUUM RT END', 'class', line));
                contRTHook = undefined;
                continue;
            }
        }
        else if (heatcoolHook) {
            const res = regexInitSys.exec(text);
            if (res) {
                heatcoolHook.children.push(node(res[1], 'variable', line));
                continue;
            }
        }

        const result = regexInit.exec(text);
        if (result) {
            if (initDone) {
                // INIT routines called again in iterative models: add them at top level
                nodes.push(node(result[1], 'class', line));
            }
            else {
                const sym = node(result[1], 'method', line);
                init.children.push(sym);
                heatcoolHook = result[1] === 'INIT_HEATCOOL' ? sym : undefined;
            }
        }
        if (text.startsWith(' total INIT CPU time')) {
            init.children.push(node('INIT END', 'method', line));
            initDone = true;
        }
        if (initDone) {
            if (text.startsWith(' CALCULATING MONOCHROMATIC FACE-ON SED ...')) {
                nodes.push(node('SED', 'class', line));
            }
            else if (text.startsWith(' CHEMISTRY AND ENERGY BALANCE ...') || text.startsWith(' CHEMISTRY ...')) {
                chemistryHook = node('CHEMISTRY START', 'class', line);
                nodes.push(chemistryHook);
            }
            else if (text.startsWith(' SOLUTION OF CONTINUUM RADIATIVE TRANSFER ...')) {
                contRTHook = node('CONTINUUM RT START', 'class', line);
                nodes.push(contRTHook);
            }
            else if (text.startsWith(' Starting line ray-tracing...')) {
                nodes.push(node('LINE TRANSFER', 'class', line));
            }
            // FIXME: check if this exists at all
            else if (text.startsWith(' DISK STRUCTURE: ...')) {
                nodes.push(node('DISK STRUCTURE', 'class', line));
            }
            else if (text.startsWith(' DUST STRUCTURE: ...')) {
                nodes.push(node('DUST STRUCTURE', 'class', line));
            }
            else if (text.startsWith(' CALC_OPAC')) {
                nodes.push(node('CALC OPAC', 'class', line));
            }
            else if (text.startsWith(' Molecular cloud model')) {
                nodes.push(node(text.trim().replace(/\s+/g, ' '), 'class', line));
            }
            else if (text.startsWith(' Computing molecular cloud abundances')) {
                nodes.push(node('MC ABDUNDANCES', 'class', line));
            }
            else if (text.startsWith('| finished disk ')) {
                nodes.push(node('FINISHED', 'class', line));
            }
        }
    }
    // INIT covers the init phase (up to its last section)
    const lastInitChild = init.children.at(-1);
    if (lastInitChild) {
        init.endLine = lastInitChild.line;
    }
    return nodes;
}

// ---------------------------------------------------------------------------
// Outline: warnings and errors in the ProDiMo log file
// ---------------------------------------------------------------------------

/** Maximum number of single lines listed under one group of repeated messages. */
export const MAX_MESSAGE_LINES = 100;

/** Upper-case keywords that mark a log line as a warning or an error (whole words only). */
const LOG_MESSAGE_TYPES: { name: string; regex: RegExp }[] = [
    { name: 'WARNINGS', regex: /\b(WARN|WARNING)\b/ },
    { name: 'ERRORS', regex: /\bERROR\b/ },
];

/** Numbers (integer, real, exponent with E or D), replaced to group repeated messages. */
const NUMBER = /[-+]?(\d+\.?\d*|\.\d+)([eEdD][-+]?\d+)?/g;

/** Return the text of a log line for display: leading '*' and spaces removed, spaces collapsed. */
function messageText(text: string): string {
    return text.replace(/^[\s*]+/, '').replace(/\s+/g, ' ').trim();
}

/**
 * Find the warning and error lines in a ProDiMo log and group repeated messages.
 *
 * A line is a warning if it contains the upper-case word WARN or WARNING, and an error if it
 * contains ERROR. A line with both appears in both lists. Lines whose text differs only in
 * numbers form one group, e.g. 57346 lines `*** WARNING tauUV(PAH) > tauUV(dust) at <x> <z>`.
 *
 * The result has one top node per type that occurs (`WARNINGS`, `ERRORS`), with an empty range
 * at the start of line 0, so that the outline shows them above `INIT` (which also starts at
 * line 0). Its detail is the number of lines. Its children are the
 * groups in order of their first line; a group points to its first line and has the count as
 * detail. A group with more than one line lists the lines as children (at most maxLines, then
 * one `… N more` entry).
 *
 * @param lines - The lines of the log file.
 * @param maxLines - Maximum number of lines listed per group.
 * @returns Zero, one or two top nodes.
 */
export function parseLogMessages(lines: string[], maxLines: number = MAX_MESSAGE_LINES): LogNode[] {
    const nodes: LogNode[] = [];
    for (const type of LOG_MESSAGE_TYPES) {
        const groups = new Map<string, number[]>();
        let total = 0;
        lines.forEach((text, line) => {
            if (!type.regex.test(text)) {
                return;
            }
            total++;
            const key = messageText(text).replace(NUMBER, '#');
            const group = groups.get(key);
            if (group) {
                group.push(line);
            }
            else {
                groups.set(key, [line]);
            }
        });
        if (total === 0) {
            continue;
        }

        const top: LogNode = {
            name: type.name, detail: String(total), kind: 'event', line: 0, atLineStart: true, children: [],
        };
        for (const groupLines of groups.values()) {
            const count = groupLines.length;
            const group: LogNode = {
                name: messageText(lines[groupLines[0]]),
                detail: count > 1 ? `${count}×` : `line ${groupLines[0] + 1}`,
                kind: 'string',
                line: groupLines[0],
                children: [],
            };
            if (count > 1) {
                for (const line of groupLines.slice(0, maxLines)) {
                    group.children.push({
                        name: `line ${line + 1}`, detail: messageText(lines[line]),
                        kind: 'variable', line, children: [],
                    });
                }
                if (count > maxLines) {
                    group.children.push({
                        name: `… ${count - maxLines} more`, detail: '',
                        kind: 'variable', line: groupLines[maxLines], children: [],
                    });
                }
            }
            top.children.push(group);
        }
        nodes.push(top);
    }
    return nodes;
}
