import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LingxiPlatform, localLingxiIntent } from '../src/lingxi.js';

test('local usage intent resolves date range',()=>{
 const intent=localLingxiIntent('查询上周平台使用情况',new Date(2026,7,12));
 assert.equal(intent.operation,'usage');
 assert.deepEqual(intent.params,{start_date:'2026-08-03',end_date:'2026-08-09'});
 assert.ok(localLingxiIntent('查询平台使用情况').clarification);
});

test('configured mapping is applied before calling the platform',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lingxi-test-'));
 try{
  const path=join(dir,'config.json');
  await writeFile(path,JSON.stringify({operations:{usage:{parameters:['start_date','end_date'],
   method:'POST',url:'http://example.test/usage',parameterMap:{start_date:'start',end_date:'end'}}}}));
  const api=new LingxiPlatform({OFFICE_MODE:'live',LINGXI_CONFIG_PATH:path},async(url,opts)=>{
   assert.equal(String(url),'http://example.test/usage');
   assert.deepEqual(JSON.parse(opts.body),{start:'2026-08-01',end:'2026-08-02'});
   return Response.json({count:12});
  });
  const result=await api.run('',{operation:'usage',params:{start_date:'2026-08-01',end_date:'2026-08-02'}});
  assert.equal(result.response.count,12);
 }finally{await rm(dir,{recursive:true,force:true})}
});
