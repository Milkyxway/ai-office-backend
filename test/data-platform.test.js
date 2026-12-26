import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataPlatform } from '../src/data-platform.js';

test('platform workflow uses existing report APIs and saves Excel', async () => {
  const calls = [];
  const dir = await mkdtemp(join(tmpdir(), 'office-excel-'));
  const mock = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, body });
    const data = path.endsWith('generateSql') ? { sql: 'SELECT 1', taskName: '测试' }
      : path.endsWith('createtask') ? { reportId: 42 }
      : path.endsWith('detail') ? { reportState: 2, reportLink: 'result.xlsx' } : null;
    if (path.endsWith('result.xlsx')) return new Response(Buffer.from('PKtest'));
    return Response.json({ code: 200, data });
  };
  try {
    const platform = new DataPlatform({ OFFICE_MODE:'live', DATA_PLATFORM_URL:'http://example.test',
      DATA_CUST_ID:'1', DATA_ORG_ID:'2', DATA_REGION:'test' }, mock);
    const preview = await platform.generate('查询');
    const id = await platform.create(preview);
    await platform.attachAndSubmit(id, preview.sql);
    const detail = await platform.waitForResult(id);
    const excel = await platform.saveExcel(detail, 'task-1', dir);
    assert.deepEqual(calls.map(c=>c.path), ['/api/report/generateSql','/api/report/createtask',
      '/api/report/addsql','/api/report/update','/api/report/detail','/public/out/result.xlsx']);
    assert.equal(calls[3].body.reportState, 1);
    assert.equal((await readFile(join(dir, excel.name))).toString(), 'PKtest');
  } finally { await rm(dir, { recursive:true, force:true }); }
});
