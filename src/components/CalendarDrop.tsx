import { CalendarPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../lib/i18n.ts';
import { importCalendarFiles } from '../store/calendars.ts';

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

/**
 * Drop an .ics file anywhere in the app to import a calendar — for calendars you can export but not
 * subscribe to. A newer export of the same calendar updates it. Only drags that carry files count, so
 * dragging entries around the views is unaffected.
 */
export function CalendarDrop() {
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0; // dragenter/dragleave fire for every element crossed; count them
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allow dropping (otherwise the browser opens the file)
      e.dataTransfer!.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      void importCalendarFiles([...e.dataTransfer!.files]);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  if (!over) return null;
  return (
    <div className="drop-overlay" data-testid="calendar-drop" aria-hidden>
      <div className="drop-card">
        <CalendarPlus size={26} />
        <b>{t('Drop a calendar file (.ics)')}</b>
        <span>
          {t(
            'Its events show next to your tracked time. A newer export of the same calendar replaces the old one.',
          )}
        </span>
      </div>
    </div>
  );
}
