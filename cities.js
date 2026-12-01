import {day, put, rows, uid} from './model.js';

const table = 'travel_periods';
const prefix = 'dates:';
const utcMillis = date => Date.parse(date + 'T00:00:00Z');
const utcDay = time => new Date(Number(time)).toISOString().slice(0, 10);
const compareText = (a, b) => a === b ? 0 : a < b ? -1 : 1;

function cityRange(record) {
  const {startAt, endAt, location} = record.fields;
  const date = record.uid.startsWith(prefix) ? utcDay : day;
  const first = date(startAt);
  return {first, last:endAt == null ? first : date(endAt), city:location.trim() || '未填写地点'};
}

export function citySuggestions(doc) {
  const names = rows(doc, table).sort((a, b) => Number(b.fields.startAt) - Number(a.fields.startAt))
    .map(record => record.fields.location.trim()).filter(Boolean);
  return [...new Set(names)].slice(0, 8);
}

// The v13 wire format keeps the day at UTC midnight. Small offsets inside the
// same UTC day carry the slot, so older clients can still read dates and names.
const slots = {
  all: {label:'全天', start:0, end:1440},
  morning: {label:'上午', start:360, end:720},
  afternoon: {label:'下午', start:720, end:1080},
  evening: {label:'晚上', start:1080, end:1440},
  custom: {label:'自定义时间'}
};
export const slotOptions = Object.entries(slots).map(([value,slot]) => [value,slot.label]);
const dayLength = 86400000;
const clockLabel = value => String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const dayOffset = time => Number(time) - utcMillis(utcDay(time));
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(utcMillis(value)) && utcDay(utcMillis(value)) === value;

export function locationEntry(record) {
  const range = cityRange(record), {startAt,endAt} = record.fields;
  const endOffset = record.uid.startsWith(prefix) && endAt != null ? dayOffset(endAt) : 0;
  const key = slotOptions[Math.floor((endOffset - 10000)/2000)]?.[0];
  const start = key ? dayOffset(startAt) : 0, end = key ? (endOffset - 10000) % 2000 : 1440;
  const timed = key && start >= 0 && end > start && end <= 1440;
  return {...range, uid:record.uid, slot:timed ? key : 'all', start:timed ? start : 0, end:timed ? end : 1440};
}
export function locationEntries(doc) {
  return rows(doc,table).filter(record => record.fields.location.trim() !== '常住地').map(locationEntry);
}
export function locationsOn(entries,date) {
  return entries.filter(entry => entry.first <= date && date <= entry.last)
    .sort((a,b) => a.start - b.start || a.end - b.end || compareText(a.city,b.city) || compareText(a.uid,b.uid));
}
export function setLocation(doc, input, existingUid, now=Date.now()) {
  const {first,last,city,slot} = input;
  if (!validDay(first) || !validDay(last) || first > last) throw Error('结束日期需在开始日期当天或之后');
  const selected = slots[slot];
  const start=selected?.start ?? input.start, end=selected?.end ?? input.end;
  if (!selected || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 || start >= end) throw Error('结束时间需晚于开始时间');
  const name=city.trim();
  if (!name || name === '常住地' || name.length > 60) throw Error('请填写 1–60 个字符的外地地点，清除记录即可恢复为常住地');
  const record = existingUid && rows(doc,table).find(r => r.uid === existingUid);
  if (existingUid && !record) throw Error('该地点记录已被删除，请重新添加');
  const id = record?.uid.startsWith(prefix) ? record.uid : `${prefix}1:${now}:${uid()}:${uid()}`;
  if (record && record.uid !== id) put(doc,table,record.uid,null);
  const index = slotOptions.findIndex(([value]) => value === slot);
  put(doc,table,id, {
    startAt:String(utcMillis(first) + start),
    endAt:String(utcMillis(last) + 10000 + index*2000 + end),
    location:name
  });
}

export function locationLabel(entry) {
  return entry.slot === 'all' ? '全天' : slots[entry.slot].label + ' ' + clockLabel(entry.start) + '–' + clockLabel(entry.end);
}
export function locationSummary(entries) {
  const names = [...new Set(entries.map(entry => entry.city))];
  if (names.length < 3) return names.join('→');
  return names[0]+'等'+names.length+'地';
}

// Count at most once per city per day, but a date may contribute to several cities.
export function locationFootprints(entries, through=day()) {
  const groups = new Map();
  for (const entry of entries) {
    if (entry.first > through || entry.first > entry.last) continue;
    if (!groups.has(entry.city)) groups.set(entry.city,[]);
    groups.get(entry.city).push([utcMillis(entry.first),utcMillis(entry.last < through ? entry.last : through)]);
  }
  const totals=[];
  for (const [city, intervals] of groups) {
    intervals.sort((a,b)=>a[0]-b[0]);
    let start=intervals[0][0], end=start-dayLength, total=0;
    for (const [from,to] of intervals) {
      if (from > end+dayLength) {
        total+=(end-start)/dayLength+1;
        start=from;
      }
      end=Math.max(end,to);
    }
    totals.push([city,total+(end-start)/dayLength+1]);
  }
  return totals.sort(([a,x],[b,y])=>y-x||compareText(a,b));
}
