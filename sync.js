import {empty,key,merge,same,reconcile} from './model.js';
import {purgeTrash} from './history.js';
import {seedHolidays} from './holidays.js';

const tables=new Set('tasks task_options categories shopping_entries wish_steps idea_points items timer_categories timer_entries work_overrides travel_periods imported_calendar_events event_alerts'.split(' '));
const limit=8*1024*1024;
// Nullable fields still have a key in schema 13. Only the optional task planning fields may be absent.
const required={
  categories:'name emoji color', timer_categories:'name', items:'name description createdAt',
  tasks:'title note area createdAt dueAt estimatedMinutes important completedAt itemId repeatDays previousTaskId repeatKind repeatWeekdays repeatMonthDay parentId isGroup liking energy planScope weekOf reminderEnabled reminderMinutes autoDue legacySeconds',
  task_options:'homeOnly occasion leadDays colorIndex accent sortRank groupLabel',
  shopping_entries:'name description estimatedPriceCents needLevel createdAt purchasedAt',
  wish_steps:'wishId title createdAt completedAt',idea_points:'taskId body createdAt',
  timer_entries:'title categoryId isCountdown targetSeconds createdAt runStartedAt elapsedSeconds completedAt taskId',
  work_overrides:'isWorking startMinutes endMinutes',travel_periods:'startAt endAt location',
  imported_calendar_events:'calendarId eventId startAt endAt allDay title calendarName',event_alerts:'leadDays'
};
function sameRecords(a,b){
  if(a.records.length!==b.records.length)return false;
  const map=new Map(a.records.map(r=>[key(r),r]));
  return b.records.every(r=>same(map.get(key(r)),r));
}
export function validate(doc) {
  if(doc?.format!==1 || doc.schema!==13 || !Array.isArray(doc.records) || doc.records.length>50000) throw Error('文件版本或记录数量不兼容，已暂停写入');
  const seen=new Set();
  for(const r of doc.records) {
    if(!r || !tables.has(r.table) || typeof r.uid!=='string' || !r.uid || r.uid.length>200 || seen.has(key(r)))throw Error('同步文件有无效或重复的标识');
    seen.add(key(r));
    if(r.fields!==null && (!r.fields || typeof r.fields!=='object' || Array.isArray(r.fields) || Object.values(r.fields).some(v=>v!==null && typeof v!=='string'))) throw Error('字段必须是字符串或 null');
    if(r.fields && required[r.table].split(' ').some(k=>!Object.hasOwn(r.fields,k)))throw Error('同步字段不完整：'+r.table);
    if(r.table==='tasks' && r.fields && (typeof r.fields.title!=='string' || !r.fields.area || !r.fields.createdAt))throw Error('任务数据不完整');
  }
  const tasks=new Map(doc.records.filter(r=>r.table==='tasks' && r.fields).map(r=>[r.uid,r.fields]));
  for(const field of ['parentId','previousTaskId']) {
    const done=new Set();
    for(const id of tasks.keys()) {
      const path=new Set();let n=id;
      while(tasks.has(n)&&!done.has(n)){if(path.has(n))throw Error('任务层级存在循环');path.add(n);n=tasks.get(n)[field];}
      for(const k of path)done.add(k);
    }
  }
  return doc;
}
const configKey='personald.workbench.github.v13';
export function config(){return JSON.parse(localStorage.getItem(configKey)||'null');}
export function setConfig(c) {
  if(!/^[\w-]+\/[\w.-]+$/.test(c.repo)||['.','..'].includes(c.repo.split('/')[1])||!c.branch.trim()||c.path.split('/').some(s=>!s||s==='.'||s==='..')||!c.token) throw Error('请检查仓库、分支、路径及令牌');
  localStorage.setItem(configKey,JSON.stringify(c));
}
export const account=c=>c?JSON.stringify([c.repo.toLowerCase(),c.branch,c.path]):'offline';
const initial=()=>({base:empty(),doc:empty(),conflicts:[],choices:{},last:0});
let dbPromise;
function database(){
  return dbPromise??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('personald.workbench.v13',1);req.onupgradeneeded=()=>req.result.createObjectStore('accounts');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
export async function state(id,edit) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('accounts',edit?'readwrite':'readonly'),store=tx.objectStore('accounts'),req=store.get(id);
    let value,failure;
    req.onsuccess=()=>{try{value=req.result||initial();if(edit){edit(value);store.put(value,id);}}catch(e){failure=e;tx.abort();}};
    tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(failure||tx.error||Error('无法保存本机数据'));tx.onerror=()=>reject(tx.error);
  });
}
export async function adoptOffline(c){
  const original=await state('offline');
  if(original.doc.records.length) await state(account(c),s=>{
    if(!s.last && !s.doc.records.length)s.doc=original.doc;
  });
}
function decode64(text) {const raw=atob(text);return Uint8Array.from(raw,ch=>ch.charCodeAt(0));}
function encode64(bytes){let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);}
async function api(c,path,options={}) {
  return fetch('https://api.github.com/repos/'+c.repo+(path?'/'+path:''),{
    ...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+c.token,'X-GitHub-Api-Version':'2022-11-28',Accept:'application/vnd.github.object+json',...(options.body?{'Content-Type':'application/json'}:{})}
  });
}
function check(res){
  if(!res.ok)throw Error('GitHub '+res.status+([401,403].includes(res.status)?'，请检查令牌权限或访问限额':'，请检查仓库、分支和网络'));
  return res;
}
const contents=c=>'contents/'+c.path.split('/').map(encodeURIComponent).join('/');
export async function readCloud(c) {
  // Repo metadata uses the same fixed API origin as Contents.
  const meta=check(await api(c,'')).json();
  if(!(await meta).private)throw Error('请选择私有数据仓库');
  const res=await api(c,contents(c)+'?ref='+encodeURIComponent(c.branch));
  if(res.status===404){check(await api(c,'branches/'+encodeURIComponent(c.branch)));return {doc:empty(),sha:null};}
  const file=await check(res).json();
  if(file.type!=='file'||file.size>limit)throw Error('需要 8 MiB 以内的 JSON 文件');
  let data=file.content;
  if(file.encoding!=='base64')data=(await check(await api(c,'git/blobs/'+encodeURIComponent(file.sha))).json()).content;
  const bytes=decode64(data);if(bytes.length>limit)throw Error('同步文件过大');
  return {doc:validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))),sha:file.sha};
}
async function writeCloud(c,doc,sha){
  const bytes=new TextEncoder().encode(JSON.stringify(doc));if(bytes.length>limit)throw Error('同步文件超过 8 MiB');
  const body={message:'Sync PersonalD workbench',content:encode64(bytes),branch:c.branch};
  if(sha)body.sha=sha;
  const res=await api(c,contents(c),{method:'PUT',body:JSON.stringify(body)});
  if([409,422].includes(res.status))return false;check(res);return true;
}
export async function synchronize(c) {
  const id=account(c);
  return navigator.locks.request('personalD:sync:'+id,async()=>{
    for(let attempt=0;attempt<3;attempt++){
      const remote=await readCloud(c),s=await state(id);
      if(!remote.sha && (s.last || s.base.records.length))throw Error('云端文件已删除，请先恢复');
      const keys=new Set(remote.doc.records.map(key));
      if(s.base.records.some(r=>!keys.has(key(r))))throw Error('云端缺少历史记录，已暂停同步');
      const ancestor=s.flight && (s.flight.acknowledged || sameRecords(s.flight.result,remote.doc))?s.flight.before:s.base;
      const result=merge(ancestor,s.doc,remote.doc,s.choices);
      if(result.conflicts.length) {
        await state(id,current=>{current.conflicts=result.conflicts;});return 'conflict';
      }
      purgeTrash(result.doc);
      seedHolidays(result.doc);
      validate(reconcile(result.doc));
      if(!remote.sha || !sameRecords(result.doc,remote.doc)) {
        await state(id,current=>{current.flight={before:s.doc,result:result.doc};});
        if(!await writeCloud(c,result.doc,remote.sha))continue;
      }
      let retry=false;
      await state(id,current=>{
        if(!same(current.doc,s.doc)) {
          current.flight={before:s.doc,result:result.doc,acknowledged:true};retry=true;return;
        }
        current.base=structuredClone(result.doc);current.doc=result.doc;current.last=Date.now();
        current.choices={};current.conflicts=[];delete current.flight;
      });
      if(!retry)return 'ok';
    }
    throw Error('同时修改较多，将重新同步');
  });
}
