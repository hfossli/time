import { Keyboard, X } from 'lucide-react';
import { Fragment } from 'react';
import { modKey } from '../hooks.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';

const GROUPS: [string, [string, string[]][]][] = [
  [
    'General',
    [
      ['Command menu', [modKey, 'K']],
      ['Track time (on the day under the pointer)', ['C']],
      ['New private note (on the day under the pointer)', ['N']],
      ['Save / new line in a private note', ['↵', '/', '⇧', '↵']],
      ['Start / stop timer', ['S']],
      ['Changes: scrub back through everything', ['H']],
      ['Undo / redo', [modKey, 'Z', '/', modKey, '⇧', 'Z']],
      ['Keyboard shortcuts', ['?']],
    ],
  ],
  [
    'Navigation',
    [
      ['Month · Week · Day · Table · Reports', ['1', '2', '3', '4', '5']],
      ['Today', ['T']],
      ['Previous / next period', ['[', ']']],
      ['Previous / next month (month view)', ['scroll']],
      ['Previous / next week or day', ['⇧', '+ scroll']],
    ],
  ],
  [
    'Table',
    [
      ['Move / extend selection', ['←↑↓→', '⇧']],
      ['Edit cell', ['↵', '/', 'F2', '/', 'type']],
      ['Copy · cut · paste (Excel / Sheets)', [modKey, 'C', 'X', 'V']],
      ['Select all (copies with header row)', [modKey, 'A']],
      ['Fill every selected cell', ['type', '+', '↵']],
      ['Toggle Billable / Locked of selected rows', ['Space', '/', '↵']],
      ['Fill down', [modKey, 'D']],
      ['Clear selected cells', ['⌫']],
      ['Delete selected rows', [modKey, '⌫']],
    ],
  ],
  [
    'Calendar',
    [
      ['Track a time range (also across days)', ['drag']],
      ['Track hours on a day (week: header, month: cell)', ['click', '/', 'drag']],
      ['Collect days in the month view, track on release', ['⇧', '+ drag']],
      ['Move / resize entry', ['drag']],
      ['Days in the track dialog: same keys as the table', ['←↑↓→', 'type', '⌫']],
      ['Select several entries (then delete)', ['Ctrl', '/', modKey, '+ drag']],
      ['Quick menu (delete)', ['right-click']],
    ],
  ],
];

export function ShortcutsDialog() {
  return (
    <Modal onClose={closeDialog} narrow label="Keyboard shortcuts">
      <div className="dialog-head">
        <span className="crumb">
          <Keyboard size={12} />
          Keyboard shortcuts
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="dialog-body" style={{ paddingBottom: 20 }}>
        <div className="shortcut-list">
          {GROUPS.map(([group, rows]) => (
            <Fragment key={group}>
              <div className="shortcut-group">{group}</div>
              {rows.map(([label, keys]) => (
                <Fragment key={label}>
                  <span>{label}</span>
                  <span>
                    {keys.map((k, i) =>
                      k === '/' ? (
                        <span key={i} style={{ color: 'var(--text-4)', margin: '0 4px' }}>
                          or
                        </span>
                      ) : (
                        <span key={i} className="kbd">
                          {k}
                        </span>
                      ),
                    )}
                  </span>
                </Fragment>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </Modal>
  );
}
