import { Check, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useProjectList } from '../hooks.ts';
import { createProject } from '../store/data.ts';
import { Popover } from './Popover.tsx';
import { language, t } from '../lib/i18n.ts';

interface Props {
  anchor: HTMLElement;
  value: string | null;
  onSelect: (projectId: string | null) => void;
  onClose: () => void;
}

type Item =
  | { kind: 'none' }
  | { kind: 'project'; id: string; name: string; color: string }
  | { kind: 'create'; name: string };

export function ProjectPicker({ anchor, value, onSelect, onClose }: Props) {
  const projects = useProjectList();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const matches = projects
      .filter((p) => p.name.toLowerCase().includes(q))
      .map((p): Item => ({ kind: 'project', id: p.id, name: p.name, color: p.color }));
    const list: Item[] = q ? matches : [{ kind: 'none' }, ...matches];
    if (q && !projects.some((p) => p.name.toLowerCase() === q))
      list.push({ kind: 'create', name: query.trim() });
    return list;
  }, [projects, query]);

  const choose = (item: Item) => {
    if (item.kind === 'none') onSelect(null);
    else if (item.kind === 'project') onSelect(item.id);
    else onSelect(createProject(item.name).id);
    onClose();
  };

  return (
    <Popover anchor={anchor} onClose={onClose} width={260}>
      <input
        className="search"
        autoFocus
        placeholder={t('Set project…')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (items[active]) choose(items[active]);
          }
        }}
      />
      <div className="menu-list" role="listbox">
        {items.map((item, i) => (
          <button
            key={item.kind === 'project' ? item.id : item.kind}
            className="menu-item"
            data-active={i === active}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(item)}
          >
            {item.kind === 'none' && (
              <>
                <span className="dot none" />
                <span className="grow">{t('No project')}</span>
                {value === null && <Check size={14} />}
              </>
            )}
            {item.kind === 'project' && (
              <>
                <span className="dot" style={{ '--c': item.color } as React.CSSProperties} />
                <span className="grow">{item.name}</span>
                {value === item.id && <Check size={14} />}
              </>
            )}
            {item.kind === 'create' && (
              <>
                <Plus size={14} />
                <span className="grow">
                  {language === 'ja' ? (
                    <>
                      プロジェクト「<strong>{item.name}</strong>」を作成
                    </>
                  ) : (
                    <>
                      Create project “<strong>{item.name}</strong>”
                    </>
                  )}
                </span>
              </>
            )}
          </button>
        ))}
      </div>
    </Popover>
  );
}
