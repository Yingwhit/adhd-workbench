import {citySuggestions, locationsOn, locationLabel, setLocation, slotOptions} from './cities.js';
import {workDay, workFields, restoreDefaultWork} from './holidays.js';
import {changesBetween, reverseChanges, moveTasksToTrash, restoreTask, purgeTrash} from './history.js';
import {day,midnight,rows,get,put,uid,task,wish,complete,schedule,same,reconcile} from './model.js';
import {account,config,setConfig,state,synchronize,adoptOffline,validate} from './sync.js';
import {context,esc,button,renderLists,renderCalendar,renderTrash,layerNames} from './views.js';
import {editorHTML,editField,wishPlan} from './editor.js';
const $=s=>document.querySelector(s);
let cfg=config(),id=account(cfg),snapshot,selection=null,month=day().slice(0,7),timer,toastTimer,busy=false,pending=false;
const undoJournal=[];
let undoBusy=false;
const channel=new BroadcastChannel('personald.workbench.updates');
const layers={planned:true,done:true,imports:true,focus:true,routines:false,locations:true,work:true,...JSON.parse(localStorage.getItem('personald.layers')||'{}')};
function status(message,mode){$('#status').textContent=message;$('#status').dataset.state=mode;$('#status').title=message;}
function notice(message,canUndo=false){
  clearTimeout(toastTimer);
  const toast=$('#toast');toast.hidden=false;toast.textContent=message;
  if(canUndo){const b=document.createElement('button');b.textContent='撤销';b.dataset.action='undo';toast.append(b);}
  toastTimer=setTimeout(()=>{toast.hidden=true;},canUndo?6000:4500);
}
function fail(e){
  const message=e.message||'操作失败';
  const dialog=document.querySelector('dialog[open]');
  if(!dialog){notice(message);return;}
  let error=dialog.querySelector('.form-error');
  if(!error){
    error=document.createElement('p');
    error.className='form-error';error.setAttribute('role','alert');
    dialog.append(error);
  }
  error.textContent=message;
}
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',()=>dialog.querySelector('.form-error')?.remove()));
function showDetails(){
  const drawer=$('#drawer'),r=selection&&get(snapshot.doc,selection.table,selection.uid);
  if(!r){selection=null;drawer.inert=true;drawer.classList.remove('open');return;}
  $('#detail-label').textContent=({tasks:r.fields.area==='CLEANING'?'日常详情':'事项详情',shopping_entries:'心愿详情',idea_points:'随手想法',timer_entries:'计时记录',imported_calendar_events:'手机日历'})[r.table];
  const focus=drawer.contains(document.activeElement)?document.activeElement:null;
  const field=focus?.dataset.field,step=focus?.dataset.step,pos=focus?.selectionStart;
  const childInput=drawer.querySelector('[data-add="child"] input');
  const sameRecord=drawer.dataset.record===JSON.stringify(selection);
  const draft=sameRecord?childInput?.value:'';
  const childFocused=childInput && childInput===focus;
  drawer.dataset.record=JSON.stringify(selection);
  const history=sameRecord && drawer.querySelector('details')?.open;
  $('#editor').innerHTML=editorHTML(snapshot.doc,r);
  const newChild=drawer.querySelector('[data-add="child"] input');
  if(newChild && draft)newChild.value=draft;
  if(newChild && childFocused)newChild.focus({preventScroll:true});
  if(history && drawer.querySelector('details'))drawer.querySelector('details').open=true;
  drawer.inert=false;drawer.classList.add('open');
  if(field||step){const el=drawer.querySelector(field?'[data-field="'+CSS.escape(field)+'"]':'[data-step="'+CSS.escape(step)+'"]');el?.focus({preventScroll:true});if(pos!=null && /text|textarea/.test(el?.type))el.setSelectionRange(pos,pos);}
}
function conflicts(){
  const list=snapshot?.conflicts||[];
  $('#conflicts').innerHTML=list.map((f,i)=>'<div class="conflict"><b>'+esc(f.title)+' · '+esc(f.field)+'</b><pre>本机：'+esc(display(f.local))+'\n云端：'+esc(display(f.remote))+'</pre>'+button('choose','保留本机','data-index="'+i+'" data-choice="1"')+button('choose','保留云端','data-index="'+i+'" data-choice="0"')+'</div>').join('');
}
function display(v){return v==null?'（空或已删除）':typeof v==='object'?JSON.stringify(v.fields??v):v;}
async function refresh(editor=true){
  const target=id,s=await state(target);if(target!==id)return;
  snapshot=s;const c=context(s.doc);renderLists(s.doc,c);renderCalendar(s.doc,c,month,layers);renderTrash(s.doc,c);conflicts();
  if ($('#travel').open) renderLocationList();
  if(editor)showDetails();
}
function later(){
  if(!cfg){status('仅保存在本机','local');return;}
  clearTimeout(timer);status('等待同步','pending');timer=setTimeout(sync,2000);
}
async function change(edit,{editor=true,undoLabel=null}={}){
  const target=id;
  let patch;
  await state(target,s=>{
    const previous=undoLabel?structuredClone(s.doc):null;
    edit(s.doc);
    reconcile(s.doc);
    if(previous) patch=changesBetween(previous,s.doc);
  });
  if(patch && !patch.length)return;
  channel.postMessage(target);
  if(target===id){
    later();
    if(patch) {
      undoJournal.push(patch);
      if(undoJournal.length>15)undoJournal.shift();
      notice(undoLabel,true);
    }
    await refresh(editor);
  }
}

async function undoLast(){
  if(undoBusy || !undoJournal.length)return;
  const patch=undoJournal.pop(), target=id;
  undoBusy=true;
  try{
    await change(doc=>{reverseChanges(doc,patch);validate(reconcile(doc));});
    if(id===target) notice('已撤销');
  }catch(error){
    fail(error);
  }finally{undoBusy=false;}
}
async function sync(){
  if(!cfg){openSettings();return;}
  if(busy){pending=true;return;}
  const target=id,c=cfg;busy=true;status('同步中…','pending');
  try{
    const result=await synchronize(c);channel.postMessage(target);
    if(target===id){await refresh();if(result==='conflict'){status('有冲突 · 请处理','error');openSettings();}else if(!same(snapshot.doc,snapshot.base)){later();}else status('已同步 '+new Date(snapshot.last).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}),'ok');}
  }catch(e){if(target===id)status(e.message||'同步失败','error');}
  finally{busy=false;if(pending){pending=false;later();}}
}
channel.onmessage=e=>{if(e.data===id)refresh(!$('#editor').contains(document.activeElement)).catch(fail);};
function openSettings(){
  $('#repo').value=cfg?.repo||'';$('#branch').value=cfg?.branch||'main';$('#path').value=cfg?.path||'sync_data.json';$('#token').value='';
  $('#token').placeholder=cfg?'已保存，留空沿用':'仅保存在本浏览器';$('#local').textContent=cfg?'关闭':'暂用本机';
  conflicts();if(!$('#setup').open)$('#setup').showModal();
}
$('#config-form').onsubmit=async e=>{
  e.preventDefault();try{
    const c={repo:$('#repo').value.trim(),branch:$('#branch').value.trim(),path:$('#path').value.trim(),token:$('#token').value.trim()||cfg?.token||''};
    setConfig(c);
    if(!cfg)await adoptOffline(c);
    if(id!==account(c)) undoJournal.length=0;
    cfg=c;id=account(c);selection=null;$('#token').value='';$('#setup').close();await refresh();await sync();
  }catch(err){fail(err);}
};
$('#local').onclick=()=>{$('#setup').close();localStorage.setItem('personald.local','1');};
$('#settings').onclick=openSettings;$('#sync').onclick=sync;$('#status').onclick=()=>{if(snapshot.conflicts.length)openSettings();};
let dateSetting = day(), editingLocation = null;
const recentCityKey = 'personald.recent-cities';
function recentCities() {
  try { return JSON.parse(localStorage.getItem(recentCityKey) || '[]'); }
  catch { return []; }
}

function datePlaces(date) {
  return locationsOn(context(snapshot.doc).locations,date);
}
function openDaySettings(date) {
  dateSetting = date;
  $('#entry-date').value = date;
  $('#calendar-date-label').textContent = date;
  $('#calendar-day-locations').textContent = datePlaces(date).map(place=>locationLabel(place)+' · '+place.city).join('\n') || '常住地';
  $('#calendar-date').showModal();
}
$('#date-settings').onclick = () => openDaySettings($('#entry-date').value || day());
$('#date-add-task').onclick = () => { $('#calendar-date').close(); $('#day-entry').focus(); };
$('#date-city').onclick = () => { $('#calendar-date').close(); openLocations(dateSetting); };
$('#locations').onclick = () => openLocations(day());
$('#close-travel').onclick = () => $('#travel').close();
$('#travel-day').onchange = () => {
  $('#travel-form').hidden=true;
  renderLocationList();
};

function openLocations(date) {
  $('#travel-day').value=date;
  $('#travel-form').hidden=true;
  renderLocationList();
  $('#travel').showModal();
}
function renderLocationList(){
  const places=datePlaces($('#travel-day').value);
  $('#travel-list').innerHTML=places.map(place=>{
    const dates=place.first===place.last?'':place.first+' 至 '+place.last+' · ';
    return '<article class="location-row" data-location="'+esc(place.uid)+'"><strong>'+esc(place.city)+'</strong>'+
      '<small>'+esc(dates+locationLabel(place))+'</small><div>'+button('edit-location','编辑')+
      button('delete-location','删除','class="danger"')+'</div></article>';
  }).join('')||'<p class="muted">常住地</p>';
}

const clock = value => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
const clockMinutes = value => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; };
$('#city-slot').innerHTML=slotOptions.map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');
function showLocationFields(){
  $('#city-hours').hidden=$('#city-slot').value!=='custom';
  $('#city-start-time').required=$('#city-end-time').required=!$('#city-hours').hidden;
}
$('#city-slot').onchange=showLocationFields;
function editLocation(place=null) {
  editingLocation=place?.uid ?? null;
  const date=$('#travel-day').value || day();
  $('#city-form-title').textContent=place?'编辑地点':'新增地点';
  $('#city-first').value=place?.first ?? date;
  $('#city-last').value=place?.last ?? date;
  $('#city').value=place?.city ?? '';
  $('#city-slot').value=place?.slot ?? 'all';
  $('#city-start-time').value=place?.slot==='custom'?clock(place.start):'09:00';
  $('#city-end-time').value=place?.slot==='custom'&&place.end<1440?clock(place.end):'18:00';
  showLocationFields();
  const names=[...new Set([...recentCities(), ...citySuggestions(snapshot.doc)])].slice(0,8);
  $('#city-suggestions').replaceChildren(...names.map(name=>{
    const b=document.createElement('button');b.type='button';b.textContent=name;
    b.onclick=()=>{$('#city').value=name;};return b;
  }));
  $('#travel-form').hidden=false;
  $('#city').focus();
}
$('#add-location').onclick=()=>editLocation();
$('#cancel-trip').onclick = () => {$('#travel-form').hidden=true;};
$('#travel-form').onsubmit=async e=>{
  e.preventDefault();
  const input={first:$('#city-first').value,last:$('#city-last').value,city:$('#city').value.trim(),
    slot:$('#city-slot').value,start:clockMinutes($('#city-start-time').value),end:clockMinutes($('#city-end-time').value)};
  const existing=editingLocation;
  try{
    await change(doc=>setLocation(doc,input,existing));
    localStorage.setItem(recentCityKey,JSON.stringify([...new Set([input.city,...recentCities()])].slice(0,8)));
    $('#travel-day').value=input.first;
    $('#travel-form').hidden=true;
    renderLocationList();
  }catch(error){fail(error);}
};

function showWorkFields() {
  const work=workDay(snapshot.doc,$('#work-day').value);
  $('#work-working').checked=work.working;
  $('#work-first').value=clock(work.start);
  $('#work-last').value=clock(work.end);
  $('#work-hours').hidden=!work.working;
}
function openWork(date) {
  $('#work-day').value=date;
  showWorkFields();
  $('#work-date').showModal();
}
$('#date-work').onclick=()=>{$('#calendar-date').close();openWork(dateSetting);};
$('#work-from-settings').onclick=()=>{$('#setup').close();openWork($('#entry-date').value || day());};
$('#work-day').onchange=showWorkFields;
$('#work-working').onchange = e => { $('#work-hours').hidden = !e.target.checked; };
$('#work-date-form').onsubmit = async e => {
  e.preventDefault();
  const date = $('#work-day').value, working = $('#work-working').checked;
  const start = working ? clockMinutes($('#work-first').value) : 540;
  const end = working ? clockMinutes($('#work-last').value) : 1110;
  if (!(start < end)) { fail(Error('下班时间需晚于上班时间')); return; }
  try {
    await change(doc => put(doc, 'work_overrides', date, workFields(working,start,end)));
    $('#work-date').close();
  } catch (error) { fail(error); }
};
$('#work-reset').onclick = async () => {
  const date = $('#work-day').value;
  if(!date)return;
  try {
    await change(doc => restoreDefaultWork(doc,date));
    $('#work-date').close();
  } catch (error) { fail(error); }
};
$('#work-cancel').onclick = () => $('#work-date').close();
$('#trash-open').onclick=()=>$('#trash').showModal();
$('#trash-close').onclick=()=>$('#trash').close();
$('#clear-tasks').onclick=()=>{
  if(!confirm('把「全部事项」中的待办移到回收站？'))return;
  change(doc=>{
    const tasks=context(doc).pending.filter(r=>!['CLEANING','IDEA','ITEMS'].includes(r.fields.area));
    moveTasksToTrash(doc,tasks);
  },{undoLabel:'待办已移入回收站'}).catch(fail);
};
$('#entry-date').value=day();
$('#calendar').onclick=e=>{
  if(e.target.closest('.event'))return;
  const cell=e.target.closest('.daycell');
  if (cell && e.target.closest('.day-city')) openLocations(cell.dataset.drop);
  else if (cell && e.target.closest('.day-number')) openDaySettings(cell.dataset.drop);
  else if (cell) { $('#entry-date').value=cell.dataset.drop;$('#day-entry').focus(); }
};
function navigate(n){const d=new Date(midnight(month+'-01'));d.setMonth(d.getMonth()+n);month=day(+d).slice(0,7);renderCalendar(snapshot.doc,context(snapshot.doc),month,layers);}
$('#prev').onclick=()=>navigate(-1);$('#next').onclick=()=>navigate(1);$('#today').onclick=()=>{month=day().slice(0,7);navigate(0);};
$('#weekdays').innerHTML=Array.from('一二三四五六日',v=>'<span>'+v+'</span>').join('');
$('#layer-options').innerHTML=Object.entries(layerNames).map(([k,l])=>'<label><input type="checkbox" data-layer="'+k+'" '+(layers[k]?'checked':'')+'>'+l+'</label>').join('');
$('#layers').onclick=()=>{const panel=$('#layer-options');panel.hidden=!panel.hidden;$('#layers').setAttribute('aria-expanded',String(!panel.hidden));};
document.addEventListener('submit',async e=>{
  const form=e.target,kind=form.dataset.add;if(!kind)return;e.preventDefault();
  const box=form.querySelector('input'),title=box.value.trim();if(!title)return;
  const sel=selection,group=$('#group').value;
  try{await change(doc=>{
    if(kind==='wish')put(doc,'shopping_entries',uid(),wish(title));
    else if(kind==='child'){
      const parent=sel&&get(doc,sel.table,sel.uid);if(!parent)throw Error('请先打开主事项');
      if(parent.table==='shopping_entries')put(doc,'wish_steps',uid(),{wishId:parent.uid,title,createdAt:String(Date.now()),completedAt:null});
      else put(doc,'tasks',uid(),{...task(title,parent.fields.area),parentId:parent.uid});
    }else{
      const f=task(title,kind==='routine'?'CLEANING':kind==='idea'?'IDEA':'GENERAL');
      if(kind==='calendar')schedule(f,$('#entry-date').value);
      if(kind==='week')schedule(f,'week');if(kind==='routine'&&group&&group!=='0')f.parentId=group;
      put(doc,'tasks',uid(),f);
    }
  });box.value='';if(kind==='child'){const input=$('#editor form input');if(input){input.value='';input.focus();}}else box.focus();}
  catch(err){fail(err);}
});
function targetOf(el){const host=el.closest('[data-id]');return host?{table:host.dataset.table,uid:host.dataset.id}:selection;}
async function finish(t){
  await change(doc=>complete(doc,t.uid),{undoLabel:'已完成'});
}
function remove(doc,r){
  if(r.table==='tasks'){
    moveTasksToTrash(doc,[r]);
    return;
  }else if(r.table==='shopping_entries'){
    for(const s of rows(doc,'wish_steps'))if(s.fields.wishId===r.uid)put(doc,s.table,s.uid,null);
    const p=wishPlan(doc,r);if(p&&!p.fields.completedAt)remove(doc,p);
  }
  put(doc,r.table,r.uid,null);
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');if(!b)return;
  const action=b.dataset.action,t=targetOf(b);
  try{
    if(action==='undo'){await undoLast();return;}
    if(action==='edit-location'||action==='delete-location'){
      const uid=b.closest('[data-location]').dataset.location;
      if(action==='edit-location') {
        const place=datePlaces($('#travel-day').value).find(entry=>entry.uid===uid);
        if(place)editLocation(place);
      }else {
        await change(doc=>put(doc,'travel_periods',uid,null));
        if(editingLocation===uid)$('#travel-form').hidden=true;
      }
      return;
    }
    if(action==='restore-trash'||action==='purge-trash'){
      const uid=b.closest('[data-trash]').dataset.trash;
      if(action==='restore-trash') {
        await change(doc=>{restoreTask(doc,uid);validate(reconcile(doc));});
        notice('事项已恢复');
      } else if(confirm('彻底删除这条记录？删除后无法从回收站恢复。')){
        await change(doc=>purgeTrash(doc,Date.now(),uid));
        notice('已彻底删除');
      }
      return;
    }
    if(action==='choose'){const f=snapshot.conflicts[Number(b.dataset.index)];if(f){await state(id,s=>{s.choices[f.code]=b.dataset.choice==='1';});await sync();}return;}
    if(!t)return;
    if(action==='open'){selection=t;showDetails();return;}
    if(action==='complete'){await finish(t);return;}
    if(action==='delete-step'&&!confirm('删除这个心愿步骤？'))return;
    if(action==='delete'&&t.table!=='tasks'&&!confirm('删除这条记录？关联内容也会删除。'))return;
    await change(doc=>{
      const r=get(doc,t.table,t.uid);if(!r)return;
      if(action==='child-check'){
        if(r.table==='tasks'){if(!r.fields.completedAt)complete(doc,r.uid);else if(rows(doc,'tasks').some(x=>x.fields.previousTaskId===r.uid))throw Error('已有后继实例，请在手机详情里处理');else r.fields.completedAt=null;}
        else r.fields.completedAt=r.fields.completedAt?null:String(Date.now());
      }else if(action==='purchase')r.fields.purchasedAt=r.fields.purchasedAt?null:String(Date.now());
      else if(action==='delete'||action==='delete-step')remove(doc,r);
      else if(action==='to-task'||action==='to-wish'){
        const title=r.fields.title||r.fields.body;
        if(action==='to-task'&&r.table==='tasks'){r.fields.area='GENERAL';r.fields.parentId=null;}
        else {
          if(action==='to-task')put(doc,'tasks',uid(),task(title));
          else put(doc,'shopping_entries',uid(),wish(title,r.fields.note||''));
          if(r.table==='tasks')r.fields.archivedAt=String(Date.now());else put(doc,r.table,r.uid,null);
        }
      }
    },{undoLabel:action==='delete'&&t.table==='tasks'?'已移入回收站':
      ['delete','delete-step'].includes(action)?'已删除':action==='child-check'||action==='purchase'?'完成状态已更新':null});
  }catch(err){fail(err);}
});
function fieldEvent(e){
  const el=e.target,k=el.dataset.field,step=el.dataset.step,t=selection;
  if(!t||(!k&&!step))return;
  const value=el.value,checked=el.checked;
  const text=el.tagName==='TEXTAREA'||el.type==='text';
  if(e.type==='input'&&!text || e.type==='change'&&text)return;
  if(text&&!value.trim()&&['title','body'].includes(k))return;
  change(doc=>{
    const r=get(doc,t.table,t.uid);if(!r)throw Error('记录已被移除');
    if(step){const s=get(doc,'wish_steps',step);if(s&&value.trim())s.fields.title=value;}
    else editField(doc,r,k,value,checked);
  },{editor:['mode','timed','area','repeat','reminder'].includes(k),undoLabel:['mode','startDay','endDay','start','end','date','week','parent','area'].includes(k)?'事项安排已更新':null}).catch(err=>{fail(err);if(!text)showDetails();});
}
$('#editor').addEventListener('input',fieldEvent);$('#editor').addEventListener('change',fieldEvent);
$('#layer-options').onchange=e=>{layers[e.target.dataset.layer]=e.target.checked;localStorage.setItem('personald.layers',JSON.stringify(layers));renderCalendar(snapshot.doc,context(snapshot.doc),month,layers);};
function closeEditor(){selection=null;showDetails();}
$('#close').onclick=closeEditor;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]')){closeEditor();$('#layer-options').hidden=true;}
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&!e.isComposing&&e.key.toLowerCase()==='z'&&
    !e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])')&&undoJournal.length){
    e.preventDefault();undoLast();
  }
});
let drag=null,highlight=null;
function dropAt(e){
  if(e.target.closest('.weekly'))return $('.weekly');
  const week=e.target.closest('.week');if(!week)return null;
  const rect=week.getBoundingClientRect(),i=Math.max(0,Math.min(6,Math.floor((e.clientX-rect.left)*7/rect.width)));
  return week.querySelectorAll('.daycell')[i];
}
function clearDrag(){highlight?.classList.remove('target');highlight=null;drag=null;}
document.addEventListener('dragstart',e=>{
  const el=e.target.closest('[draggable=true]');if(!el)return;
  const t=targetOf(el);if(!t||t.table!=='tasks')return;
  drag={id:t.uid,from:el.classList.contains('event')?dropAt(e)?.dataset.drop:null};
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',t.uid);
});
document.addEventListener('dragover',e=>{
  if(!drag)return;const target=dropAt(e);
  if(highlight!==target){highlight?.classList.remove('target');highlight=target;target?.classList.add('target');}
  if(target){e.preventDefault();e.dataTransfer.dropEffect='move';}
});
document.addEventListener('drop',e=>{
  const target=dropAt(e)?.dataset.drop,current=drag;clearDrag();if(!target||!current)return;e.preventDefault();
  change(doc=>{const r=get(doc,'tasks',current.id);if(!r)return;
    if(target==='week'&&r.fields.completedAt)throw Error('已完成记录只能调整完成日期');
    schedule(r.fields,target,current.from);
  },{undoLabel:'已移动事项'}).catch(fail);
});
document.addEventListener('dragend',clearDrag);
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#install').hidden=false;});
$('#install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#install').hidden=true;}};
let lastVisibleDay = day();
function refreshDay() {
  const today = day();
  if (today !== lastVisibleDay) {
    lastVisibleDay = today;
    expireTrash().then(()=>refresh(false)).catch(fail);
  }
}
window.addEventListener('online',()=>{if(cfg)sync();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshDay();if(cfg)sync();}});
setInterval(()=>{if(!document.hidden){refreshDay();if(cfg&&!busy&&!snapshot?.conflicts.length)sync();}},30000);
async function expireTrash(){
  let removed;
  await state(id,s=>{removed=purgeTrash(s.doc);});
  if(removed){channel.postMessage(id);later();}
}
await expireTrash();
await refresh();if(cfg)sync();else{status('仅保存在本机','local');if(!localStorage.getItem('personald.local'))openSettings();}
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden)registration.update().catch(()=>{});
    });
  }).catch(fail);
}
