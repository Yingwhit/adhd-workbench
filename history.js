import {get, key, put, rows, same} from './model.js';

const trashPrefix = 'trash:v1:';
const lifetime = 30 * 86400000;
const freshOptions = {homeOnly:null,occasion:null,leadDays:null,colorIndex:null,accent:null,sortRank:null,groupLabel:null};

export function changesBetween(before, after) {
  const old = new Map(before.records.map(record => [key(record),record]));
  const current = new Map(after.records.map(record => [key(record),record]));
  return [...new Set([...old.keys(), ...current.keys()])].flatMap(id => {
    const before = old.get(id), after = current.get(id);
    return same(before,after) ? [] : [structuredClone({before,after})];
  });
}

/** Roll back only the fields written by this operation. Stop on conflicting edits. */
export function reverseChanges(doc, changes) {
  const index = new Map(doc.records.map(record => [key(record),record]));
  const removedTasks = new Set();
  const restored = [];
  for (const {before,after} of changes) {
    const record = after ?? before;
    const current = index.get(key(record));
    if (after?.fields?.groupLabel?.startsWith(trashPrefix) &&
        (!same(current?.fields,after.fields) || Date.now()-trashItem(after)?.deletedAt >= lifetime))
      throw Error('回收站记录已变更或清理，无法撤销');
    if (before?.fields && after?.fields) {
      if (!current?.fields) throw Error('记录已在其他地方变更，无法安全撤销');
      const fields = {...current.fields};
      for (const name of new Set([...Object.keys(before.fields),...Object.keys(after.fields)])) {
        if (before.fields[name] === after.fields[name]) continue;
        if (fields[name] !== after.fields[name] && fields[name] !== before.fields[name]) throw Error('同一字段已被修改，无法安全撤销');
        if (Object.hasOwn(before.fields,name)) fields[name] = before.fields[name]; else delete fields[name];
      }
      restored.push([record,fields]);
    } else {
      if (!same(current?.fields ?? null,after?.fields ?? null) && !same(current?.fields ?? null,before?.fields ?? null))
        throw Error('记录已在其他地方变更，无法安全撤销');
      if (record.table === 'tasks' && !before?.fields && after?.fields) removedTasks.add(record.uid);
      restored.push([record,before?.fields ?? null]);
    }
  }
  for (const [record, fields] of restored) put(doc,record.table,record.uid,fields);
  const newLinks = doc.records.some(({table,fields}) => fields && (
    table==='tasks' && (removedTasks.has(fields.parentId) || removedTasks.has(fields.previousTaskId)) ||
    ['idea_points','timer_entries'].includes(table) && removedTasks.has(fields.taskId)));
  if (newLinks) throw Error('后续记录已有新关联，无法安全撤销');
}

function trashItem(record) {
  const payload = record.fields?.groupLabel;
  if (!payload?.startsWith(trashPrefix)) return null;
  try {
    const value = JSON.parse(payload.slice(trashPrefix.length));
    if (!value.task || typeof value.task.title !== 'string' || !Number.isFinite(value.deletedAt)) return null;
    return {...value, uid:record.uid};
  } catch { return null; }
}

export function trashEntries(doc, now = Date.now()) {
  return rows(doc,'task_options').map(trashItem)
    .filter(item => item && now-item.deletedAt < lifetime && !get(doc,'tasks',item.uid))
    .sort((a,b) => b.deletedAt-a.deletedAt);
}

export function moveTasksToTrash(doc, tasks, now = Date.now()) {
  const selected = new Set(tasks.map(task => task.uid));
  const all = new Map(rows(doc,'tasks').map(task => [task.uid,task]));
  function group(records, field) {
    const groups=new Map();
    for (const record of records) {
      const id=record.fields[field];
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id).push(record);
    }
    return groups;
  }
  const children = group(all.values(),'parentId');
  const points = group(rows(doc,'idea_points'),'taskId');
  const items = tasks.map(task => {
    const owner = get(doc,'task_options',task.uid);
    let fallback = task.fields.parentId;
    const seen = new Set([task.uid]);
    while (selected.has(fallback) && !seen.has(fallback)) {
      seen.add(fallback);
      fallback = all.get(fallback)?.fields.parentId ?? null;
    }
    if (seen.has(fallback)) fallback = null;
    return [task.uid, {
      deletedAt:now,task:structuredClone(task.fields),options:owner?.fields ?? null,fallback,
      children:(children.get(task.uid) ?? []).map(child => ({id:child.uid,fallback})),
      points:(points.get(task.uid) ?? []).map(point => ({id:point.uid,fields:point.fields}))
    }];
  });
  for (const [id,item] of items) {
    for (const child of item.children) if (!selected.has(child.id)) all.get(child.id).fields.parentId=child.fallback;
    for (const point of item.points) put(doc,'idea_points',point.id,null);
    put(doc,'tasks',id,null);
    put(doc,'task_options',id,{...freshOptions,groupLabel:trashPrefix+JSON.stringify(item)});
  }
}

export function restoreTask(doc, uid) {
  const entry = get(doc,'task_options',uid), item=entry && trashItem(entry);
  if (!item || get(doc,'tasks',uid) || Date.now()-item.deletedAt >= lifetime) throw Error('该记录已恢复或超过保留期限');
  const parent=item.task.parentId;
  const parentId=parent && !get(doc,'tasks',parent) ? (item.fallback ?? null) : parent;
  put(doc,'tasks',uid,{...item.task,parentId});
  put(doc,'task_options',uid,item.options ?? null);
  for (const point of item.points ?? []) {
    if (get(doc,'idea_points',point.id)) continue;
    put(doc,'idea_points',point.id,point.fields);
  }
  for (const {id,fallback} of item.children ?? []) {
    const child=get(doc,'tasks',id);
    if (child && child.fields.parentId===fallback) child.fields.parentId=uid;
  }
}

export function purgeTrash(doc, now=Date.now(), selected=null) {
  let count=0;
  for (const record of rows(doc,'task_options')) {
    const item=trashItem(record);
    if (!item || (selected!==null ? item.uid!==selected : now-item.deletedAt<lifetime)) continue;
    put(doc,'task_options',item.uid,get(doc,'tasks',item.uid) ? item.options ?? null : null);
    count++;
  }
  return count;
}
