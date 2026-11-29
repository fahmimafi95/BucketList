import { exportBackup } from '../actions';
import { todayYMD } from './format';

/** Downloads a JSON backup named bucketlist-backup-YYYY-MM-DD.json. */
export async function downloadBackup() {
  const backup = await exportBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bucketlist-backup-${todayYMD()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
