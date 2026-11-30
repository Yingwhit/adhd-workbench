import {day,midnight,shift,daysBetween,monday,pad,rows,get,ancestry} from './model.js';
export const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const address=(table,id)=>'data-table="'+esc(table)+'" data-id="'+esc(id)+'"';
export const button=(action,label,attr='')=>'<button type="button" data-action="'+action+'" '+attr+'>'+label+'</button>';
export const option=(val,label,selected)=>'<option value="'+esc(val)+'" '+(val===selected?'selected':'')+'>'+esc(label)+'</option>';
export const vacant=txt=>'<p class="empty">'+txt+'</p>';
export const tones=[['#FFFBEB','#F59E0B'],['#F0F9FF','#0EA5E9'],['#F0FDF4','#00C853'],['#F8FAFC','#94A3B8'],['#F7FEE7','#84CC16']];
export function context(doc){
  const tasks=rows(doc,'tasks'),map=new Map(tasks.map(r=>[r.uid,r]));
  const active=tasks.filter(r=>!ancestry(r.uid,map,'parentId').some(p=>p.fields.archivedAt));
  const settings=new Map(rows(doc,'task_options').map(r=>[r.uid,r.fields]));
  function group(id,name){
    const opt=settings.get(id)||{};
    const index=opt.colorIndex==null?(id==='0'?3:/猫/.test(name)?0:/鱼/.test(name)?1:/牙刷/.test(name)?4:2):Number(opt.colorIndex);
    let [fill,line]=tones[index]||tones[2];
    if(opt.accent){line='#'+(Number(opt.accent)>>>0).toString(16).padStart(8,'0').slice(-6);fill=line+'10';}
    return {id,name:id==='0'?(opt.groupLabel||name):name,fill,line,rank:Number(opt.sortRank??2147483647),home:opt.homeOnly==null?(id==='0'||/猫|鱼缸|牙刷|居家|家务/.test(name)):opt.homeOnly==='1'};
  }
  const groups=[...active.filter(r=>r.fields.isGroup==='1'&&r.fields.area==='CLEANING').map(r=>group(r.uid,r.fields.title)),group('0','通用')].sort((a,b)=>a.rank-b.rank);
  const pending=active.filter(r=>r.fields.isGroup!=='1'&&!r.fields.completedAt);
  const trips=rows(doc,'travel_periods'),away=trips.find(r=>!r.fields.endAt);
  const categories=new Map([['GENERAL','事项'],['STUDY','学习'],['PET','宠物'],['IDEA','想法'],['CLEANING','日常 / 家务'],...rows(doc,'categories').map(r=>[r.uid,r.fields.name])]);
  function groupId(r){return ancestry(r.uid,map,'parentId').slice(1).find(p=>p.fields.isGroup==='1'&&p.fields.area==='CLEANING')?.uid||'0';}
  return {tasks,map,active,pending,groups,groupId,away,trips,categories,settings};
}
function labelDate(f){return f.dueAt?day(f.dueAt).slice(5).replace('-','/'):(f.planScope==='week'?'周计划':'');}
function row(r,weekly=false){
  return '<div class="row '+(weekly?'week-task':'')+'" draggable="true" '+address(r.table,r.uid)+'>'+button('complete','','class="mark" aria-label="完成 '+esc(r.fields.title)+'"')+button('open',esc(r.fields.title),'class="title"')+'<time>'+esc(labelDate(r.fields))+'</time></div>';
}
export function renderLists(doc,c){
  const $=id=>document.getElementById(id);
  const groupSelect=$('group'),previous=groupSelect.value||'0';
  groupSelect.innerHTML=c.groups.map(g=>option(g.id,g.name,previous)).join('');
  const chores=c.pending.filter(r=>r.fields.area==='CLEANING');
  const due=r=>r.fields.dueAt?day(r.fields.dueAt):r.fields.planScope==='week'&&r.fields.weekOf?day(shift(midnight(r.fields.weekOf),6)):r.fields.repeatDays||r.fields.repeatKind!=='INTERVAL'?day(r.fields.createdAt):'';
  $('routine-count').textContent=chores.length;
  $('tracks').innerHTML=c.groups.map(g=>{
    const members=chores.filter(r=>c.groupId(r)===g.id).sort((a,b)=>(due(a)||'9999').localeCompare(due(b)||'9999'));
    if(!members.length)return '';
    const quiet=c.away&&g.home;
    return '<div class="track '+(quiet?'quiet':'')+'" style="--rail:'+g.fill+';--accent:'+g.line+'"><span class="bookmark" title="'+esc(g.name)+'">'+esc(g.name.includes('护理')?'护理':g.name.slice(0,2))+'</span><div class="tiles">'+members.map(r=>{
      const d=due(r),n=d?daysBetween(day(),d):null;
      const status=quiet?'居家暂停':n==null?'无日期':n<0?'超'+(-n)+'天':n===0?'今天':n+'天后';
      return '<div class="tile '+(!quiet&&n!==null?(n<0?'late':n===0?'due':''):'')+'" '+address(r.table,r.uid)+'>'+button('complete','<b>'+esc(r.fields.title)+'</b><small>'+status+'</small>','class="done-tile" title="完成 '+esc(r.fields.title)+'"')+button('open','⋯','title="编辑详情" aria-label="编辑 '+esc(r.fields.title)+'"')+'</div>';
    }).join('')+'</div></div>';
  }).join('') || vacant('还没有待做日常');
  const ordinary=c.pending.filter(r=>!['CLEANING','IDEA','ITEMS'].includes(r.fields.area)).sort((a,b)=>Number(a.fields.dueAt||Infinity)-Number(b.fields.dueAt||Infinity));
  $('task-count').textContent=ordinary.length;$('tasks').innerHTML=ordinary.map(r=>row(r)).join('')||vacant('暂无待办事项');
  const weekly=c.pending.filter(r=>r.fields.planScope==='week'&&!r.fields.dueAt&&r.fields.weekOf===monday()&&r.fields.area!=='CLEANING');
  $('week-count').textContent=weekly.length;$('week-range').textContent=monday().slice(5)+' — '+day(shift(midnight(monday()),6)).slice(5);
  $('week-tasks').innerHTML=weekly.map(r=>row(r,true)).join('')||vacant('拖入事项，或直接输入');
  $('wishes').innerHTML=rows(doc,'shopping_entries').sort((a,b)=>Boolean(a.fields.purchasedAt)-Boolean(b.fields.purchasedAt)).map(r=>'<div class="row" '+address(r.table,r.uid)+'>'+button('open',esc(r.fields.name),'class="title"')+'<span class="tag">'+esc(r.fields.purchasedAt?'已实现':r.fields.needLevel)+'</span></div>').join('')||vacant('暂无心愿');
  const ideas=[...c.pending.filter(r=>r.fields.area==='IDEA'),...rows(doc,'idea_points')];
  $('ideas').innerHTML=ideas.map(r=>'<div class="row" '+address(r.table,r.uid)+'>'+button('open',esc(r.fields.title||r.fields.body),'class="title"')+button('to-task','转事项','class="mini"')+button('to-wish','转心愿','class="mini"')+'</div>').join('')||vacant('暂无想法');
  $('edit-city').hidden=!c.away;
  $('geo').textContent=c.away?'✈️ 外出中'+(c.away.fields.location?' · '+c.away.fields.location:''):'📍 常住地';
}
export const layerNames={planned:'待办事项',done:'已完成事项',imports:'手机日历',focus:'计时记录',routines:'家务完成记录',trips:'外出足迹'};
function dateRange(start,end,exclusive=false,utc=false){
  const local=utc?t=>new Date(Number(t)).toISOString().slice(0,10):day;
  return [local(start),local(exclusive&&Number(end)>Number(start)?Number(end)-1:end)];
}
export function calendarEvents(doc,c,layers){
  const events=[];
  function add(r,title,start,end,fill,stripe,extra={}) {events.push({r,title,start,end,fill,stripe,...extra});}
  for(const r of c.active){
    const f=r.fields,done=!!f.completedAt,routine=['CLEANING','ITEMS'].includes(f.area);
    if(f.isGroup==='1'||(routine?(!done||!layers.routines):done?!layers.done:!layers.planned))continue;
    if(!done&&!f.dueAt)continue;
    const [start,end]=done?[day(f.completedAt),day(f.completedAt)]:dateRange(f.plannedStartAt||f.dueAt,f.dueAt,f.planTimed==='1'&&!!f.plannedStartAt);
    const opt=ancestry(r.uid,c.map,'previousTaskId').map(p=>c.settings.get(p.uid)).find(Boolean);
    const special=opt?.occasion?opt.occasion!=='none':/生日|纪念日|birthday|anniversary/i.test(f.title);
    const color=get(doc,'categories',f.area)?.fields.color;
    const stripe=special?'#F59E0B':Number(color)?'#'+(Number(color)>>>0).toString(16).padStart(8,'0').slice(-6):f.area==='STUDY'?'#0EA5E9':'#00C853';
    add(r,(special?'🎂 ':'')+f.title,start,end,special?'#FFEDD5':stripe+'23',stripe,{done,drag:true});
  }
  if(layers.imports)for(const r of rows(doc,'imported_calendar_events')){
    const f=r.fields,[start,end]=dateRange(f.startAt,f.endAt,true,f.allDay==='1'),birth=/生日|纪念日|birthday|anniversary/i.test(f.title+f.calendarName);
    add(r,(birth?'🎂 ':'')+f.title,start,end,birth?'#FFEDD5':'#E0F2FE',birth?'#F59E0B':'#0EA5E9');
  }
  if(layers.focus)for(const r of rows(doc,'timer_entries')){const d=day(r.fields.completedAt);add(r,'◷ '+r.fields.title,d,d,'#F1F5F9','#94A3B8');}
  if(layers.trips)for(const r of c.trips)add(r,'✈ '+(r.fields.location||'外出'),day(r.fields.startAt),day(r.fields.endAt||Date.now()),'#DCFCE7','#15803D');
  return events;
}
export function renderCalendar(doc,c,month,layers){
  const first=month+'-01',last=day(new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getTime());
  document.querySelector('#month-label').textContent=month.slice(0,4)+'年 '+Number(month.slice(5))+'月';
  const events=calendarEvents(doc,c,layers);
  let html='';
  for(let start=monday(first);start<=last;start=day(shift(midnight(start),7))){
    const days=Array.from({length:7},(_,i)=>day(shift(midnight(start),i))),lanes=[];
    const bars=events.filter(e=>e.start<=days[6]&&e.end>=start).sort((a,b)=>a.start.localeCompare(b.start)||b.end.localeCompare(a.end)).map(e=>{
      const left=Math.max(0,daysBetween(start,e.start)),right=Math.min(6,daysBetween(start,e.end));
      let lane=lanes.findIndex(end=>end<left);if(lane<0)lane=lanes.length;lanes[lane]=right;
      return button('open',esc(e.title),address(e.r.table,e.r.uid)+' data-origin="'+days[left]+'" '+(e.drag?'draggable="true"':'')+' class="event '+(e.done?'finished':'')+'" title="'+esc(e.title)+'" style="grid-column:'+(left+1)+' / span '+(right-left+1)+';grid-row:'+(lane+1)+';--fill:'+e.fill+';--stripe:'+e.stripe+'"');
    });
    html+='<div class="week" data-start="'+start+'" style="min-height:'+Math.max(82,30+21*lanes.length)+'px">'+days.map((d,i)=>{
      const work=get(doc,'work_overrides',d),off=work?work.fields.isWorking==='0':i>=5;
      return '<div class="daycell '+(off?'off ':'')+(d.startsWith(month)?'':'other')+'" data-drop="'+d+'"><button type="button" class="day-number '+(d===day()?'current':'')+'" data-day="'+d+'" aria-label="在 '+d+' 录入事项">'+Number(d.slice(-2))+'</button></div>';
    }).join('')+'<div class="events">'+bars.join('')+'</div></div>';
  }
  document.querySelector('#calendar').innerHTML=html;
}
