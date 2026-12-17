import { Check, Columns3 } from 'lucide-react';
import { useState } from 'react';
import { paintToggle } from '../paintToggle.ts';
import { Popover } from './Popover.tsx';

interface Props<K extends string> {
  columns: readonly { key: K; title: string }[];
  hidden: readonly K[];
  /** Shows (`true`) or hides a column; may refuse (e.g. to keep one shown). */
  onSet: (key: K, shown: boolean) => void;
  onShowAll: () => void;
}

/**
 * The toolbar's "Columns" button and its menu: a checkbox per column — click, or press and drag over
 * several to set them the same way — and Show all. Used by the Table and the Reports tables.
 */
export function ColumnsMenu<K extends string>({ columns, hidden, onSet, onShowAll }: Props<K>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        className="btn sm"
        aria-expanded={anchor !== null}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        title="Show or hide columns"
      >
        <Columns3 size={14} />
        {hidden.length ? `Columns · ${hidden.length} hidden` : 'Columns'}
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={200}>
          <div className="tv-columns" role="group" aria-label="Columns">
            {columns.map((col) => {
              const shown = !hidden.includes(col.key);
              return (
                <div
                  key={col.key}
                  className="tv-column-toggle"
                  role="checkbox"
                  aria-checked={shown}
                  aria-label={col.title}
                  tabIndex={0}
                  {...paintToggle('columns', shown, (on) => onSet(col.key, on))}
                  onKeyDown={(e) => {
                    if (e.key !== ' ' && e.key !== 'Enter') return;
                    e.preventDefault();
                    onSet(col.key, !shown);
                  }}
                >
                  <span className={`tv-check ${shown ? 'on' : ''}`} aria-hidden>
                    {shown && <Check size={11} strokeWidth={3} />}
                  </span>
                  {col.title}
                </div>
              );
            })}
            {hidden.length > 0 && (
              <button className="btn sm" onClick={onShowAll}>
                Show all
              </button>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
