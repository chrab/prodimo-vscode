import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'chrab.prodimo-vscode';

const LINESEL_CONTENT = [
    '*** test file ***',
    'CH3+_C     ! custom_molecule',
    '15         ! mass',
    '1          ! waveSelection',
    '4 30',
    "'HITRAN2020/CH3+.par' ! file",
    '-------------------------------------------------------',
    'CO2_H      ! name',
    '1          ! bandSelection',
    "'0 0 0 01' '0 1 1 01'",
    'HCN_H      ! ',
    'CO2_H      ! custom_m',
    '',
].join('\n');

/** Write content to a new temporary directory and open it as a text document. */
async function openTempFile(fileName: string, content: string): Promise<vscode.TextDocument> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prodimo-vscode-test-'));
    const filePath = path.join(dir, fileName);
    fs.writeFileSync(filePath, content);
    return vscode.workspace.openTextDocument(filePath);
}

/** Return the names of all symbols, including children. */
function symbolNames(symbols: vscode.DocumentSymbol[]): string[] {
    return symbols.flatMap(s => [s.name, ...symbolNames(s.children ?? [])]);
}

suite('LineSelection.in', () => {
    let doc: vscode.TextDocument;

    suiteSetup(async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)!.activate();
        doc = await openTempFile('LineSelection.in', LINESEL_CONTENT);
    });

    test('lineselection.json has desc and wiki for every key', () => {
        const extPath = vscode.extensions.getExtension(EXTENSION_ID)!.extensionPath;
        const db = JSON.parse(fs.readFileSync(path.join(extPath, 'lineselection.json'), 'utf8'));
        const keys = Object.keys(db);
        assert.ok(keys.includes('custom_molecule'));
        assert.ok(keys.includes('name'));
        for (const key of keys) {
            assert.strictEqual(typeof db[key].desc, 'string', `desc of ${key}`);
            assert.ok(Array.isArray(db[key].wiki), `wiki of ${key}`);
        }
    });

    test('LineSelection.in gets the prodimolinesel language', () => {
        assert.strictEqual(doc.languageId, 'prodimolinesel');
    });

    test('Parameter.in keeps the prodimoparam language', async () => {
        const paramDoc = await openTempFile('Parameter.in', '1.0  ! Mstar\n');
        assert.strictEqual(paramDoc.languageId, 'prodimoparam');
    });

    test('completion after ! offers LineSelection keys only', async () => {
        const line = 10; // 'HCN_H      ! '
        const position = new vscode.Position(line, doc.lineAt(line).text.length);
        const list = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider', doc.uri, position);
        const labels = list.items.map(item =>
            (typeof item.label === 'string' ? item.label : item.label.label).trim());
        assert.ok(labels.includes('custom_molecule'), 'custom_molecule missing');
        assert.ok(labels.includes('bandSelection'), 'bandSelection missing');
        assert.ok(!labels.includes('Mstar'), 'Parameter.in key Mstar offered');
    });

    test('Ctrl+Space on a partly typed name replaces the partial name', async () => {
        const line = 11; // 'CO2_H      ! custom_m'
        const text = doc.lineAt(line).text;
        const position = new vscode.Position(line, text.length);
        const list = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider', doc.uri, position);
        const item = list.items.find(i => i.filterText === 'custom_molecule');
        assert.ok(item, 'custom_molecule missing');
        const range = item.range as vscode.Range;
        assert.strictEqual(range.start.character, text.indexOf('custom_m'));
        assert.strictEqual(range.end.character, text.length);
        // LineSelection.in: only the key, no description (also at the end of the line)
        assert.strictEqual(String(item.insertText), 'custom_molecule ');
    });

    test('hover on ! mass shows the LineSelection description', async () => {
        const position = new vscode.Position(2, doc.lineAt(2).text.indexOf('mass') + 1);
        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
            'vscode.executeHoverProvider', doc.uri, position);
        const text = hovers.flatMap(h => h.contents.map(c =>
            typeof c === 'string' ? c : c.value)).join('\n');
        assert.ok(text.includes('Molecular mass'), `unexpected hover: ${text}`);
    });

    test('outline has one entry per molecule block', async () => {
        const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
            'vscode.executeDocumentSymbolProvider', doc.uri);
        const names = symbolNames(symbols);
        assert.ok(names.includes('CH3+_C'), `CH3+_C missing in ${names}`);
        assert.ok(names.includes('CO2_H'), `CO2_H missing in ${names}`);
    });
});
