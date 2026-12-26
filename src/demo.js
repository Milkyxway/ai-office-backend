import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from './store.js';
import { Office } from './office.js';
const dir = await mkdtemp(join(tmpdir(), 'office-demo-'));
try {
  const bots = JSON.parse(await readFile(new URL('../config/bots.json', import.meta.url), 'utf8'));
  const store = await new Store(dir).init();
  const office = new Office(store, bots, { OFFICE_MODE:'demo' });
  const task = await office.submit({ text:'/data 查询上周各项目订单情况' });
  for (let i=0;i<100 && store.tasks.get(task.id)?.status !== 'awaiting_confirmation';i++) await delay(10);
  await office.confirm(task.id);
  for (let i=0;i<100 && store.tasks.get(task.id)?.status !== 'completed';i++) await delay(10);
  console.log(JSON.stringify(store.tasks.get(task.id),null,2));
} finally { await rm(dir,{recursive:true,force:true}); }
