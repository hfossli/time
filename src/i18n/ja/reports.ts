import type { Dictionary } from '../../lib/i18n.ts';

/** Japanese for the English UI text, keyed by the English (see `t` in src/lib/i18n.ts). */
export const reports: Dictionary = {
  // Shared
  '{hours} h': '{hours}時間',
  '{hours} billable': '請求対象 {hours}',
  Hours: '時間',
  Billable: '請求対象',
  'Not billable': '請求対象外',
  Amount: '金額',
  Rate: '時間単価',
  Total: '合計',
  Project: 'プロジェクト',
  Projects: 'プロジェクト',
  'No project': 'プロジェクトなし',
  Day: '日',
  Week: '週',
  Month: '月',
  Days: '日',
  Weeks: '週',
  Months: '月',
  'Show as': '表示形式',
  Chart: 'グラフ',
  Table: '表',

  // ReportsView
  'Copied the {period} report — paste into Excel or Google Sheets':
    '{period}のレポートをコピーしました。Excel や Google スプレッドシートに貼り付けられます。',
  '{period} totals': '{period}の合計',
  '{percent}% of hours': '全体の{percent}%',
  'Some billable time has no rate': '時間単価のない請求対象時間があります',
  'Billable hours × rate': '請求対象時間 × 時間単価',
  'By month': '月別',
  'By week': '週別',
  'By project': 'プロジェクト別',
  'Break down by': '内訳の単位',
  '1 project': 'プロジェクト1件',
  '{count} projects': 'プロジェクト{count}件',
  'Make {period} the report period': '{period}をレポートの期間にする',
  'Open month': '月を開く',
  'Open week': '週を開く',
  'No time tracked': '記録なし',
  'No time tracked in {period}.': '{period}の記録はありません。',
  Collapse: '折りたたむ',
  'Show tasks': 'タスクを表示',
  Copy: 'コピー',
  '1 entry': '1件の記録',
  '{count} entries': '{count}件の記録',
  '{hours} billable on {project}, which has no hourly rate — not in the amount.':
    '{project}の請求対象{hours}は時間単価がないため、金額に含まれていません。',
  '{hours} billable without a project — not in the amount.':
    'プロジェクトなしの請求対象{hours}は金額に含まれていません。',
  'Set rate': '時間単価を設定',
  '1 entry has no duration yet.': '時間が未入力の記録が1件あります。',
  '{count} entries have no duration yet.': '時間が未入力の記録が{count}件あります。',
  'A timer is running — counted up to now.': 'タイマーが実行中です。現在までの時間を含めています。',
  'Leaving out {projects} (switched off in the sidebar).':
    '{projects}を除外しています（サイドバーでオフ）。',
  'Show all projects': 'すべてのプロジェクトを表示',
  '1 task': 'タスク1件',
  '{count} tasks': 'タスク{count}件',
  'Edit hourly rate': '時間単価を編集',
  '{rate}/h': '{rate}/時間',
  'No description': '内容なし',

  // HoursChart
  'Hours by day': '日別の時間',
  'Hours by week': '週別の時間',
  'Hours by month': '月別の時間',
  'Hours by day. Use the arrow keys to read each day, Enter to open it.':
    '日別の時間。矢印キーで各日の数値を読み上げ、Enter で開きます。',
  'Hours by week. Use the arrow keys to read each week, Enter to open it.':
    '週別の時間。矢印キーで各週の数値を読み上げ、Enter で開きます。',
  'Hours by month. Use the arrow keys to read each month, Enter to open it.':
    '月別の時間。矢印キーで各月の数値を読み上げ、Enter で開きます。',
  'Click to open the day': 'クリックでこの日を開く',
  'Click to report on this week': 'クリックでこの週のレポートを表示',
  'Click to report on this month': 'クリックでこの月のレポートを表示',
  '{weekday} {day}': '{day}({weekday})',
  'W{week}': '{week}週',
  Columns: '集計単位',
  '{period}: {hours}, {billable} billable. {projects}':
    '{period}：{hours}、請求対象 {billable}。{projects}',

  // AccumulationChart
  'the {days} days before': '直前の{days}日間',
  'This period': 'この期間',
  'Accumulated hours': '累積時間',
  Lines: '線',
  'Same as {period}': '{period}と同じ',
  '{hours} more than {period}': '{period}より{hours}多い',
  '{hours} less than {period}': '{period}より{hours}少ない',
  '{hours} ahead of {period} at this point': '同時点の{period}より{hours}多い',
  '{hours} behind {period} at this point': '同時点の{period}より{hours}少ない',
  'Accumulated hours, {period} against {previous}. Use the arrow keys to read each day.':
    '累積時間、{period}と{previous}の比較。矢印キーで各日の数値を読み上げます。',
  'Accumulated hours, {period}. Use the arrow keys to read each day.':
    '累積時間、{period}。矢印キーで各日の数値を読み上げます。',
  'Not yet': '未到来',
  '{period}, day {day}': '{period}の{day}日目',

  // PeriodPicker
  'This week': '今週',
  'Last week': '先週',
  'This month': '今月',
  'Last month': '先月',
  'This year': '今年',
  Earlier: '前の年',
  Later: '次の年',
  'Click a year, month or week · Shift+click or drag for a range · scroll for other years':
    '年・月・週をクリック · Shift+クリックかドラッグで範囲を選択 · スクロールで他の年へ',
  'Year {year}': '{year}年',
  'Quarters of {year}': '{year}年の四半期',
  'Months of {year}': '{year}年の月',
  'Weeks of {year}': '{year}年の週',
  'All of {year}': '{year}年全体',
  'Week {week} · {days}': '第{week}週 · {days}',

  // RangeDialog
  'Period for the table': '表の期間',
  'Show in table': '表に表示',
  'Period for the report': 'レポートの期間',
  'Show report': 'レポートを表示',
  'Every entry, from the first to the last': '最初から最後まで、すべての記録',
  'All time': '全期間',
  Cancel: 'キャンセル',

  // MonthPicker
  'Previous year': '前の年',
  'Next year': '次の年',

  // ChangesPanel
  Today: '今日',
  Yesterday: '昨日',
  'Loading changes…': '変更履歴を読み込み中…',
  "Couldn't load changes: {error}": '変更履歴を読み込めませんでした：{error}',
  'No changes yet': 'まだ変更はありません',
  'Everything you add, edit or delete is recorded here.':
    '追加・編集・削除したものはすべてここに記録されます。',
  'Before the first change': '最初の変更の前',
  '{count} change to play': '再生できる変更が{count}件あります',
  '{count} changes to play': '再生できる変更が{count}件あります',
  'Now · {change}': '現在 · {change}',
  Changes: '変更履歴',
  'Recorded before the change log was kept: these are shown as they are now, at the time they were created.':
    '変更履歴を残す前に記録されたものです。現在の内容を、作成された時点に表示しています。',
  'From before the log': '履歴より前',
  'Close changes': '変更履歴を閉じる',
  'Close (Esc)': '閉じる (Esc)',
  'Changes over time': '変更履歴のタイムライン',
  'To the first change': '最初の変更へ',
  'To the first change (Home)': '最初の変更へ (Home)',
  'Previous change': '前の変更',
  'Previous change (←)': '前の変更 (←)',
  Pause: '一時停止',
  'Play changes': '変更を再生',
  'Pause (Space)': '一時停止 (Space)',
  'Play the changes in order (Space)': '変更を順に再生 (Space)',
  'Next change': '次の変更',
  'Next change (→)': '次の変更 (→)',
  'Drag back to see earlier versions': '左へドラッグすると以前のバージョンを表示します',
  'Viewing an earlier version · editing is paused': '以前のバージョンを表示中 · 編集は一時停止中',
  'Restore this version': 'このバージョンを復元',
  'Back to now (End)': '現在に戻る (End)',
  Now: '現在',
};
