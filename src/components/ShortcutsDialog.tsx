import { Keyboard, X } from 'lucide-react';
import { Fragment } from 'react';
import { modKey } from '../hooks.ts';
import { t } from '../lib/i18n.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';

const GROUPS: [string, [string, string[]][]][] = [
  [
    t('General'),
    [
      [t('Command menu'), [modKey, 'K']],
      [t('Track time (on the day under the pointer)'), ['C']],
      [t('New private note (on the day under the pointer)'), ['N']],
      [t('Save / new line in a private note'), ['↵', '/', '⇧', '↵']],
      [t('Changes: scrub back through everything'), ['H']],
      [t('Undo / redo'), [modKey, 'Z', '/', modKey, '⇧', 'Z']],
      [t('Keyboard shortcuts'), ['?']],
    ],
  ],
  [
    t('Navigation'),
    [
      [t('Month · Week · Day · Table · Reports'), ['1', '2', '3', '4', '5']],
      [t('Today'), ['T']],
      [t('Previous / next period'), ['[', ']']],
      [t('Previous / next month (month view)'), [t('scroll')]],
      [t('Previous / next week or day'), ['⇧', t('+ scroll')]],
    ],
  ],
  [
    t('Table'),
    [
      [t('Move / extend selection'), ['←↑↓→', '⇧']],
      [t('Edit cell'), ['↵', '/', 'F2', '/', t('type')]],
      [t('Copy · cut · paste (Excel / Sheets)'), [modKey, 'C', 'X', 'V']],
      [t('Select all (copies with header row)'), [modKey, 'A']],
      [t('Fill every selected cell'), [t('type'), '+', '↵']],
      [t('Toggle Billable / Locked of selected rows'), [t('Space'), '/', '↵']],
      [t('Fill down'), [modKey, 'D']],
      [t('Clear selected cells'), ['⌫']],
      [t('Delete selected rows'), [modKey, '⌫']],
    ],
  ],
  [
    t('Calendar'),
    [
      [t('Track a time range (also across days)'), [t('drag')]],
      [t('Track hours on a day (week: header, month: cell)'), [t('click'), '/', t('drag')]],
      [t('Collect days in the month view, track on release'), ['⇧', t('+ drag')]],
      [t('Move / resize entry'), [t('drag')]],
      [t('Days in the track dialog: same keys as the table'), ['←↑↓→', t('type'), '⌫']],
      [t('Select several entries (then delete)'), ['Ctrl', '/', modKey, t('+ drag')]],
      [t('Quick menu (delete)'), [t('right-click')]],
    ],
  ],
];

export function ShortcutsDialog() {
  return (
    <Modal onClose={closeDialog} narrow label={t('Keyboard shortcuts')}>
      <div className="dialog-head">
        <span className="crumb">
          <Keyboard size={12} />
          {t('Keyboard shortcuts')}
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label={t('Close')}>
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
                          {t('or')}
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
