let slot='';
export function selectSave(id){slot=id;}
export function saveKey(key){return 'xj.'+slot+'.'+key;}
export function apiUrl(path){
  return '/api'+path+(slot && path!=='/saves'?(path.includes('?')?'&':'?')+'save='+encodeURIComponent(slot):'');
}
export async function api(path, body, {timeout=14000}={}) {
  const response=await fetch(apiUrl(path),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(timeout)});
  let data;try{data=await response.json();}catch{throw new Error('星网连接中断');}
  if(!response.ok){const e=new Error(data.error??'请求失败');e.code=data.code;e.app=data.app;throw e;}
  if(data?.ok===false)throw new Error(data.reason??'操作未完成');
  return data;
}
export const appEvents = new EventTarget();
export function installedChanged() { appEvents.dispatchEvent(new Event('installed')); }
