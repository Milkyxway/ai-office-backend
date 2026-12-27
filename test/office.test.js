import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Store } from '../src/store.js';
import { Office } from '../src/office.js';

const bots = JSON.parse(await readFile(new URL('../config/bots.json', import.meta.url), 'utf8'));
test('routes, deduplicates events and persists completed tasks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'office-test-'));
  try {
    const store = await new Store(dir).init();
    const office = new Office(store, bots, { OFFICE_MODE: 'demo' });
    assert.equal(office.route('/data 测试').id, 'data');
    assert.equal(office.route('取数并查CQT'), undefined);
    const [a, b] = await Promise.all([
      office.submit({ text: '/data 查询数据', eventId: 'event-1' }),
      office.submit({ text: '/data 查询数据', eventId: 'event-1' })
    ]);
    assert.equal(a.id, b.id);
    for (let i = 0; i < 100 && store.tasks.get(a.id)?.status !== 'awaiting_confirmation'; i++) await setTimeout(10);
    assert.equal(store.tasks.get(a.id).status, 'awaiting_confirmation');
    await office.confirm(a.id);
    for (let i = 0; i < 100 && store.tasks.get(a.id)?.status !== 'completed'; i++) await setTimeout(10);
    assert.equal(store.tasks.get(a.id).status, 'completed');
    const restored = await new Store(dir).init();
    assert.equal(restored.tasks.size, 1);
    assert.equal(restored.tasks.get(a.id).status, 'completed');
    await assert.rejects(office.submit({ text: '' }));
    await assert.rejects(office.submit({ text: '你好', botId: 'missing' }));
    await assert.rejects(office.submit({ text: '/boss 测试', botId: 'boss' }), /开发中/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('recovery marks unfinished work interrupted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'office-test-'));
  try {
    const store = await new Store(dir).init();
    await store.put({ id: 'unfinished', status: 'running' });
    const office = new Office(store, bots, {});
    await office.recover();
    assert.equal(store.tasks.get('unfinished').status, 'interrupted');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
