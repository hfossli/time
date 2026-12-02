import { describe, expect, it } from 'vitest';
import { normalizeGrid, parseTsv, toHtmlTable, toTsv } from './tsv.ts';

describe('parseTsv', () => {
  it('splits rows and cells', () => {
    expect(parseTsv('a\tb\nc\td')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('ignores one trailing newline and handles CRLF (Excel on Windows)', () => {
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps empty cells and empty rows', () => {
    expect(parseTsv('a\t\tc\n\nx\t')).toEqual([['a', '', 'c'], [''], ['x', '']]);
  });

  it('reads quoted cells with newlines, tabs and escaped quotes', () => {
    expect(parseTsv('"line 1\nline 2"\t"say ""hi"""\tplain\n"a\tb"\tz')).toEqual([
      ['line 1\nline 2', 'say "hi"', 'plain'],
      ['a\tb', 'z'],
    ]);
  });

  it('treats a lone leading quote as literal text', () => {
    expect(parseTsv('"Hello\tworld')).toEqual([['"Hello', 'world']]);
    expect(parseTsv('5" screen\tok')).toEqual([['5" screen', 'ok']]);
  });

  it('returns nothing for empty input', () => {
    expect(parseTsv('')).toEqual([]);
    expect(parseTsv('\n')).toEqual([]);
  });
});

describe('toTsv', () => {
  it('quotes only when needed and round-trips', () => {
    const grid = [
      ['Date', 'Description'],
      ['2026-12-01', 'Multi\nline'],
      ['2026-12-02', '"Quoted" start'],
      ['2026-12-03', 'inner "quote"'],
      ['2026-12-04', 'tab\there'],
    ];
    const tsv = toTsv(grid);
    expect(tsv.split('\n')[0]).toBe('Date\tDescription');
    expect(tsv).toContain('"Multi\nline"');
    expect(tsv).toContain('inner "quote"');
    expect(parseTsv(tsv)).toEqual(grid);
  });
});

describe('toHtmlTable', () => {
  it('escapes content and marks the header row', () => {
    const html = toHtmlTable(
      [
        ['A', 'B'],
        ['<b>', 'x\ny'],
      ],
      { header: true },
    );
    expect(html).toContain('<tr><th>A</th><th>B</th></tr>');
    expect(html).toContain('<td>&lt;b&gt;</td><td>x<br>y</td>');
  });
});

describe('normalizeGrid', () => {
  it('pads ragged rows', () => {
    expect(normalizeGrid([['a'], ['b', 'c']])).toEqual([
      ['a', ''],
      ['b', 'c'],
    ]);
  });
});
