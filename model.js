export const empty = () => ({format:1,schema:13,records:[]});
const now = () => String(Date.now());
export const uid = () => crypto.randomUUID();
export const key = r => JSON.stringify([r.table,r.uid]);
export const rows = (doc,table) => doc.records.filter(r=>r.table===table && r.fields);
export const get = (doc,table,id) => doc.records.find(r=>r.table===table && r.uid===id && r.fields);
export function put(doc,table,id,fields) {
  const record=doc.records.find(r=>r.table===table && r.uid===id);
  if(record) record.fields=fields; else doc.records.push({table,uid:id,fields});
}
export function task(title, area='GENERAL') {
  return {title,note:'',area,createdAt:now(),dueAt:null,estimatedMinutes:null,important:'0',completedAt:null,itemId:null,repeatDays:null,previousTaskId:null,repeatKind:'INTERVAL',repeatWeekdays:'',repeatMonthDay:null,parentId:null,isGroup:'0',liking:'3',energy:'medium',planScope:'none',weekOf:null,reminderEnabled:'0',reminderMinutes:'540',autoDue:'0',legacySeconds:'0'};
}
export const wish = (name,description='') => ({name,description,estimatedPriceCents:null,needLevel:'有点想要',createdAt:now(),purchasedAt:null});
export const pad = n => String(n).padStart(2,'0');
export const day = (value=Date.now()) => {const d=new Date(Number(value));return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
export const midnight = iso => new Date(iso+'T00:00:00').getTime();
export function shift(time,n) {const d=new Date(Number(time));d.setDate(d.getDate()+n);return d.getTime();}
export const daysBetween = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/86400000);
export const monday = (date=day()) => day(shift(midnight(date),-((new Date(midnight(date)).getDay()+6)%7)));
export function plannedRange(f) {
  if (!f.dueAt) return null;
  const start = f.plannedStartAt || f.dueAt;
  const end = f.planTimed === '1' && Number(f.dueAt) > Number(start) ? Number(f.dueAt) - 1 : f.dueAt;
  return [day(start), day(end)];
}
export function schedule(f,target,from) {
  if(target==='week'||target==='none') {
    Object.assign(f,{dueAt:null,planScope:target,weekOf:target==='week'?monday():null,autoDue:'0',reminderEnabled:'0'});
    delete f.plannedStartAt; delete f.planTimed; return;
  }
  const range=plannedRange(f);
  if(f.completedAt && (!range || range[0] >= range[1])) {f.completedAt=String(shift(f.completedAt,daysBetween(day(f.completedAt),target)));return;}
  const first=f.plannedStartAt || f.dueAt;
  const delta=first?daysBetween(from || day(first),target):0;
  if(f.plannedStartAt) f.plannedStartAt=String(shift(f.plannedStartAt,delta));
  f.dueAt=String(first?shift(f.dueAt,delta):midnight(target));
  if(!first) f.reminderEnabled='1';
  Object.assign(f,{planScope:'date',weekOf:null,autoDue:'0'});
}
// Java UUID.nameUUIDFromBytes uses bare MD5 with RFC 4122 version/variant bits.
export function namedId(text) {
  const input=new TextEncoder().encode(text);
  const buf=new Uint8Array(Math.ceil((input.length+9)/64)*64);
  buf.set(input);buf[input.length]=128;
  const view=new DataView(buf.buffer);view.setUint32(buf.length-8,input.length*8,true);
  const state=[0x67452301,0xefcdab89,0x98badcfe,0x10325476];
  const rotations=[[7,12,17,22],[5,9,14,20],[4,11,16,23],[6,10,15,21]];
  for(let offset=0;offset<buf.length;offset+=64) {
    let [a,b,c,d]=state;
    for(let i=0;i<64;i++) {
      const round=i>>4;
      const fn=[(b&c)|(~b&d),(d&b)|(~d&c),b^c^d,c^(b|~d)][round];
      const index=[i,(5*i+1)%16,(3*i+5)%16,(7*i)%16][round];
      const v=(a+fn+Math.floor(Math.abs(Math.sin(i+1))*2**32)+view.getUint32(offset+4*index,true))|0;
      const r=rotations[round][i%4];
      [a,b,c,d]=[d,(b+((v<<r)|(v>>>(32-r))))|0,b,c];
    }
    ;[a,b,c,d].forEach((v,i)=>state[i]=(state[i]+v)|0);
  }
  const bytes=new Uint8Array(16);state.forEach((v,i)=>new DataView(bytes.buffer).setUint32(i*4,v,true));
  bytes[6]=(bytes[6]&15)|48;bytes[8]=(bytes[8]&63)|128;
  const hex=[...bytes].map(v=>v.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function nextDate(f,anchor) {
  const d=new Date(Number(anchor));
  if(f.repeatKind==='MONTHLY') {
    const n=Number(f.repeatMonthDay);
    const choose=()=>Math.min(n,new Date(d.getFullYear(),d.getMonth()+1,0).getDate());
    if(choose()<=d.getDate()) d.setMonth(d.getMonth()+1,1);
    d.setDate(choose());return +d;
  }
  if(f.repeatKind==='WEEKLY') {
    const selected=f.repeatWeekdays.split(',').map(Number);
    for(let i=0;i<7;i++) {d.setDate(d.getDate()+1);if(selected.includes(d.getDay()||7)) return +d;}
    throw Error('请选择重复的星期');
  }
  return Number(f.repeatDays)>0?shift(anchor,Number(f.repeatDays)):null;
}
function assignNext(f,next) {
  const start=f.plannedStartAt||f.dueAt;
  if(start && (f.planTimed==='1'||f.plannedStartAt)) {
    const delta=daysBetween(day(start),day(next));
    if(f.plannedStartAt) f.plannedStartAt=String(shift(start,delta));
    f.dueAt=String(shift(f.dueAt,delta));
  } else f.dueAt=String(next);
}
export function complete(doc,id,stamp=now()) {
  const r=get(doc,'tasks',id);if(!r || r.fields.isGroup==='1' || r.fields.completedAt) return;
  const f=r.fields;f.completedAt=stamp;f.autoDue='0';
  const next=nextDate(f,stamp);
  if(next!==null && !rows(doc,'tasks').some(x=>x.fields.previousTaskId===id)) {
    const successor={...f,createdAt:stamp,completedAt:null,previousTaskId:id,legacySeconds:'0',planScope:'date',weekOf:null,autoDue:'1'};
    assignNext(successor,next);put(doc,'tasks',namedId('next:'+id),successor);
  }
}
export function reconcile(doc) {
  const tasks=new Map(rows(doc,'tasks').map(r=>[r.uid,r.fields]));
  for(const f of tasks.values()) {
    if(f.parentId && !tasks.has(f.parentId)) f.parentId=null;
    const prior=tasks.get(f.previousTaskId);
    if(!f.completedAt && f.autoDue==='1' && prior?.completedAt) {
      const next=nextDate(f,prior.completedAt);if(next!==null) assignNext(f,next);
    }
  }
  return doc;
}
export function ancestry(id,map,field) {
  const result=[],seen=new Set();
  while(map.has(id) && !seen.has(id)){seen.add(id);const r=map.get(id);result.push(r);id=r.fields[field];}
  return result;
}
export const same = (a,b) => {
  if(a===b) return true;
  if(!a || !b || typeof a!=='object' || typeof b!=='object') return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
};
export function merge(base,local,remote,choices={}) {
  const maps=[base,local,remote].map(doc=>new Map(doc.records.map(r=>[key(r),r])));
  const output=empty(),conflicts=[];
  for(const id of new Set(maps.flatMap(m=>[...m.keys()]))) {
    const [b,l,r]=maps.map(m=>m.get(id));
    function pick(field,old,left,right) {
      if(same(left,right)||same(right,old))return left;
      if(same(left,old))return right;
      const code=JSON.stringify([id,field,left,right]);
      if(Object.hasOwn(choices,code))return choices[code]?left:right;
      conflicts.push({code,field,local:left,remote:right,title:l?.fields?.title||r?.fields?.name||id});return left;
    }
    let record;
    if(!l?.fields || !r?.fields) record=pick('整条记录',b,l,r);
    else {
      const fields=Object.create(null);
      for(const k of new Set([...Object.keys(l.fields),...Object.keys(r.fields),...Object.keys(b?.fields||{})])) {
        const value=pick(k,b?.fields?.[k],l.fields[k],r.fields[k]);
        if(value!==undefined) fields[k]=value;
      }
      record={...l,fields};
    }
    if(record)output.records.push(structuredClone(record));
  }
  return {doc:output,conflicts};
}
