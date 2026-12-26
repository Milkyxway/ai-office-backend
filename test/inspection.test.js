import test from 'node:test';
import assert from 'node:assert/strict';
import { InspectionPlatform } from '../src/inspection-platform.js';
import { interpretInspection, interpretWithModel } from '../src/inspection-intent.js';

test('all inspection endpoints use documented paths and encode station names', async()=>{
 const calls=[];
 const api=new InspectionPlatform({OFFICE_MODE:'live',INSPECTION_BASE_URL:'http://example.test',INSPECTION_API_KEY:'test'},async(url,opts)=>{
  calls.push({url:new URL(url),headers:opts.headers});
  return Response.json({success:true,data:[]});
 });
 const cases=[['health',{},'/health'],['sites',{station:'太湖滨湖',page_size:10},'/sites'],
  ['site',{site_code:'100'},'/sites/100'],['status',{start_date:'2026-08-01',end_date:'2026-08-31'},'/inspection-status'],
  ['statistics',{period:'quarter',date:'2026-Q3',station:'太湖滨湖'},'/statistics'],
  ['cqt',{site_code:'800'},'/cqt-records'],['cqtDetail',{id:1784},'/cqt-records/1784'],
  ['wireless',{grade:'poor'},'/wireless-quality']];
 for(const [op,params,path] of cases){
  await api.query(op,params);
  assert.equal(calls.at(-1).url.pathname,'/api/external'+path);
 }
 assert.equal(calls[1].url.searchParams.get('station'),'太湖滨湖');
 assert.deepEqual(calls[0].headers,{});
 await assert.rejects(api.query('statistics',{period:'quarter',date:'2026-08'}));
 await assert.rejects(api.query('sites',{page_size:501}));
});
test('Chinese intent resolves time and known station without inventing filters',()=>{
 const now=new Date(2026,7,12,10);
 const a=interpretInspection('查太湖滨湖上周巡检进度',{}, {INSPECTION_STATIONS:'["太湖滨湖"]'},now);
 assert.equal(a.operation,'status');
 assert.deepEqual(a.params,{station:'太湖滨湖',start_date:'2026-08-03',end_date:'2026-08-09'});
 const b=interpretInspection('查询太湖滨湖本季度完成率',{}, {INSPECTION_STATIONS:'["太湖滨湖"]'},now);
 assert.equal(b.params.date,'2026-Q3');
 assert.ok(interpretInspection('查巡检进度',{}, {},now).clarification);
 assert.ok(interpretInspection('上周完成率',{}, {},now).clarification);
 assert.ok(interpretInspection('巡检进度和无线质量',{}, {},now).clarification);
});
test('model output cannot invent a station',async()=>{
 const result=await interpretWithModel('查询本月完成率',{}, {INSPECTION_NLU_URL:'http://example.test',INSPECTION_NLU_MODEL:'test-model'},async()=>Response.json({
  choices:[{message:{content:JSON.stringify({operation:'statistics',params:{station:'虚构站'}})}}]
 }));
 assert.ok(result.clarification);
});

test('DeepSeek project key enables official chat endpoint',async()=>{
 const result=await interpretWithModel('查询本月完成率',{}, {DEEPSEEK_API_KEY:'test-placeholder'},async(url,opts)=>{
  assert.equal(url,'https://api.deepseek.com/chat/completions');
  assert.equal(JSON.parse(opts.body).model,'deepseek-flash');
  assert.equal(opts.headers.Authorization,'Bearer test-placeholder');
  return Response.json({choices:[{message:{content:JSON.stringify({operation:'statistics',params:{period:'month'}})}}]});
 });
 assert.equal(result.operation,'statistics');
});
