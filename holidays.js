import {get, put} from './model.js';

// State Council annual schedules. Links and synchronization rules are in docs/GITHUB_SYNC_0.13.md.
const vacation = [
  ['2025-01-01'],['2025-01-28','2025-02-04'],['2025-04-04','2025-04-06'],
  ['2025-05-01','2025-05-05'],['2025-05-31','2025-06-02'],['2025-10-01','2025-10-08'],
  ['2026-01-01','2026-01-03'],['2026-02-15','2026-02-23'],['2026-04-04','2026-04-06'],
  ['2026-05-01','2026-05-05'],['2026-06-19','2026-06-21'],['2026-09-25','2026-09-27'],['2026-10-01','2026-10-07'],
  ['2027-01-01','2027-01-03'],['2027-02-05','2027-02-13'],['2027-04-03','2027-04-05'],
  ['2027-05-01','2027-05-05'],['2027-06-09'],['2027-09-15'],['2027-10-01','2027-10-07']
];
const makeup = [
  '2025-01-26','2025-02-08','2025-04-27','2025-09-28','2025-10-11',
  '2026-01-04','2026-02-14','2026-02-28','2026-05-09','2026-09-20','2026-10-10',
  '2027-01-31','2027-02-14','2027-05-08','2027-09-26','2027-10-09'
];
const statutory = new Map(makeup.map(date => [date, true]));
for (const [start, end = start] of vacation) {
  for (let time = Date.parse(start); time <= Date.parse(end); time += 86400000) {
    statutory.set(new Date(time).toISOString().slice(0,10), false);
  }
}
export const workFields = (working, start=540, end=1110) => ({
  isWorking: working ? '1' : '0', startMinutes:String(start), endMinutes:String(end)
});
export function workDay(doc, date) {
  const fields = get(doc,'work_overrides',date)?.fields;
  const normalWork = ![0,6].includes(new Date(date+'T00:00:00Z').getUTCDay());
  const working = fields ? fields.isWorking === '1' : statutory.get(date) ?? normalWork;
  return {
    working, badge:working ? (fields || statutory.has(date) ? '班' : '') : '假',
    start:Number(fields?.startMinutes ?? 540), end:Number(fields?.endMinutes ?? 1110)
  };
}

export function seedHolidays(doc) {
  const observed = new Set(doc.records.filter(r => r.table === 'work_overrides').map(r => r.uid));
  for (const [date, working] of statutory) {
    if (!observed.has(date)) put(doc,'work_overrides',date,workFields(working));
  }
}

export function restoreDefaultWork(doc,date) {
  if (statutory.has(date)) put(doc,'work_overrides',date,workFields(statutory.get(date)));
  else if (get(doc,'work_overrides',date)) put(doc,'work_overrides',date,null);
}
