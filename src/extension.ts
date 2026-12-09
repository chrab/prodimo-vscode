// VS Code providers for ProDiMo files.
//
// The parsing logic lives in parsing.ts (no 'vscode' import, unit-tested in plain Node).
// This file only registers the providers and converts the results to VS Code objects.
import * as vscode from 'vscode';
import { DocumentSymbol } from 'vscode';
import * as fs from 'fs';
import {
    ParamDb,
    LogNode,
    LogNodeKind,
    completionMode,
    nameReplaceRange,
    paramCompletionText,
    paramNameAt,
    hoverMarkdown,
    findSections,
    findLineSelectionBlocks,
    parseLogOutline,
    parseLogMessages,
} from './parsing';


/** Called by VS Code when the extension is activated (on opening a ProDiMo file). */
export function activate(context: vscode.ExtensionContext) {

    // Parameter.in
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(
            { scheme: 'file', language: 'prodimoparam' },
            new ParameterDocumentSymbolProvider()
        ),
        vscode.languages.registerCompletionItemProvider(
            { scheme: 'file', language: 'prodimoparam' },
            new ParameterNameCompletionProvider(context, 'paramlist.json'),
            '!', '.'
        ),
        vscode.languages.registerHoverProvider('prodimoparam', new ParameterHoverProvider(context, 'paramlist.json'))
    );

    // LineSelection.in: same file format as Parameter.in, but with its own set of keys
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(
            { scheme: 'file', language: 'prodimolinesel' },
            new ParameterDocumentSymbolProvider()
        ),
        vscode.languages.registerDocumentSymbolProvider(
            { scheme: 'file', language: 'prodimolinesel' },
            new LineSelectionSymbolProvider()
        ),
        vscode.languages.registerCompletionItemProvider(
            { scheme: 'file', language: 'prodimolinesel' },
            new ParameterNameCompletionProvider(context, 'lineselection.json', false),
            '!', '.'
        ),
        vscode.languages.registerHoverProvider('prodimolinesel', new ParameterHoverProvider(context, 'lineselection.json'))
    );

    // ProDiMo log files
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(
            { scheme: 'file', language: 'prodimolog' },
            new LogDocumentSymbolProvider()
        )
    );
}

/** Return all lines of a document as strings. */
function documentLines(document: vscode.TextDocument): string[] {
    const lines: string[] = [];
    for (let line = 0; line < document.lineCount; line++) {
        lines.push(document.lineAt(line).text);
    }
    return lines;
}

/** Read a parameter database (paramlist.json or lineselection.json) from the extension root. */
function readParamDb(context: vscode.ExtensionContext, dbFile: string): ParamDb {
    return JSON.parse(fs.readFileSync(context.asAbsolutePath(dbFile), 'utf8'));
}

/**
 * Completion for parameter names (after `!` or with Ctrl+Space) and for `.true.` / `.false.`
 * (after `.`). See completionMode() in parsing.ts for the rules.
 */
class ParameterNameCompletionProvider implements vscode.CompletionItemProvider {
    private paramList: ParamDb;
    private appendDescription: boolean;

    /**
     * @param context - The extension context, used to find the JSON file.
     * @param dbFile - The JSON file with the parameter metadata, relative to the extension root.
     * @param appendDescription - Append the unit and the description after an inserted name at the
     *   end of a line (Parameter.in: true, LineSelection.in: false).
     */
    constructor(context: vscode.ExtensionContext, dbFile: string, appendDescription: boolean = true) {
        this.paramList = readParamDb(context, dbFile);
        this.appendDescription = appendDescription;
    }

    provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
        context: vscode.CompletionContext): vscode.CompletionItem[] {

        const line = document.lineAt(position);
        const mode = completionMode(line.text, position.character, context.triggerKind, context.triggerCharacter);

        if (mode === 'none') {
            return [];
        }
        if (mode === 'bool') {
            const itemTrue = new vscode.CompletionItem('.true.', vscode.CompletionItemKind.Value);
            itemTrue.insertText = 'true. ';
            const itemFalse = new vscode.CompletionItem('.false.', vscode.CompletionItemKind.Value);
            itemFalse.insertText = 'false.     ';
            return [itemTrue, itemFalse];
        }

        const withBang = (mode === 'paramWithBang');
        // Ctrl+Space after a '!': replace the (partial) name, e.g. 'new_' in '.true.  ! new_'
        const replace = (context.triggerKind === vscode.CompletionTriggerKind.Invoke && !withBang)
            ? nameReplaceRange(line.text, position.character) : undefined;
        let prefix = withBang ? '! ' : ' ';
        let range: vscode.Range | undefined = undefined;
        let endOfLine = (position.character === line.range.end.character);
        if (replace) {
            prefix = replace.needsSpace ? ' ' : '';
            range = new vscode.Range(position.line, replace.start, position.line, replace.end);
            endOfLine = (line.text.substring(replace.end).trim() === '');
        }

        const items: vscode.CompletionItem[] = [];
        for (const [name, param] of Object.entries(this.paramList)) {
            const { label, insertText } = paramCompletionText(
                name, param, prefix, endOfLine, this.appendDescription);
            const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Variable);
            item.detail = (param.desc ?? '') + '\n';
            item.documentation = new vscode.MarkdownString(
                `- **Type:** ${param.type}\n- **Default:** ${param.default}\n- **Unit:** [${param.unit}]`);
            item.insertText = insertText;
            if (range) {
                item.range = range;
                item.filterText = name; // VS Code filters the text in range (e.g. 'new_') against it
            }
            items.push(item);
        }
        if (withBang) {
            // Ctrl+Space without '!': a value is also possible here
            items.push(new vscode.CompletionItem('.true.', vscode.CompletionItemKind.Value));
            items.push(new vscode.CompletionItem('.false.', vscode.CompletionItemKind.Value));
        }
        return items;
    }
}

/** Outline for `--- Section name ---` lines. */
class ParameterDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    public provideDocumentSymbols(
        document: vscode.TextDocument,
        token: vscode.CancellationToken): vscode.DocumentSymbol[] {
        return findSections(documentLines(document)).map(section => {
            const range = document.lineAt(section.line).range;
            return new DocumentSymbol(section.name, 'block', vscode.SymbolKind.Method, range, range);
        });
    }
};

/** Hover card (description, unit, wiki links) for the parameter name after `! `. */
class ParameterHoverProvider implements vscode.HoverProvider {
    private paramList: ParamDb;

    /**
     * @param context - The extension context, used to find the JSON file.
     * @param dbFile - The JSON file with the parameter metadata, relative to the extension root.
     */
    constructor(context: vscode.ExtensionContext, dbFile: string) {
        this.paramList = readParamDb(context, dbFile);
    }

    provideHover(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken): vscode.ProviderResult<vscode.Hover> {
        const paramName = paramNameAt(document.lineAt(position).text, position.character);
        if (!paramName) {
            return undefined;
        }
        const paramInfo = this.paramList[paramName];
        if (!paramInfo) {
            return undefined;
        }
        return new vscode.Hover(hoverMarkdown(paramInfo));
    }
};

/** Outline for LineSelection.in files: one entry per molecule block. */
class LineSelectionSymbolProvider implements vscode.DocumentSymbolProvider {
    public provideDocumentSymbols(
        document: vscode.TextDocument,
        token: vscode.CancellationToken): vscode.DocumentSymbol[] {
        return findLineSelectionBlocks(documentLines(document)).map(block => {
            const startRange = document.lineAt(block.start).range;
            const range = new vscode.Range(startRange.start, document.lineAt(block.end).range.end);
            return new DocumentSymbol(block.name, block.key, vscode.SymbolKind.Class, range, startRange);
        });
    }
};

const LOG_SYMBOL_KIND: Record<LogNodeKind, vscode.SymbolKind> = {
    class: vscode.SymbolKind.Class,
    method: vscode.SymbolKind.Method,
    variable: vscode.SymbolKind.Variable,
    event: vscode.SymbolKind.Event,
    string: vscode.SymbolKind.String,
};

/** Outline for ProDiMo log files. See parseLogMessages() and parseLogOutline() in parsing.ts. */
class LogDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    public provideDocumentSymbols(
        document: vscode.TextDocument,
        token: vscode.CancellationToken): vscode.DocumentSymbol[] {
        const toSymbol = (node: LogNode): vscode.DocumentSymbol => {
            const lineRange = document.lineAt(node.line).range;
            let range = new vscode.Range(lineRange.start, document.lineAt(node.endLine ?? node.line).range.end);
            let selectionRange = lineRange;
            if (node.atLineStart) {
                range = selectionRange = new vscode.Range(lineRange.start, lineRange.start);
            }
            const symbol = new DocumentSymbol(node.name, node.detail, LOG_SYMBOL_KIND[node.kind], range, selectionRange);
            symbol.children = node.children.map(toSymbol);
            return symbol;
        };
        const lines = documentLines(document);
        // WARNINGS and ERRORS first, then the phases of the run
        return [...parseLogMessages(lines), ...parseLogOutline(lines)].map(toSymbol);
    }
};

/** Called by VS Code when the extension is deactivated. */
export function deactivate() { }
