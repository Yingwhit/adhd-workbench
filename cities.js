import {day, get, put, rows} from './model.js';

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
const placePrefix = 'task-place:v1:';
function placePayload(label) {
  if (!label?.startsWith(placePrefix)) return null;
  try { return JSON.parse(label.slice(placePrefix.length)); } catch { return null; }
}
export function taskPlace(doc, uid) {
  const name = placePayload(get(doc,'task_options',uid)?.fields.groupLabel)?.name;
  return typeof name === 'string' && name.trim() !== '常住地' ? name.trim() : '';
}
export function setTaskPlace(doc, uid, place) {
  const task = get(doc,'tasks',uid);
  if (!task || task.fields.isGroup==='1') return;
  const fields = get(doc,'task_options',uid)?.fields;
  const label = fields?.groupLabel ?? null;
  const payload = placePayload(label);
  const previousLabel = payload ? payload.previousLabel ?? null : label;
  const name = place.trim();
  if (name.length > 60) throw Error('地点最多 60 个字符');
  const groupLabel = name && name !== '常住地' ? placePrefix + JSON.stringify({name,previousLabel}) : previousLabel;
  if (groupLabel === label) return;
  put(doc,'task_options',uid,{
    homeOnly:null,occasion:null,leadDays:null,colorIndex:null,accent:null,sortRank:null,...fields,groupLabel
  });
}

export function locationEntry(record) {
  const range = cityRange(record), {startAt,endAt} = record.fields;
  const endOffset = record.uid.startsWith(prefix) && endAt != null ? dayOffset(endAt) : 0;
  const key = slotOptions[Math.floor((endOffset - 10000)/2000)]?.[0];
  const start = key ? dayOffset(startAt) : 0, end = key ? (endOffset - 10000) % 2000 : 1440;
  const timed = key && start >= 0 && end > start && end <= 1440;
  return {...range, uid:record.uid, slot:timed ? key : 'all', start:timed ? start : 0, end:timed ? end : 1440};
}
const minuteAt = time => { const date=new Date(time);return date.getHours()*60+date.getMinutes(); };

export function locationEntries(doc, activeTasks=rows(doc,'tasks').filter(r=>!r.fields.archivedAt)) {
  const options=new Map(rows(doc,'task_options').map(r=>[r.uid,r.fields.groupLabel]));
  const legacy=rows(doc,table).filter(record=>record.fields.location.trim()!=='常住地').map(locationEntry);
  const linked=activeTasks.flatMap(task=>{
    const fields=task.fields, city=placePayload(options.get(task.uid))?.name;
    if (typeof city!=='string' || !city.trim() || city.trim()==='常住地' || !fields.dueAt || fields.isGroup==='1') return [];
    const startAt=Number(fields.plannedStartAt || fields.dueAt), endAt=Number(fields.dueAt);
    const timed=Boolean(fields.plannedStartAt && fields.planTimed==='1');
    if (!Number.isFinite(startAt)||!Number.isFinite(endAt)||(timed?endAt<=startAt:endAt<startAt)) return [];
    return [{uid:task.uid,city:city.trim(),first:day(startAt),last:day(timed?endAt-1:endAt),
      slot:'all',start:0,end:1440,...(timed?{startAt,endAt}:{})}];
  });
  return [...legacy,...linked];
}
export function locationsOn(entries,date) {
  const starts = entry => entry.startAt != null ? (date===entry.first ? minuteAt(entry.startAt) : 0) : entry.start;
  return entries.filter(entry => entry.first <= date && date <= entry.last)
    .sort((a,b)=>starts(a)-starts(b)||compareText(a.city,b.city)||compareText(a.uid,b.uid));
}
export function awayAt(entries,time=Date.now()) {
  const date=day(time), minute=minuteAt(time);
  return entries.some(entry=>entry.startAt!=null ? time>=entry.startAt&&time<entry.endAt :
    entry.first<=date&&date<=entry.last&&minute>=entry.start&&minute<entry.end);
}
export function locationLabel(entry) {
  if(entry.startAt!=null){
    const clock=time=>clockLabel(minuteAt(time));
    const date=time=>day(time).slice(5);
    return day(entry.startAt)===day(entry.endAt) ? clock(entry.startAt)+'–'+clock(entry.endAt) :
      date(entry.startAt)+' '+clock(entry.startAt)+' 至 '+date(entry.endAt)+' '+clock(entry.endAt);
  }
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
