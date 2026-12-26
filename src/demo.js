import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Store } from './store.js';
import { Office } from './office.js';
const dir = await mkdtemp(join(tmpdir(), 'office-demo-'));
try {
  const bots = JSON.parse(await readFile(new URL('../config/bots.json', import.meta.url), 'utf8'));
  const store = await new Store(dir).init();
  const office = new Office(store, bots, { OFFICE_MODE: 'demo' });
  await office.submit({ text: '/data 查询上周各项目订单情况' });
  await office.submit({ text: '/ops 生成本周运维周报' });
  await setTimeout(100);
  console.log(JSON.stringify([...store.tasks.values()], null, 2));
} finally { await rm(dir, { recursive: true, force: true }); }
