import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceTimeline, transfer } from '../src/economy.js';
import { makeWorld } from './helpers.js';
import { curveSeries, curveGeometry } from '../../web/js/bank.js';
const DAY=86400000;
test('信宝余额曲线包含超过三十笔的流水，时间顺序和余额准确',t=>{
  const w=makeWorld();t.after(()=>w.close());
  const me=w.playerId(),initial=w.bank().balance;
  for(let i=0;i<45;i++) {w._t+=1000;assert.equal(transfer(w,{from:me,to:'npc:zhou',amount:10,reason:'测试'}).ok,true);}
  const bank=w.bank();assert.equal(bank.history.length,30);assert.equal(bank.balance,initial-450);
  const points=curveSeries(balanceTimeline(w,me),'day');assert.equal(points.at(-1).value,bank.balance);assert.equal(points[0].value,initial);
  assert.equal(w.apps().find(a=>a.id==='bank').name,'信宝');
  const geometry=curveGeometry(points);
  assert.ok(geometry.coordinates.every(p=>p.x>=20&&p.x<=332&&p.y>=50&&p.y<=174&&p.x%2===0&&p.y%2===0));
  assert.ok(!geometry.path.includes('NaN'));
});
test('信宝四种范围保留窗口起点的余额，开户前不伪造历史',()=>{
  const now=Date.UTC(2387,2,14,8),timeline={now,since:now-366*DAY,openedAt:now-20*DAY,opening:0,changes:[{t:now-20*DAY,delta:5000},{t:now-2*DAY,delta:-100},{t:now-3600000,delta:200}]};
  for(const period of ['day','week','month','year']) {
    const p=curveSeries(timeline,period,4);assert.equal(p.at(-1).value,5100);assert.ok(p[0].t>=timeline.openedAt);
    assert.ok(!curveGeometry(p).path.includes('NaN'));
  }
  assert.equal(curveSeries(timeline,'day',4)[0].value,4900);
  const fresh=curveSeries({now,since:now-366*DAY,openedAt:now,opening:0,changes:[{t:now,delta:5000}]},'year');
  assert.deepEqual(fresh.map(p=>p.value),[5000,5000]);assert.ok(!curveGeometry(fresh).path.includes('NaN'));
});
