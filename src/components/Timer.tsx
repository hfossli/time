import { Play, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNow, useRunning } from '../hooks.ts';
import { formatDuration } from '../lib/time.ts';
import { startTimer, stopTimer, updateEntry, useData } from '../store/data.ts';
import { editEntry, TIMER_INPUT_ID } from '../actions.ts';
import { ProjectPicker } from './ProjectPicker.tsx';

export function Timer() {
  const running = useRunning();
  const projects = useData((s) => s.projects);
  const now = useNow(1000);
  const [idleDescription, setIdleDescription] = useState('');
  /** Unsaved edit of the running entry's description; null when not editing. */
  const [runningDraft, setRunningDraft] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // While running, the input edits the running entry's description.
  const description = running ? (runningDraft ?? running.description) : idleDescription;
  const setDescription = running ? setRunningDraft : setIdleDescription;

  const project = running
    ? running.projectId && projects.get(running.projectId)
    : projectId && projects.get(projectId);

  const start = () => {
    startTimer({ description: idleDescription.trim(), projectId });
    setIdleDescription('');
    setProjectId(null);
    inputRef.current?.blur();
  };
  const stop = () => {
    saveDescription();
    stopTimer();
  };
  const saveDescription = () => {
    if (running && runningDraft !== null && runningDraft !== running.description)
      updateEntry(running.id, { description: runningDraft }, 'Rename running entry');
    setRunningDraft(null);
  };

  return (
    <div className={`timer ${running ? 'running' : ''}`} data-testid="timer">
      {running && <span className="pulse" />}
      <input
        id={TIMER_INPUT_ID}
        ref={inputRef}
        value={description}
        placeholder="What are you working on?"
        onChange={(e) => setDescription(e.target.value)}
        onBlur={saveDescription}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (running) {
              saveDescription();
              inputRef.current?.blur();
            } else start();
          } else if (e.key === 'Escape') inputRef.current?.blur();
        }}
      />
      <button
        className="chip ghost"
        title="Project"
        onClick={(e) => setPicker(e.currentTarget)}
        style={{ height: 26, padding: '0 7px', maxWidth: 150 }}
      >
        <span
          className={`dot ${project ? '' : 'none'}`}
          style={{ '--c': project ? project.color : undefined } as React.CSSProperties}
        />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {project ? project.name : 'Project'}
        </span>
      </button>
      {running && (
        <button className="elapsed" title="Edit running entry" onClick={() => editEntry(running)}>
          {formatDuration(now - running.start, 'clockSeconds')}
        </button>
      )}
      {running ? (
        <button
          className="timer-btn stop"
          onClick={stop}
          title="Stop timer (S)"
          aria-label="Stop timer"
        >
          <Square size={11} fill="currentColor" />
        </button>
      ) : (
        <button
          className="timer-btn"
          onClick={start}
          title="Start timer (S)"
          aria-label="Start timer"
        >
          <Play size={12} fill="currentColor" />
        </button>
      )}
      {picker && (
        <ProjectPicker
          anchor={picker}
          value={running ? running.projectId : projectId}
          onSelect={(id) =>
            running ? updateEntry(running.id, { projectId: id }, 'Set project') : setProjectId(id)
          }
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
