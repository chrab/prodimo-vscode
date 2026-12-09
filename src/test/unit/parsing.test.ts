// Unit tests for src/parsing.ts. They run in plain Node (no VS Code):
//   npm run test:unit
import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import {
    ParamDb,
    ParamInfo,
    completionMode,
    nameReplaceRange,
    paramCompletionText,
    paramNameAt,
    hoverMarkdown,
    findSections,
    findLineSelectionBlocks,
    parseLogOutline,
    parseLogMessages,
    LogNode,
} from '../../parsing';

// compiled to out/test/unit/, so the repository root is three levels up
const REPO_ROOT = path.resolve(__dirname, '../../..');
const FIXTURES = path.join(REPO_ROOT, 'src', 'test', 'fixtures');

/** Read a fixture file and split it into lines. */
function fixtureLines(name: string): string[] {
    return fs.readFileSync(path.join(FIXTURES, name), 'utf8').split(/\r?\n/);
}

/** Read a parameter database from the repository root. */
function readDb(name: string): ParamDb {
    return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, name), 'utf8'));
}

const MSTAR: ParamInfo = {
    default: 1.0, unit: 'Msun', type: 'float', desc: 'stellar mass', basename: null,
    wiki: ['userguide/star.md', 'userguide/beginnersguide.md'],
};
const NODESC: ParamInfo = {
    default: false, unit: null, type: 'bool', desc: null, basename: null, wiki: [],
};

describe('completionMode', () => {
    test("'.' before any '!' completes logical values", () => {
        assert.equal(completionMode('.', 1, 1, '.'), 'bool');
    });
    test("'.' after a '!' completes nothing", () => {
        assert.equal(completionMode('1.0  ! a.', 9, 1, '.'), 'none');
    });
    test("typed '!' completes names without '!'", () => {
        assert.equal(completionMode('1.0  !', 6, 1, '!'), 'param');
    });
    test("typed '!' as first character completes names", () => {
        assert.equal(completionMode('!', 1, 1, '!'), 'param');
    });
    test("second '!' in the line completes nothing", () => {
        assert.equal(completionMode('1.0 ! a !', 9, 1, '!'), 'none');
    });
    test("'!' after the cursor completes nothing", () => {
        assert.equal(completionMode('!x ! foo', 1, 1, '!'), 'none');
    });
    test("Ctrl+Space without '!' completes names with '!'", () => {
        assert.equal(completionMode('1.0  ', 5, 0), 'paramWithBang');
    });
    test("Ctrl+Space after '!' and only spaces completes names without '!'", () => {
        assert.equal(completionMode('1.0  !  ', 8, 0), 'param');
    });
    test("Ctrl+Space after '! partialname' completes names", () => {
        assert.equal(completionMode('1.0 ! Mst', 9, 0), 'param');
        assert.equal(completionMode('.true.   ! new_', 15, 0), 'param');
    });
    test("Ctrl+Space in a name with text after it completes names", () => {
        assert.equal(completionMode('1.0 ! Mst  [Msun]', 9, 0), 'param');
    });
    test('Ctrl+Space in the unit or description completes nothing', () => {
        assert.equal(completionMode('1.0 ! Mstar [Msun]', 13, 0), 'none');
        assert.equal(completionMode('1.0 ! Mstar : stellar', 18, 0), 'none');
    });
    test('re-trigger for incomplete completions completes names', () => {
        assert.equal(completionMode('1.0 ! Ms', 8, 2), 'param');
    });
});

describe('nameReplaceRange', () => {
    test("partial name after '! '", () => {
        assert.deepEqual(nameReplaceRange('.true.   ! new_', 15), { start: 11, end: 15, needsSpace: false });
    });
    test("partial name directly after '!'", () => {
        assert.deepEqual(nameReplaceRange('.true.   !new_', 14), { start: 10, end: 14, needsSpace: true });
    });
    test('cursor in the middle of a name: the whole name is replaced', () => {
        assert.deepEqual(nameReplaceRange('1.0 ! Mstar [Msun]', 9), { start: 6, end: 11, needsSpace: false });
    });
    test("only spaces after '!': insert at the cursor", () => {
        assert.deepEqual(nameReplaceRange('1.0  !  ', 8), { start: 8, end: 8, needsSpace: false });
        assert.deepEqual(nameReplaceRange('1.0  !', 6), { start: 6, end: 6, needsSpace: true });
    });
    test("no '!' before the cursor", () => {
        assert.equal(nameReplaceRange('1.0  ', 5), undefined);
    });
    test('cursor in the unit', () => {
        assert.equal(nameReplaceRange('1.0 ! Mstar [Msun]', 13), undefined);
    });
});

describe('paramCompletionText', () => {
    test("with '!' and not at end of line: name only", () => {
        assert.deepEqual(paramCompletionText('Mstar', MSTAR, '! ', false),
            { label: '! Mstar', insertText: '! Mstar ' });
    });
    test('at end of line: unit and description are appended', () => {
        assert.deepEqual(paramCompletionText('Mstar', MSTAR, ' ', true),
            { label: ' Mstar', insertText: ' Mstar    [Msun]    : stellar mass' });
    });
    test('replacing a partial name: no prefix', () => {
        assert.deepEqual(paramCompletionText('Mstar', MSTAR, '', false),
            { label: ' Mstar', insertText: 'Mstar ' });
    });
    test('LineSelection.in: no description, also at end of line', () => {
        assert.deepEqual(paramCompletionText('Mstar', MSTAR, ' ', true, false),
            { label: ' Mstar', insertText: ' Mstar ' });
    });
    test('null unit and null description are left out', () => {
        assert.deepEqual(paramCompletionText('flag', NODESC, ' ', true),
            { label: ' flag', insertText: ' flag ' });
    });
});

describe('paramNameAt', () => {
    const line = '1.0    ! Mstar   [Msun] : stellar mass';
    test('cursor on the name', () => {
        assert.equal(paramNameAt(line, 10), 'Mstar');
    });
    test('cursor at the end of the name', () => {
        assert.equal(paramNameAt(line, 14), 'Mstar');
    });
    test('cursor on the value', () => {
        assert.equal(paramNameAt(line, 2), undefined);
    });
    test('cursor after the name', () => {
        assert.equal(paramNameAt(line, 20), undefined);
    });
    test("line with two '! '", () => {
        assert.equal(paramNameAt('1 ! a ! b', 4), undefined);
    });
    test("line without '! '", () => {
        assert.equal(paramNameAt('just text', 2), undefined);
    });
});

describe('hoverMarkdown', () => {
    test('description, unit and wiki links', () => {
        const text = hoverMarkdown(MSTAR, 'https://wiki/');
        assert.ok(text.startsWith('stellar mass\n\n'));
        assert.ok(text.includes('**Unit:** Msun'));
        assert.ok(text.includes('- [userguide/star](https://wiki/userguide/star.html)'));
    });
    test('null description and unit', () => {
        const text = hoverMarkdown(NODESC, 'https://wiki/');
        assert.ok(!text.includes('null'));
        assert.ok(!text.includes('**Unit:**'));
    });
});

describe('findSections', () => {
    test('only lines with dashes on both sides', () => {
        const lines = ['--- First ---', '.true. ! x', '--- not a section', '----- Second block -----'];
        assert.deepEqual(findSections(lines), [
            { name: 'First', line: 0 },
            { name: 'Second block', line: 3 },
        ]);
    });
    test('sections in LineSelection.in fixture', () => {
        assert.deepEqual(findSections(fixtureLines('LineSelection.in')).map(s => s.name),
            ['Custom molecules', 'Built-in molecules']);
    });
});

describe('findLineSelectionBlocks', () => {
    const lines = fixtureLines('LineSelection.in');
    const blocks = findLineSelectionBlocks(lines);

    test('one block per name / custom_molecule, comment lines ignored', () => {
        assert.deepEqual(blocks.map(b => [b.name, b.key]), [
            ['C2H6_C', 'custom_molecule'],
            ['HCN-hfs_C', 'custom_molecule'],
            ['CO2_H', 'name'],
        ]);
    });
    test('blocks end on the line before the next block, the last one at the end of the file', () => {
        assert.deepEqual(blocks.map(b => [b.start, b.end]), [
            [4, 10],
            [11, 14],
            [15, lines.length - 1],
        ]);
    });
    test('no blocks in a file without molecules', () => {
        assert.deepEqual(findLineSelectionBlocks(['*** comment', '']), []);
    });
    test('LineSelection.out: number lines and default comment lines', () => {
        const out = [
            '1                ! number ',
            'C+               ! name ',
            '.true.           ! active ',
            '*** NLTE         ! method (default)',
            '*** "C+_Lambda_KAMP.dat"    ! file (default)',
            '---------------------------------------------',
            '',
            '100              ! number ',
            'CH+L_C           ! custom_molecule ',
            '"./ch+_rovib.dat"    ! file ',
        ];
        assert.deepEqual(findLineSelectionBlocks(out).map(b => [b.name, b.key, b.start, b.end]), [
            ['C+', 'name', 1, 7],
            ['CH+L_C', 'custom_molecule', 8, 9],
        ]);
    });
});

describe('parseLogOutline', () => {
    const nodes = parseLogOutline(fixtureLines('prodimo.log'));
    const names = (list: LogNode[]) => list.map(n => n.name);

    test('top-level nodes', () => {
        assert.deepEqual(names(nodes), [
            'INIT',
            'CALC OPAC',
            'CONTINUUM RT START',
            'INIT_AGAIN',
            'CONTINUUM RT END',
            'SED',
            'CHEMISTRY START',
            'INIT_MCFOST',
            'CHEMISTRY END',
            'LINE TRANSFER',
            'FINISHED',
        ]);
    });
    test('INIT sections are children of INIT, Initial is not a section', () => {
        assert.deepEqual(names(nodes[0].children), [
            'INIT INTERFACE2D read_i2D_old',
            'INIT_ELEMENTS',
            'INIT_SPECIES',
            'INIT_HEATCOOL',
            'INIT_GRID',
            'INIT END',
        ]);
    });
    test('INIT SYS lines are children of INIT_HEATCOOL', () => {
        const heatcool = nodes[0].children.find(n => n.name === 'INIT_HEATCOOL')!;
        assert.deepEqual(names(heatcool.children), ['INIT SYS HCN_H', 'INIT SYS C+']);
        assert.ok(heatcool.children.every(n => n.kind === 'variable'));
    });
    test('INIT range covers the init phase, up to INIT END', () => {
        const initEnd = nodes[0].children.at(-1)!;
        assert.equal(initEnd.name, 'INIT END');
        assert.equal(nodes[0].endLine, initEnd.line);
    });
    test('empty log has only the INIT node', () => {
        assert.deepEqual(names(parseLogOutline([''])), ['INIT']);
    });
});

describe('parseLogMessages', () => {
    const lines = fixtureLines('prodimo.log');
    const nodes = parseLogMessages(lines);
    const names = (list: LogNode[]) => list.map(n => n.name);

    test('WARNINGS and ERRORS top nodes at the start of line 0, with the number of lines', () => {
        assert.deepEqual(nodes.map(n => [n.name, n.detail, n.line, n.atLineStart]), [
            ['WARNINGS', '4', 0, true],
            ['ERRORS', '1', 0, true],
        ]);
    });
    test('messages that differ only in numbers are grouped; lower case and plural are ignored', () => {
        assert.deepEqual(nodes[0].children.map(n => [n.name, n.detail, n.line]), [
            ['WARNING: SED based on non-iterated T-profile', 'line 12', 11],
            ['WARNING tauUV(PAH) > tauUV(dust) at 1.23E+01 4.56E-02', '3×', 12],
        ]);
    });
    test('a group lists its lines; a single message has no children', () => {
        const [single, group] = nodes[0].children;
        assert.deepEqual(single.children, []);
        assert.deepEqual(group.children.map(n => [n.name, n.line]), [
            ['line 13', 12], ['line 14', 13], ['line 15', 14],
        ]);
    });
    test('error line', () => {
        assert.deepEqual(names(nodes[1].children),
            ['ERROR: Could not find file: pd1_version3/line_shielding_functions/CH3+/photodissociation_ISRF']);
        assert.equal(nodes[1].children[0].line, 28);
    });
    test("more lines than maxLines: '… N more' entry points to the first line not listed", () => {
        const group = parseLogMessages(lines, 2)[0].children[1];
        assert.deepEqual(group.children.map(n => [n.name, n.line]), [
            ['line 13', 12], ['line 14', 13], ['… 1 more', 14],
        ]);
    });
    test('WARN is a warning; no nodes without warnings or errors', () => {
        assert.deepEqual(names(parseLogMessages([' WARN: x'])), ['WARNINGS']);
        assert.deepEqual(parseLogMessages(['all fine', 'warning in lower case']), []);
    });
});

describe('parameter databases', () => {
    for (const name of ['paramlist.json', 'lineselection.json']) {
        test(`${name}: every entry has type and a wiki list`, () => {
            const db = readDb(name);
            assert.ok(Object.keys(db).length > 0);
            for (const [key, param] of Object.entries(db)) {
                assert.equal(typeof param.type, 'string', `type of ${key}`);
                assert.ok(Array.isArray(param.wiki), `wiki of ${key}`);
            }
        });
    }

    const fortranFile = path.join(REPO_ROOT, '..', 'prodimo', 'src_develop', 'init_heatcool.f');
    test('lineselection.json has the same keys as read_line_selection in ProDiMo',
        { skip: fs.existsSync(fortranFile) ? false : 'ProDiMo source not found next to this repository' },
        () => {
            const source = fs.readFileSync(fortranFile, 'utf8');
            const start = source.indexOf('subroutine read_line_selection');
            const end = source.indexOf('end subroutine read_line_selection');
            // the keys are the case labels case ('<key>') of the main loop (number, name,
            // custom_molecule) and of read_keyword (all block keys)
            const fortranKeys = [...source.slice(start, end).matchAll(/case \('(\w+)'\)/gi)]
                .map(m => m[1]);
            assert.deepEqual(Object.keys(readDb('lineselection.json')).sort(), [...new Set(fortranKeys)].sort());
        });
});
