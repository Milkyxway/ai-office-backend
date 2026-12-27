import test from 'node:test';
import assert from 'node:assert/strict';
import { LingxiPlatform, localLingxiIntent } from '../src/lingxi.js';

test('local usage intent resolves date range and query types',()=>{
 const intent=localLingxiIntent('查询上周平台使用情况',new Date(2026,7,12));
 assert.equal(intent.operation,'overview');
 assert.deepEqual(intent.params,{start_date:'2026-08-03',end_date:'2026-08-09'});
 assert.ok(localLingxiIntent('查询平台使用情况').clarification);
 assert.equal(localLingxiIntent('查询岗位人数').operation,'staffPositions');
 assert.equal(localLingxiIntent('上周按钮点击趋势').operation,'trend');
});

test('all Lingxi analytics routes use documented parameters',async()=>{
 const calls=[];
 const api=new LingxiPlatform({OFFICE_MODE:'live',LINGXI_BASE_URL:'http://example.test',LINGXI_ADMIN_TOKEN:'test-placeholder'},async(url,opts)=>{
  calls.push({url:new URL(url),opts});return Response.json({code:0,data:{count:12}});
 });
 const params={start_date:'2026-08-01',end_date:'2026-08-02'};
 for(const [operation,path,pc] of [
  ['overview','overview',true],['users','users',true],['clicks','clicks',true],
  ['trend','trend',true],['positions','positions',true],['staffPositions','staff-positions',false],
  ['annualReportView','annual-report-view',false]
 ]){
  const result=await api.run('',{operation,params:operation==='staffPositions'?{}:params});
  const call=calls.at(-1);
  assert.equal(result.response.data.count,12);
  assert.equal(call.url.pathname,'/api/tracking/'+path);
  assert.equal(call.url.searchParams.get('clientType'),pc?'pc':null);
  assert.equal(call.url.searchParams.get('startDate'),operation==='staffPositions'?null:params.start_date);
  assert.equal(call.opts.headers.Authorization,'Bearer test-placeholder');
 }
 await assert.rejects(api.run('',{operation:'overview',params:{start_date:'2026-02-31',end_date:'2026-03-01'}}));
});
