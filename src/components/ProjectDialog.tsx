import { Check, FolderKanban, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { PROJECT_COLORS } from '../../shared/types.ts';
import { CURRENCIES, defaultCurrency, parseRate } from '../lib/money.ts';
import {
  createProject,
  deleteProject,
  projectByName,
  updateProject,
  useData,
} from '../store/data.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';
import { t } from '../lib/i18n.ts';

export function ProjectDialog({ projectId }: { projectId: string | null }) {
  const projects = useData((s) => s.projects);
  const existing = projectId ? projects.get(projectId) : undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [color, setColor] = useState(
    existing?.color ?? PROJECT_COLORS[projects.size % PROJECT_COLORS.length],
  );
  const [rateText, setRateText] = useState(existing?.rate == null ? '' : String(existing.rate));
  const [currency, setCurrency] = useState(
    existing?.currency ?? defaultCurrency(projects.values()),
  );
  const [error, setError] = useState<string | null>(null);
  const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES];

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return setError(t('Give the project a name'));
    const clash = projectByName(trimmed);
    if (clash && clash.id !== existing?.id)
      return setError(t('A project with that name already exists'));
    const rate = parseRate(rateText);
    if (rate === undefined) return setError(t('The hourly rate should be a number, like 1250'));
    if (existing) updateProject({ ...existing, name: trimmed, color, rate, currency });
    else createProject(trimmed, { color, rate, currency });
    closeDialog();
  };

  return (
    <Modal onClose={closeDialog} narrow label={existing ? t('Edit project') : t('New project')}>
      <div className="dialog-head">
        <span className="crumb">
          <FolderKanban size={12} />
          {existing ? t('Edit project') : t('New project')}
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label={t('Close')}>
          <X size={15} />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="dialog-body">
          <input
            className="dialog-title-input"
            autoFocus
            placeholder={t('Project name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label={t('Project name')}
          />
          <div className="field-row" style={{ marginTop: 12 }}>
            <label>{t('Color')}</label>
            <div className="swatches">
              {PROJECT_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  className="swatch"
                  style={{ '--c': c } as React.CSSProperties}
                  aria-pressed={c === color}
                  aria-label={c}
                  onClick={() => setColor(c)}
                >
                  {c === color && <Check size={12} strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>
          <div className="field-row">
            <label htmlFor="project-rate">{t('Hourly rate')}</label>
            <div className="rate-field">
              <input
                id="project-rate"
                className="input"
                inputMode="decimal"
                placeholder={t('No rate')}
                value={rateText}
                onChange={(e) => setRateText(e.target.value)}
                aria-describedby="project-rate-hint"
              />
              <select
                className="input"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                aria-label={t('Currency')}
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="per">{t('per hour')}</span>
            </div>
            <span className="field-hint" id="project-rate-hint">
              {t('Billable time × rate gives the amount in Reports.')}
            </span>
          </div>
          {error && <div className="dialog-error">{error}</div>}
        </div>
        <div className="dialog-foot">
          {existing && (
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                deleteProject(existing.id);
                closeDialog();
              }}
            >
              <Trash2 size={14} />
              {t('Delete')}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeDialog}>
            {t('Cancel')}
          </button>
          <button type="submit" className="btn primary">
            {existing ? t('Save') : t('Create project')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
