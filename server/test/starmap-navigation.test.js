import test from 'node:test';
import assert from 'node:assert/strict';
import {createMap,createState,serializeState,beginTransit,cancelTransit,transitStatus,updateTransit,routeTo,anomalies,MINUTE,formatMinutes} from '../../web/js/starmap-data.js';
import {nextMidnight,advanceToMidnight,readClock,settlingSleep} from '../../web/js/game-clock.js';

const map=createMap();
const safeRoute=()=>{
  const state=createState(map);
  const target=map.planets.find(p=>p.q===7&&p.r===-5);
  const route=routeTo(map,state,map.byKey.get(`${target.q},${target.r}`));
  assert.ok(route?.length>=3);
  return {state,route};
};

test('星图包含 721 个六边格和 30 个独立星球',()=>{
  const state=createState(map);
  assert.equal(map.byKey.size,721);
  assert.equal(map.planets.length,30);
  assert.equal(new Set(map.planets.map(p=>p.name)).size,30);
  state.revealed=new Set(map.byKey.keys());
  for(const p of map.planets){
    assert.equal(map.byKey.get(`${p.q},${p.r}`).planet,p);
    assert.ok(p.habitat&&p.resources.length>0&&p.summary);
    assert.ok(routeTo(map,state,p));
  }
});

test('启航只建立计划，不立即移动或增加航行时间',()=>{
  const {state,route}=safeRoute(),departAt=5000;
  const before={...state.position},elapsed=state.elapsed,flightMinutes=state.flightMinutes;
  beginTransit(state,route.slice(0,3),departAt);
  assert.deepEqual(state.position,before);
  assert.equal(state.elapsed,elapsed);
  assert.equal(state.flightMinutes,flightMinutes);
  assert.equal(transitStatus(state,departAt).progress,0);
  assert.deepEqual(transitStatus(state,departAt).origin,before);
  assert.equal(transitStatus(state,departAt).route.length,3);
  assert.equal(updateTransit(map,state,departAt+route[0].minutes*MINUTE-1,anomalies(map,state)).arrived,0);
  assert.deepEqual(state.position,before);
});

test('飞船按每一段 ETA 到达，不会一次跳过多格',()=>{
  const {state,route}=safeRoute(),departAt=Date.UTC(2387,2,14,8);
  const planned=route.slice(0,3),weather=anomalies(map,state);
  beginTransit(state,planned,departAt);
  assert.equal(transitStatus(state,departAt+planned[0].minutes*MINUTE/2).progress,.5);
  const firstAt=departAt+planned[0].minutes*MINUTE;
  const first=updateTransit(map,state,firstAt,weather);
  assert.equal(first.arrived,1);
  assert.deepEqual(state.position,{q:planned[0].q,r:planned[0].r});
  assert.equal(state.flightMinutes,planned[0].minutes);
  assert.ok(state.inTransit);
  const secondAt=departAt+(planned[0].minutes+planned[1].minutes)*MINUTE;
  const second=updateTransit(map,state,secondAt,weather);
  assert.equal(second.arrived,1);
  assert.deepEqual(state.position,{q:planned[1].q,r:planned[1].r});
  assert.ok(state.inTransit);
  const thirdAt=secondAt+planned[2].minutes*MINUTE;
  const third=updateTransit(map,state,thirdAt,weather);
  assert.equal(third.arrived,1);
  assert.equal(third.complete,true);
  assert.equal(state.inTransit,null);
  assert.deepEqual(state.position,{q:planned[2].q,r:planned[2].r});
});

test('在途计划写入存档后可恢复原 ETA',()=>{
  const {state,route}=safeRoute(),departAt=123456789;
  beginTransit(state,route.slice(0,2),departAt);
  const saved=createState(map,JSON.parse(serializeState(state)));
  assert.deepEqual(saved.inTransit,state.inTransit);
  assert.deepEqual(saved.position,state.position);
  assert.equal(transitStatus(saved,departAt+20*MINUTE).segmentEnd,departAt+route[0].minutes*MINUTE);
});

test('所有可通行格耗时一天，睡到午夜只推进实际经过的小时数',()=>{
  const {state,route}=safeRoute();
  assert.ok(map.cells.filter(c=>c.type!=='blackhole').every(c=>c.minutes===1440));
  const departAt=Date.UTC(2387,2,14,8);
  beginTransit(state,route.slice(0,3),departAt);
  assert.equal(formatMinutes(transitStatus(state,departAt).remaining),'3天');
  const midnight=nextMidnight({now:departAt,local:'星历2387年3月14日 08:00'});
  assert.equal(midnight.now,Date.UTC(2387,2,15));
  assert.equal(updateTransit(map,state,midnight.now,new Set()).arrived,0);
  assert.equal(transitStatus(state,midnight.now).progress,2/3);
  assert.equal(formatMinutes(transitStatus(state,midnight.now).remaining),'2天 8小时');
  assert.equal(updateTransit(map,state,departAt+1440*MINUTE,new Set()).arrived,1);
});

test('旧航程已完成的格子按原耗时入账，当前格从原进度改为一天',()=>{
  const {state,route}=safeRoute();
  const start=Date.UTC(2387,2,14,8);
  beginTransit(state,route.slice(0,3).map(c=>({...c,minutes:60})),start);
  const saved=createState(map,JSON.parse(serializeState(state)));
  const now=start+90*MINUTE;
  updateTransit(map,saved,now,new Set());
  assert.equal(saved.flightMinutes,60);
  assert.equal(transitStatus(saved,now).progress,.5);
  assert.equal(transitStatus(saved,now).remaining,2160);
  assert.equal(updateTransit(map,saved,now+720*MINUTE,new Set()).arrived,1);
});

test('后台结算延迟时，桌面与星图直接读取当地跨年零点，重复触发只提交一次',async t=>{
  let resolve,calls=0;
  t.mock.method(globalThis,'fetch',()=>{calls++;return new Promise(r=>{resolve=r;});});
  const clock={now:Date.UTC(2387,11,31,15,59,24),local:'星历2387年12月31日 23:59'};
  const work=advanceToMidnight(clock);
  await advanceToMidnight(clock);
  assert.equal(calls,1);
  assert.equal((await readClock()).local,'星历2388年1月1日 00:00');
  assert.equal((await readClock()).now,Date.UTC(2387,11,31,16));
  resolve(Response.json({ok:true}));
  await work;
  assert.equal(settlingSleep(),false);
});

test('取消航行会停在最近抵达的航点',()=>{
  const {state,route}=safeRoute(),departAt=123456789,planned=route.slice(0,3);
  beginTransit(state,planned,departAt);
  updateTransit(map,state,departAt+planned[0].minutes*MINUTE,anomalies(map,state));
  const stopped={...state.position};
  assert.equal(cancelTransit(state,departAt+(planned[0].minutes+720)*MINUTE),true);
  assert.equal(state.flightMinutes,planned[0].minutes+720);
  assert.equal(state.inTransit,null);
  updateTransit(map,state,departAt+planned.reduce((n,c)=>n+c.minutes,0)*MINUTE,anomalies(map,state));
  assert.deepEqual(state.position,stopped);
  assert.equal(cancelTransit(state),false);
});

test('黑洞无法进入，导航会选择绕行路径',()=>{
  const state=createState(map),weather=anomalies(map,state);
  assert.equal(routeTo(map,state,map.byKey.get('-2,-1')),null);
  const route=routeTo(map,state,map.byKey.get('-4,-2'));
  assert.ok(route);
  assert.ok(route.every(c=>c.type!=='blackhole'&&!weather.has(c.key)));
});
