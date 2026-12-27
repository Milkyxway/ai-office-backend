import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBotEnvironment } from '../src/feishu-tokens.js';
test('app token is obtained once and reused for concurrent requests',async()=>{
 let calls=0;
 const env={FEISHU_DATA_APP_ID:'test-app',FEISHU_DATA_APP_SECRET:'test-secret'};
 const mock=async(url,opts)=>{
  calls++;
  assert.equal(JSON.parse(opts.body).app_id,'test-app');
  return Response.json({code:0,tenant_access_token:'test-token',expire:7200});
 };
 const [a,b]=await Promise.all([resolveBotEnvironment(env,'data',mock),resolveBotEnvironment(env,'data',mock)]);
 assert.equal(a.FEISHU_TENANT_TOKEN,'test-token');
 assert.equal(b.FEISHU_TENANT_TOKEN,'test-token');
 assert.equal(calls,1);
});
