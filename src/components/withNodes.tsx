import { Fragment, type ReactNode } from 'react';

/**
 * Translated text with React nodes in its `{placeholders}` — a number in bold, a key in a `.kbd` —
 * so the sentence stays one `t()` key and each Language puts them where its word order wants them.
 * Pass the text without `vars` (`t('{count} days selected')`) so the placeholders are still there.
 */
export function withNodes(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return text
    .split(/\{(\w+)\}/)
    .map((part, i) => (i % 2 ? <Fragment key={i}>{nodes[part]}</Fragment> : part));
}
