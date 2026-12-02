/**
 * Clipboard grid format shared by Excel, Google Sheets, Numbers and LibreOffice:
 * tab-separated cells, newline-separated rows. A cell containing a tab, newline or leading quote
 * is wrapped in double quotes with inner quotes doubled.
 */

export type Grid = string[][];

export function parseTsv(text: string): Grid {
  const input = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (input === '') return [];
  const rows: Grid = [];
  let row: string[] = [];
  let i = 0;

  while (i <= input.length) {
    let cell: string;
    if (input[i] === '"') {
      const quoted = readQuoted(input, i);
      if (quoted) {
        cell = quoted.value;
        i = quoted.next;
      } else {
        // A stray quote at the start of an unquoted cell, e.g. `"Hello` – take it literally.
        const end = nextDelimiter(input, i);
        cell = input.slice(i, end);
        i = end;
      }
    } else {
      const end = nextDelimiter(input, i);
      cell = input.slice(i, end);
      i = end;
    }
    row.push(cell);
    const delimiter = input[i];
    i++;
    if (delimiter !== '\t') {
      rows.push(row);
      row = [];
      if (delimiter === undefined) break;
    }
  }
  return rows;
}

function nextDelimiter(s: string, from: number): number {
  for (let i = from; i < s.length; i++) if (s[i] === '\t' || s[i] === '\n') return i;
  return s.length;
}

/** Returns null when the quoted cell isn't terminated by a delimiter. */
function readQuoted(s: string, start: number): { value: string; next: number } | null {
  let value = '';
  let i = start + 1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') {
      if (s[i + 1] === '"') {
        value += '"';
        i += 2;
        continue;
      }
      const after = s[i + 1];
      return after === undefined || after === '\t' || after === '\n'
        ? { value, next: i + 1 }
        : null;
    }
    value += ch;
    i++;
  }
  return null;
}

function quoteCell(cell: string): string {
  return /[\t\n\r]|^"/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function toTsv(grid: Grid): string {
  return grid.map((row) => row.map(quoteCell).join('\t')).join('\n');
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HTML flavor for the clipboard; Google Sheets and Excel prefer it and it keeps multi-line cells intact. */
export function toHtmlTable(grid: Grid, options: { header?: boolean } = {}): string {
  const rows = grid.map((row, r) => {
    const tag = options.header && r === 0 ? 'th' : 'td';
    const cells = row.map((c) => `<${tag}>${escapeHtml(c).replace(/\n/g, '<br>')}</${tag}>`);
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<meta charset="utf-8"><table>${rows.join('')}</table>`;
}

/** Turns cells into a rectangle; spreadsheet rows can have differing lengths. */
export function normalizeGrid(grid: Grid): Grid {
  const width = Math.max(0, ...grid.map((r) => r.length));
  return grid.map((r) => [...r, ...Array.from({ length: width - r.length }, () => '')]);
}
