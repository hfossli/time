/** Getting a grid of cells out: to the clipboard (Excel / Google Sheets) or as a CSV download. */

import { toHtmlTable, toTsv, type Grid } from './lib/tsv.ts';

/** Copies a grid whose first row is a header, as TSV plus an HTML table (Sheets keeps the columns). */
export async function copyGrid(grid: Grid): Promise<void> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([toTsv(grid)], { type: 'text/plain' }),
        'text/html': new Blob([toHtmlTable(grid, { header: true })], { type: 'text/html' }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(toTsv(grid));
  }
}

export function toCsv(grid: Grid): string {
  return grid
    .map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\r\n');
}

/** Downloads a grid as a UTF-8 CSV (with a BOM, so Excel reads æøå right). */
export function downloadCsv(grid: Grid, filename: string): void {
  const url = URL.createObjectURL(new Blob(['﻿', toCsv(grid)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
