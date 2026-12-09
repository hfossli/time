import type { Dictionary } from '../../lib/i18n.ts';

/** Japanese for the English UI text, keyed by the English (see `t` in src/lib/i18n.ts). */
export const core: Dictionary = {
  // App
  'Loading…': '読み込み中…',
  "Couldn't load your data: {message}": 'データを読み込めませんでした: {message}',

  // Undo / redo
  'Undid: {label}': '元に戻しました: {label}',
  'Nothing to undo': '元に戻す操作はありません',
  'Redid: {label}': 'やり直しました: {label}',
  'Nothing to redo': 'やり直す操作はありません',
  'Undo {label}': '元に戻す: {label}',
  'Redo {label}': 'やり直す: {label}',

  // Entries and notes, counted ("3件の記録と1件のメモ")
  entry: '記録',
  '1 entry': '1件の記録',
  '{count} entries': '{count}件の記録',
  note: 'メモ',
  '1 note': '1件のメモ',
  '{count} notes': '{count}件のメモ',
  '{entries} and {notes}': '{entries}と{notes}',
  'an entry': '1件の記録',
  'a note': '1件のメモ',
  'a project': '1件のプロジェクト',
  '{count} projects': '{count}件のプロジェクト',

  // Lock, delete (quick menu, confirmations, change labels)
  'Lock {what}': '{what}をロック',
  'Unlock {what}': '{what}のロックを解除',
  'Unlock {what}?': '{what}のロックを解除しますか？',
  'Unlocked entries can be changed and deleted again.':
    'ロックを解除した記録は再び変更・削除できるようになります。',
  'Delete — locked': '削除 — ロック中',
  'Delete {what}': '{what}を削除',
  '{What} deleted': '{What}を削除しました',
  '{what} is locked — kept': '{what}はロック中のため残しました',
  '{what} are locked — kept': '{what}はロック中のため残しました',
  'Locked entries can’t be changed — unlock them first':
    'ロック中の記録は変更できません。先にロックを解除してください',

  // Saving
  "Couldn't save: {message}": '保存できませんでした: {message}',
  'Still loading — try again in a moment':
    'まだ読み込み中です。少し待ってからもう一度お試しください',
  'Save entry': '記録を保存',
  'Create entry': '記録を作成',
  'Edit entry': '記録を編集',
  'Add note': 'メモを追加',
  'Edit note': 'メモを編集',
  'Create project': 'プロジェクトを作成',
  'Edit project': 'プロジェクトを編集',
  'Delete project': 'プロジェクトを削除',
  'Project deleted': 'プロジェクトを削除しました',
  'This project has 1 entry that is locked — unlock them first':
    'このプロジェクトにはロック中の記録が1件あります。先にロックを解除してください',
  'This project has {count} entries that are locked — unlock them first':
    'このプロジェクトにはロック中の記録が{count}件あります。先にロックを解除してください',

  // Hidden projects (filterNotice.ts)
  'a new project': '新しいプロジェクト',
  'No project': 'プロジェクトなし',
  ' and ': 'と',
  'Entry in {project} — hidden: {project} is switched off in the sidebar':
    '{project}の記録 — 非表示: サイドバーで{project}がオフになっています',
  'Entry — hidden: {projects} are switched off in the sidebar':
    '記録 — 非表示: サイドバーで{projects}がオフになっています',
  '{count} entries in {project} — hidden: {project} is switched off in the sidebar':
    '{project}の記録{count}件 — 非表示: サイドバーで{project}がオフになっています',
  '{count} entries — hidden: {projects} are switched off in the sidebar':
    '記録{count}件 — 非表示: サイドバーで{projects}がオフになっています',
  'Show {project}': '{project}を表示',
  'Show them': '表示する',

  // Changes (time machine)
  'You’re looking at an earlier version — go back to now to make changes':
    '以前のバージョンを表示中です。変更するには現在に戻ってください',
  'Back to now': '現在に戻る',
  'Restore this version?': 'このバージョンを復元しますか？',
  'Your entries, notes and projects go back to how they were {when}. The changes after it stay in Changes, and you can undo the restore.':
    '記録・メモ・プロジェクトが{when}の状態に戻ります。それ以降の変更は変更履歴に残り、復元は元に戻せます。',
  Restore: '復元',
  'Nothing to restore — {when} looks the same as now':
    '復元するものはありません。{when}の状態は現在と同じです',
  'Restore version from {when}': '{when}のバージョンを復元',
  'Restored the version from {when}': '{when}のバージョンを復元しました',
  'Restored the version from {when} — 1 locked entry was kept as they are':
    '{when}のバージョンを復元しました。ロック中の記録1件はそのままです',
  'Restored the version from {when} — {count} locked entries were kept as they are':
    '{when}のバージョンを復元しました。ロック中の記録{count}件はそのままです',
  'Added project {name}': 'プロジェクト「{name}」を追加',
  'Deleted project {name}': 'プロジェクト「{name}」を削除',
  'Edited project {name}': 'プロジェクト「{name}」を編集',
  'added {what}': '{what}を追加',
  'edited {what}': '{what}を編集',
  'deleted {what}': '{what}を削除',
  'No changes': '変更なし',
  '{list} and {last}': '{list}と{last}',
  ', ': '、',

  // Periods
  'Q{quarter}': '第{quarter}四半期',
  'Week {number}': '第{number}週',
  'Week {number} · {days}': '第{number}週 · {days}',
  '{count} days': '{count}日間',

  // Durations (short)
  '{h}h {m}m': '{h}時間{m}分',
  '{h}h': '{h}時間',
  '{m}m': '{m}分',

  // Charts and reports
  'Deleted project': '削除されたプロジェクト',
  '{count} other projects': 'その他のプロジェクト{count}件',
  Month: '月',
  Project: 'プロジェクト',
  Task: 'タスク',
  Hours: '時間',
  'Billable hours': '請求対象時間',
  Rate: '時間単価',
  Currency: '通貨',
  Amount: '金額',

  // Table columns, cells and paste errors
  Date: '日付',
  Start: '開始',
  End: '終了',
  Duration: '時間',
  Description: '内容',
  Billable: '請求対象',
  Locked: 'ロック中',
  Yes: 'はい',
  No: 'いいえ',
  "Row {row}, {column}: couldn't read “{value}” as {what}":
    '{row}行目・{column}: 「{value}」を{what}として読み取れませんでした',
  'a date': '日付',
  'a time': '時刻',
  'a time (a running timer can’t start in the future)':
    '時刻（実行中の記録は未来に開始できません）',
  'a time after the start': '開始より後の時刻',
  'a duration': '時間',
  'yes/no': 'はい/いいえ',
};
