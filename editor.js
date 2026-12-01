import {taskPlace, setTaskPlace} from './cities.js';
import {day,midnight,rows,get,task,namedId,ancestry,schedule,pad,shift} from './model.js';
import {esc,option,button,address,context} from './views.js';
const input=(key,label,value,type='text',extra='')=>'<label>'+label+'<input data-field="'+key+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
const select=(key,label,value,choices)=>'<label>'+label+'<select data-field="'+key+'">'+choices.map(([v,l])=>option(v,l,value)).join('')+'</select></label>';
const note=(key,value)=>'<label>备注<textarea data-field="'+key+'">'+esc(value)+'</textarea></label>';
export function wishPlan(doc,r,create=false){
  const root=namedId('wish-plan:'+r.uid);
  let current=get(doc,'tasks',root);
  if(!current && create){current={table:'tasks',uid:root,fields:task(r.fields.name)};doc.records.push(current);}
  const seen=new Set();
  while(current?.fields.completedAt&&!seen.has(current.uid)){seen.add(current.uid);const next=rows(doc,'tasks').find(t=>t.fields.previousTaskId===current.uid);if(!next)break;current=next;}
  return current;
}
const clock=time=>{const d=new Date(Number(time));return pad(d.getHours())+':'+pad(d.getMinutes());};
const whenInput=(field,label,value,timed)=>input(field,label,value?day(value)+(timed?'T'+clock(value):''):'',timed?'datetime-local':'date');
function scheduleFields(doc,r){
  const f=r.fields,timed=f.planTimed==='1',mode=f.plannedStartAt?'range':f.dueAt?'date':f.planScope==='week'?'week':'none';
  const repeat=f.repeatKind==='INTERVAL'?(f.repeatDays?'INTERVAL':'none'):f.repeatKind;
  const c=context(doc);
  let out=select('mode','计划安排',mode,[['none','无日期'],['week','本周'],['date','指定日期'],['range','跨多天']]);
  if(['date','range'].includes(mode)){
    out+= '<label><input type="checkbox" data-field="timed" '+(timed?'checked':'')+'> 精确到时分</label><div class="pair">'+(mode==='range'?whenInput('start','开始',f.plannedStartAt,timed):'')+whenInput('end',mode==='range'?'结束':'日期',f.dueAt,timed)+'</div>';
  }
  if(f.area==='CLEANING')out+=select('parent','所属日常大类',c.groupId(r),c.groups.map(g=>[g.id,g.name]));
  else out+=select('area','分类',f.area,[...new Map([[f.area,c.categories.get(f.area)||f.area],...[...c.categories].filter(([id])=>id!=='ITEMS')])]);
  out+=select('repeat','重复周期',repeat,[['none','单次'],['INTERVAL','间隔天数'],['WEEKLY','固定每周'],['MONTHLY','固定每月']]);
  if(repeat==='INTERVAL')out+=input('interval','间隔天数',f.repeatDays,'number','min="1" max="36500"');
  if(repeat==='MONTHLY')out+=input('monthday','每月几号',f.repeatMonthDay,'number','min="1" max="31"');
  if(repeat==='WEEKLY')out+='<div class="card-tools">'+['一','二','三','四','五','六','日'].map((label,i)=>'<label>'+label+'<input type="checkbox" data-field="weekday" value="'+(i+1)+'" '+(f.repeatWeekdays.split(',').includes(String(i+1))?'checked':'')+'></label>').join('')+'</div>';
  out+='<label><input type="checkbox" data-field="reminder" '+(f.reminderEnabled==='1'?'checked':'')+'> 手机日程提醒</label>';
  if(f.reminderEnabled==='1')out+=input('remindAt','提醒时间',pad(Math.floor(Number(f.reminderMinutes)/60))+':'+pad(Number(f.reminderMinutes)%60),'time');
  return out;
}
export function editorHTML(doc,r){
  const f=r.fields,isWish=r.table==='shopping_entries',isTask=r.table==='tasks',id=address(r.table,r.uid);
  if(r.table==='idea_points')return note('body',f.body)+button('to-task','转事项',id)+button('to-wish','转心愿',id)+button('delete','删除想法','class="danger"');
  if(!isWish&&!isTask){
    const lines=r.table==='timer_entries'?[f.title,Math.round(Number(f.elapsedSeconds)/60)+' 分钟',day(f.completedAt)]:[f.title,f.calendarName,day(f.startAt)+' 至 '+day(f.endAt)];
    return lines.map(v=>'<p>'+esc(v)+'</p>').join('');
  }
  const plan=isWish?wishPlan(doc,r):r;
  const editable=plan||{uid:'',fields:task(f.name)};
  let html=input('title',isWish?'心愿名称':'名称',isWish?f.name:f.title,'text','class="big" maxlength="500"')+note('note',isWish?f.description:f.note);
  if(isTask&&f.completedAt)html+='<p class="hist">实际完成时间 · '+esc(new Date(Number(f.completedAt)).toLocaleString('zh-CN'))+'</p>';
  if(isWish)html+=input('need','需求等级',f.needLevel)+input('price','大致价格（元）',f.estimatedPriceCents==null?'':(Number(f.estimatedPriceCents)/100),'number','step="0.01" min="0"')+button('purchase',f.purchasedAt?'撤销已实现':'标记已实现',id);
  if(f.isGroup!=='1'){
    html+=scheduleFields(doc,editable);
    if(isTask)html+=input('place','地点（可选）',taskPlace(doc,r.uid),'text','maxlength="60" placeholder="例如 上海"')+
      '<p class="muted">'+(f.dueAt?'地点随计划时间生效，期间暂停居家提醒。':'设定具体日期后，地点才会生效。')+'</p>';
  }
  const children=isWish?rows(doc,'wish_steps').filter(s=>s.fields.wishId===r.uid):rows(doc,'tasks').filter(t=>t.fields.parentId===r.uid && !t.fields.archivedAt);
  html+='<h3>子任务 <small>'+children.length+'</small></h3>'+children.map(ch=>'<div class="row" '+address(ch.table,ch.uid)+'>'+button('child-check',ch.fields.completedAt?'已完成':'○','aria-label="切换子任务完成状态"')+(isWish?'<input data-step="'+esc(ch.uid)+'" value="'+esc(ch.fields.title)+'" aria-label="步骤名称">'+button('delete-step','×','aria-label="删除步骤"'):button('open',esc(ch.fields.title),'class="title"'))+'</div>').join('')+'<form data-add="child"><input placeholder="输入子任务，回车添加" required></form>';
  const history=plan?series(doc,plan.uid).filter(t=>t.fields.completedAt):[];
  html+='<details><summary>完成历史 · '+(history.length+(isWish&&f.purchasedAt?1:0))+'</summary>'+[...history.map(t=>[t.fields.completedAt,t.fields.title]),...(isWish&&f.purchasedAt?[[f.purchasedAt,f.name]]:[])].sort((a,b)=>Number(b[0])-Number(a[0])).map(([time,title])=>'<p class="hist">'+esc(new Date(Number(time)).toLocaleString('zh-CN'))+' · '+esc(title)+'</p>').join('')+'</details>';
  if(isTask&&!f.completedAt&&f.isGroup!=='1')html+=button('complete','标记完成',id);
  return html+button('delete','删除','class="danger"');
}
export function series(doc,id){
  const tasks=rows(doc,'tasks'),byId=new Map(tasks.map(r=>[r.uid,r]));
  const root=ancestry(id,byId,'previousTaskId').at(-1)?.uid;
  return tasks.filter(r=>ancestry(r.uid,byId,'previousTaskId').at(-1)?.uid===root);
}
export function editField(doc,r,k,value,checked){
  const wish=r.table==='shopping_entries',f=r.fields;
  if(k==='title'){
    if(!value.trim())throw Error('名称不能为空');
    if(wish){const plan=wishPlan(doc,r);if(plan)plan.fields.title=value;f.name=value;}else f.title=value;return;
  }
  if(k==='place' && !wish){setTaskPlace(doc,r.uid,value);return;}
  if(k==='note'){f[wish?'description':'note']=value;return;}
  if(k==='body'){if(!value.trim()||value.length>8000)throw Error('想法需填写 1–8000 字');f.body=value;return;}
  if(k==='need'){f.needLevel=value;return;}
  if(k==='price'){if(value && (!Number.isFinite(+value)||+value<0))throw Error('价格无效');f.estimatedPriceCents=value?String(Math.round(+value*100)):null;return;}
  const p=(wish?wishPlan(doc,r,true):r).fields;
  switch(k){
    case 'mode':
      if(value==='none'||value==='week')schedule(p,value);
      else {const base=p.plannedStartAt||p.dueAt||String(midnight(day()));p.dueAt=value==='range'?(p.plannedStartAt?p.dueAt:String(shift(base,1))):base;
        if(value==='range')p.plannedStartAt=base;else delete p.plannedStartAt;p.planScope='date';p.weekOf=null;p.autoDue='0';}
      break;
    case 'start':case 'end':{
      const time=p.planTimed==='1'?new Date(value).getTime():midnight(value);
      if(!Number.isFinite(time))throw Error('日期无效');
      const start=k==='start'?time:Number(p.plannedStartAt),end=k==='end'?time:Number(p.dueAt);
      if(p.plannedStartAt&&(start>end || p.planTimed==='1'&&start===end))throw Error('结束时间须晚于开始时间');
      p[k==='start'?'plannedStartAt':'dueAt']=String(time);p.autoDue='0';break;
    }
    case 'timed':
      if(checked)p.planTimed='1';else{delete p.planTimed;for(const key of ['dueAt','plannedStartAt'])if(p[key])p[key]=String(midnight(day(p[key])));}break;
    case 'area':p.area=value;if(p.parentId && get(doc,'tasks',p.parentId)?.fields.area!==value)p.parentId=null;break;
    case 'parent':p.parentId=value==='0'?null:value;break;
    case 'repeat':
      p.repeatKind=value==='none'?'INTERVAL':value;p.repeatDays=value==='INTERVAL'?'30':null;p.repeatWeekdays=value==='WEEKLY'?String(new Date().getDay()||7):'';p.repeatMonthDay=value==='MONTHLY'?String(new Date().getDate()):null;break;
    case 'interval':case 'monthday':if(!Number.isInteger(+value)||+value<1||+value>(k==='interval'?36500:31))throw Error('重复周期无效');p[k==='interval'?'repeatDays':'repeatMonthDay']=value;break;
    case 'weekday':{const set=new Set(p.repeatWeekdays.split(',').filter(Boolean));if(checked)set.add(value);else set.delete(value);if(!set.size)throw Error('至少保留一个重复日');p.repeatWeekdays=[...set].sort().join(',');break;}
    case 'reminder':p.reminderEnabled=checked?'1':'0';break;
    case 'remindAt':{const [h,m]=value.split(':').map(Number);if(!(h>=0&&h<=23&&m>=0&&m<=59))throw Error('提醒时间无效');p.reminderMinutes=String(h*60+m);break;}
  }
}
