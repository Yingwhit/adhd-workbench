import {day,midnight,shift,daysBetween,monday,rows,get,put,uid,task,wish,complete,schedule,same,namedId,reconcile,ancestry} from './model.js';
import {account,config,setConfig,state,synchronize,adoptOffline} from './sync.js';
import {context,esc,button,renderLists,renderCalendar,layerNames} from './views.js';
import {editorHTML,editField,wishPlan} from './editor.js';
const $=s=>document.querySelector(s);
let cfg=config(),id=account(cfg),snapshot,selection=null,month=day().slice(0,7),timer,toastTimer,undo=null,busy=false,pending=false;
const channel=new BroadcastChannel('personald.workbench.updates');
const layers={planned:true,done:true,imports:true,focus:true,routines:false,trips:true,...JSON.parse(localStorage.getItem('personald.layers')||'{}')};
function status(message,mode){$('#status').textContent=message;$('#status').dataset.state=mode;$('#status').title=message;}
function notice(message,action=null){
  clearTimeout(toastTimer);undo=action;const toast=$('#toast');toast.hidden=false;toast.textContent=message;
  if(action){const b=document.createElement('button');b.textContent='撤销';b.dataset.action='undo';toast.append(b);}
  toastTimer=setTimeout(()=>{toast.hidden=true;undo=null;},action?3000:4500);
}
function fail(e){notice(e.message||'操作失败');}
function showDetails(){
  const drawer=$('#drawer'),r=selection&&get(snapshot.doc,selection.table,selection.uid);
  if(!r){selection=null;drawer.inert=true;drawer.classList.remove('open');return;}
  $('#detail-label').textContent=({tasks:r.fields.area==='CLEANING'?'日常详情':'事项详情',shopping_entries:'心愿详情',idea_points:'随手想法',travel_periods:'外出足迹',timer_entries:'计时记录',imported_calendar_events:'手机日历'})[r.table];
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
  snapshot=s;const c=context(s.doc);renderLists(s.doc,c);renderCalendar(s.doc,c,month,layers);conflicts();
  if(editor)showDetails();
}
function later(){
  if(!cfg){status('仅保存在本机','local');return;}
  clearTimeout(timer);status('等待同步','pending');timer=setTimeout(sync,2000);
}
async function change(edit,{editor=true}={}){
  const target=id;
  await state(target,s=>{edit(s.doc);reconcile(s.doc);});
  channel.postMessage(target);
  if(target===id){await refresh(editor);later();}
}
async function sync(){
  if(!cfg){openSettings();return;}
  if(busy){pending=true;return;}
  const target=id,c=cfg;busy=true;status('同步中…','pending');
  try{
    const result=await synchronize(c);channel.postMessage(target);
    if(target===id){await refresh();if(result==='conflict'){status('有冲突 · 请处理','error');openSettings();}else status('已同步 '+new Date(snapshot.last).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}),'ok');}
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
    cfg=c;id=account(c);selection=null;$('#token').value='';$('#setup').close();await refresh();await sync();
  }catch(err){fail(err);}
};
$('#local').onclick=()=>{$('#setup').close();localStorage.setItem('personald.local','1');};
$('#settings').onclick=openSettings;$('#sync').onclick=sync;$('#status').onclick=()=>{if(snapshot.conflicts.length)openSettings();};
$('#geo').onclick=()=>change(doc=>{
  const active=rows(doc,'travel_periods').filter(r=>!r.fields.endAt);
  if(active.length){for(const r of active)r.fields.endAt=String(Math.max(Date.now(),Number(r.fields.startAt)));}
  else put(doc,'travel_periods',uid(),{startAt:String(Date.now()),endAt:null,location:''});
}).catch(fail);
let tripId;
$('#edit-city').onclick=()=>{
  const trip=context(snapshot.doc).away;if(!trip)return;
  tripId=trip.uid;$('#city').value=trip.fields.location;$('#travel').showModal();
};
$('#travel-form').onsubmit=e=>{e.preventDefault();const location=$('#city').value.trim(),trip=tripId;
  change(doc=>{const r=get(doc,'travel_periods',trip);if(r)r.fields.location=location;}).catch(fail);$('#travel').close();
};
$('#cancel-trip').onclick=()=>$('#travel').close();
$('#entry-date').value=day();
$('#calendar').onclick=e=>{
  if(e.target.closest('.event'))return;
  const cell=e.target.closest('.daycell');if(cell){$('#entry-date').value=cell.dataset.drop;$('#day-entry').focus();}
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
  let before,after,nextBefore,nextAfter,nextId,stamp=String(Date.now());
  await change(doc=>{
    const r=get(doc,'tasks',t.uid);if(!r || r.fields.completedAt || r.fields.isGroup==='1')return;
    before=structuredClone(r.fields);nextId=namedId('next:'+r.uid);nextBefore=structuredClone(get(doc,'tasks',nextId)?.fields);
    complete(doc,r.uid,stamp);after=structuredClone(r.fields);nextAfter=structuredClone(get(doc,'tasks',nextId)?.fields);
  });
  if(!before)return;
  notice('已完成「'+before.title+'」',async()=>change(doc=>{
    const r=get(doc,'tasks',t.uid);
    if(!same(r?.fields,after)||!same(get(doc,'tasks',nextId)?.fields,nextAfter)||
      (!nextBefore && nextAfter && rows(doc,'tasks').some(x=>x.fields.parentId===nextId || x.fields.previousTaskId===nextId)))throw Error('后续记录已变动，请查看完成历史');
    put(doc,'tasks',t.uid,before);if(!nextBefore&&nextAfter)put(doc,'tasks',nextId,null);
  }));
}
function remove(doc,r){
  if(r.table==='tasks'){
    for(const child of rows(doc,'tasks'))if(child.fields.parentId===r.uid)child.fields.parentId=r.fields.parentId;
    for(const idea of rows(doc,'idea_points'))if(idea.fields.taskId===r.uid)put(doc,idea.table,idea.uid,null);
    if(get(doc,'task_options',r.uid))put(doc,'task_options',r.uid,null);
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
    if(action==='undo'){const fn=undo;$('#toast').hidden=true;undo=null;if(fn)await fn();return;}
    if(action==='choose'){const f=snapshot.conflicts[Number(b.dataset.index)];if(f){await state(id,s=>{s.choices[f.code]=b.dataset.choice==='1';});await sync();}return;}
    if(!t)return;
    if(action==='open'){selection=t;showDetails();return;}
    if(action==='complete'){await finish(t);return;}
    if(action==='delete-step'&&!confirm('删除这个心愿步骤？'))return;
    if(action==='delete'&&!confirm('删除这条记录？与其关联的想法或心愿步骤也会删除。'))return;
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
    });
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
  },{editor:['mode','timed','area','repeat','reminder'].includes(k)}).catch(err=>{fail(err);if(!text)showDetails();});
}
$('#editor').addEventListener('input',fieldEvent);$('#editor').addEventListener('change',fieldEvent);
$('#layer-options').onchange=e=>{layers[e.target.dataset.layer]=e.target.checked;localStorage.setItem('personald.layers',JSON.stringify(layers));renderCalendar(snapshot.doc,context(snapshot.doc),month,layers);};
function closeEditor(){selection=null;showDetails();}
$('#close').onclick=closeEditor;document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){closeEditor();$('#layer-options').hidden=true;}});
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
  }).catch(fail);
});
document.addEventListener('dragend',clearDrag);
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#install').hidden=false;});
$('#install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#install').hidden=true;}};
window.addEventListener('online',()=>{if(cfg)sync();});document.addEventListener('visibilitychange',()=>{if(cfg&&!document.hidden)sync();});
setInterval(()=>{if(cfg&&!busy&&!document.hidden&&!snapshot?.conflicts.length)sync();},30000);
await refresh();if(cfg)sync();else{status('仅保存在本机','local');if(!localStorage.getItem('personald.local'))openSettings();}
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(fail);
