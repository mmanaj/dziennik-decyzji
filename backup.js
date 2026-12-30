// Plik kopii: { format, version, exportedAt, decisions } i `unreadable`, gdy w dzienniku są uszkodzone wpisy.
import { today } from './dates.js?v=aa0070feb0';
import { FORMAT, VERSION, areDecisions, isInstant } from './store.js?v=aa0070feb0';

const makeFile = body => new File([body], `dziennik-decyzji-${today()}.json`, { type: 'application/json' });

export function canShareCopy() {
  try { return !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [makeFile('{}')] }); }
  catch { return false; }
}

/** Zwraca 'shared', 'downloaded' albo 'cancelled'. Rzuca, gdy pliku nie udało się zrobić lub przekazać. */
export async function exportCopy({ decisions, unreadable }, exportedAt, viaShare) {
  const body = JSON.stringify({ format: FORMAT, version: VERSION, exportedAt, decisions, ...(unreadable.length && { unreadable }) }, null, 2);
  const file = makeFile(body);
  if (viaShare) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}

/** Zwraca { copy } albo { problem: 'invalid' | 'newer' }. */
export async function parseCopy(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== FORMAT || !Number.isInteger(data.version) || data.version < 1) return { problem: 'invalid' };
    if (data.version > VERSION) return { problem: 'newer' };
    const { exportedAt, decisions, unreadable = [] } = data;
    if (!isInstant(exportedAt) || !areDecisions(decisions) || !Array.isArray(unreadable) ||
      !(decisions.length + unreadable.length)) return { problem: 'invalid' };
    return { copy: { exportedAt, decisions, unreadable } };
  } catch { return { problem: 'invalid' }; }
}
