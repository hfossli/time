import type { Dictionary } from '../../lib/i18n.ts';

/** Japanese for the English UI text, keyed by the English (see `t` in src/lib/i18n.ts). */
export const calendar: Dictionary = {
  // Month view
  Week: '週',
  'Open day': '日を開く',
  'Not tracked: {meetings} — open the day': '未記録：{meetings} — クリックで日を開く',
  ', ': '、',
  Busy: '予定あり',
  'No description': '内容なし',
  '+{count} more': '他 {count} 件',
  total: '合計',
  '{count} day selected': '{count} 日を選択中',
  '{count} days selected': '{count} 日を選択中',
  'release {key} to track': '{key} を離すと記録',
  '{key} to cancel': '{key} でキャンセル',
  'Move entry': '記録を移動',
  'Resize entry': '記録の時間を変更',

  // Week and day views (time grid)
  'Track time on this day — drag across days to track several':
    'この日の時間を記録 — 複数の日をドラッグしてまとめて記録',
  '+ Track': '+ 記録',
  'no time': '時刻なし',
  'how long?': '何時間？',
  '{entry} · no time of day': '{entry} · 時刻なし',
  now: '現在',
  Calendar: 'カレンダー',
  '{count} meeting in your calendar not tracked': 'カレンダーの未記録の予定 {count} 件',
  '{count} meetings in your calendar not tracked': 'カレンダーの未記録の予定 {count} 件',
  'Track {title}': '{title} を記録',
  'Track “{title}” {time}': '「{title}」{time} を記録',

  // Day view side panel
  'Private notes': 'メモ',
  'Add private note': 'メモを追加',
  'Add private note (N)': 'メモを追加 (N)',
  Tracked: '記録済み',
  'No project': 'プロジェクトなし',
  Billable: '請求対象',
  Entries: '記録',
  'Nothing tracked yet. Drag in the calendar to add time, or press {key}.':
    'まだ記録がありません。カレンダー上をドラッグして時間を追加するか、{key} を押してください。',
  'No time': '時刻なし',
  'duration missing': '時間未入力',

  // Meeting card
  'Tracked — your entries cover it': '記録済み — 記録が予定をカバーしています',
  'Not tracked yet': 'まだ記録されていません',
  'Coming up': 'これからの予定',
  'Nothing to track': '記録の対象外',
  '{day} · all day': '{day} · 終日',
  Close: '閉じる',
  'All day — nothing to track': '終日 — 記録の対象外',
  'Track this meeting': 'この予定を記録',
  'Open entry': '記録を開く',
  'Click the meeting to track it': '予定をクリックすると記録できます',
  'Click the meeting to open its entry': '予定をクリックすると記録を開きます',

  // Dropping a calendar file
  'Drop a calendar file (.ics)': 'カレンダーファイル (.ics) をドロップ',
  'Its events show next to your tracked time. A newer export of the same calendar replaces the old one.':
    '予定が記録した時間の横に表示されます。同じカレンダーの新しいエクスポートは古いものを置き換えます。',

  // Calendars (store toasts)
  "Couldn't save: {error}": '保存できませんでした：{error}',
  'Only calendar files (.ics) can be imported': '読み込めるのはカレンダーファイル (.ics) だけです',
  '{file} is too large to import': '{file} は大きすぎて読み込めません',
  'Added {name} from {file} ({count} event) — drop a newer export any time to update it':
    '{file} から {name} を追加しました（予定 {count} 件）— 新しいエクスポートをドロップすればいつでも更新できます',
  'Added {name} from {file} ({count} events) — drop a newer export any time to update it':
    '{file} から {name} を追加しました（予定 {count} 件）— 新しいエクスポートをドロップすればいつでも更新できます',
  'Updated {name} from {file} ({count} event)':
    '{file} から {name} を更新しました（予定 {count} 件）',
  'Updated {name} from {file} ({count} events)':
    '{file} から {name} を更新しました（予定 {count} 件）',

  // Calendar dialog
  'just now': 'たった今',
  '{minutes} min ago': '{minutes} 分前',
  '{hours} h ago': '{hours} 時間前',
  '{days} days ago': '{days} 日前',
  'Calendar saved': 'カレンダーを保存しました',
  'Subscribed to {name} — its events show in the week and day views':
    '{name} を購読しました — 予定は週と日の表示に出ます',
  'Edit calendar': 'カレンダーを編集',
  'Add a calendar': 'カレンダーを追加',
  'Imported from {file}, {ago}. Export a newer copy from your calendar and drop it anywhere in the app to update it — or choose it here.':
    '{file} から読み込み（{ago}）。更新するには、カレンダーから新しいコピーをエクスポートしてアプリのどこかにドロップするか、ここで選択してください。',
  'Imported from {file}. Export a newer copy from your calendar and drop it anywhere in the app to update it — or choose it here.':
    '{file} から読み込み。更新するには、カレンダーから新しいコピーをエクスポートしてアプリのどこかにドロップするか、ここで選択してください。',
  'Import a newer export…': '新しいエクスポートを読み込む…',
  'iCal address': 'iCal アドレス',
  'Paste the calendar’s iCal address': 'カレンダーの iCal アドレスを貼り付けてください',
  'From {host} — paste a new address to replace it':
    '{host} から — 置き換えるには新しいアドレスを貼り付け',
  'Where do I find it?': 'どこで見つかりますか？',
  '{app}: Settings → your calendar (under “Settings for my calendars”) → {integrate} → {secret}.':
    '{app}：設定 → 対象のカレンダー（「マイカレンダーの設定」の下）→ {integrate} → {secret}',
  'Google Calendar': 'Google カレンダー',
  'Integrate calendar': 'カレンダーの統合',
  'Secret address in iCal format': 'iCal 形式の非公開アドレス',
  '{app}: Settings → Calendar → Shared calendars → {publish} → the ICS link.':
    '{app}：設定 → 予定表 → 共有予定表 → {publish} → ICS リンク',
  'Publish a calendar': '予定表を公開する',
  '{app}: share the calendar as a {public} and copy its webcal:// link.':
    '{app}：カレンダーを{public}として共有し、webcal:// リンクをコピーします。',
  'Public Calendar': '公開カレンダー',
  'The address works like a password. It’s kept only in your local database and only sent to the calendar’s own server. Events you declined are left out.':
    'このアドレスはパスワードのようなものです。ローカルのデータベースにだけ保存され、カレンダー自身のサーバーにだけ送られます。辞退した予定は含まれません。',
  'Can only export your calendar?': 'カレンダーをエクスポートしかできない場合は？',
  'Import an .ics file…': '.ics ファイルを読み込む…',
  'Or drop it anywhere in the app. Dropping a newer export later updates it.':
    'アプリのどこかにドロップしても読み込めます。あとで新しいエクスポートをドロップすると更新されます。',
  Name: '名前',
  'The calendar’s own name': 'カレンダー自身の名前',
  Color: '色',
  'Updated {ago} from {host}': '{host} から更新（{ago}）',
  'Not fetched yet': 'まだ取得していません',
  'Refresh now': '今すぐ更新',
  'Removed {name}': '{name} を削除しました',
  'Unsubscribed from {name}': '{name} の購読を解除しました',
  Remove: '削除',
  Unsubscribe: '購読を解除',
  Cancel: 'キャンセル',
  'Checking…': '確認中…',
  Save: '保存',
  Subscribe: '購読',

  // Server errors (translated on the client, src/lib/serverError.ts)
  'That isn’t a web address — paste the calendar’s iCal address':
    'Web アドレスではありません — カレンダーの iCal アドレスを貼り付けてください',
  'Calendar addresses start with https:// or webcal://':
    'カレンダーのアドレスは https:// または webcal:// で始まります',
  'That link opens the calendar in Google Calendar and needs your Google login. Use its “Secret address in iCal format” instead (Settings → your calendar → Integrate calendar).':
    'このリンクは Google カレンダーでカレンダーを開くもので、Google へのログインが必要です。代わりに「iCal 形式の非公開アドレス」を使ってください（設定 → 対象のカレンダー → カレンダーの統合）。',
  'That address didn’t return a calendar in iCal format':
    'そのアドレスからは iCal 形式のカレンダーが返されませんでした',
  'That calendar is too large to read': 'カレンダーが大きすぎて読み込めません',
  'Couldn’t read that calendar': 'カレンダーを読み込めませんでした',
  'No such calendar': 'カレンダーが見つかりません',
  'No such imported calendar': '読み込んだカレンダーが見つかりません',
  'You already subscribe to that calendar': 'そのカレンダーはすでに購読しています',
  'Couldn’t reach {host}': '{host} に接続できませんでした',
  '{host} doesn’t know this address any more (HTTP {status}) — it may have been reset':
    '{host} はこのアドレスをもう認識していません（HTTP {status}）— リセットされた可能性があります',
  '{host} answered HTTP {status}': '{host} が HTTP {status} を返しました',
  '{host} didn’t return a calendar in iCal format — check that it’s the iCal (.ics) address':
    '{host} から iCal 形式のカレンダーが返されませんでした — iCal (.ics) のアドレスか確認してください',
  '{file} isn’t a calendar file (.ics)': '{file} はカレンダーファイル (.ics) ではありません',
};
