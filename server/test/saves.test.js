import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { saveFiles } from '../src/saves.js';
import { onboardingState, setProfile, installApp } from '../src/agents/assistant.js';
import { getActor } from '../src/actors.js';

test('存档列表、独立新档、自动保存读档和路径隔离',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xingji-saves-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const saves=saveFiles(dir,()=>null);
  const a=saves.create('晨星号'),b=saves.create('远航');
  assert.equal(saves.list().length,2);
  assert.throws(()=>saves.create('../escape'),/存档名/);
  assert.throws(()=>saves.open('../escape'),/存档/);
  assert.throws(()=>saves.open(Buffer.from('../escape').toString('base64url')),/存档/);
  setProfile(a.world,'name','林舟');a.world.close();
  const resumed=saves.open(a.id);
  assert.equal(getActor(resumed,'player:me').name,'林舟');
  assert.equal(getActor(b.world,'player:me').name,'无名船长');
  assert.deepEqual(onboardingState(resumed).missing,['gender','ship','assistant','handle']);
  assert.equal(resumed.apps().find(a=>a.id==='xingxun').installed,true);
  assert.deepEqual(resumed.apps().filter(a=>a.installed).map(a=>a.id),['xingxun','market']);
  resumed.close();b.world.close();
});
