import type { JournalEntry } from '../types/domain';
import { istBusinessDateKey } from './formatters';
function cell(value: unknown) {
  let text = String(value ?? '');
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"','""')}"`;
}
export function ledgerCsv(entries: readonly JournalEntry[]) {
  const rows: unknown[][] = [['Business Date (IST)','Journal Date','Reference','Narration','Account Code','Account','Debit (paise)','Credit (paise)','Posted By']];
  for (const entry of entries) for (const line of entry.lines) rows.push([istBusinessDateKey(entry.date),entry.date,entry.referenceId,entry.narration,
    line.accountCode,line.accountName,line.debitPaise,line.creditPaise,entry.postedBy]);
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
