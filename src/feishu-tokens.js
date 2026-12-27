// Per-application token cache for Feishu custom applications.
const cache = new Map();
const pending = new Map();

export async function resolveBotEnvironment(env, botId, fetcher=fetch) {
  const prefix='FEISHU_'+String(botId).toUpperCase()+'_';
  const existing=env[prefix+'TENANT_TOKEN'] || env.FEISHU_TENANT_TOKEN;
  const appId=env[prefix+'APP_ID'];
  const appSecret=env[prefix+'APP_SECRET'];
  if(!appId || !appSecret) return {...env,FEISHU_TENANT_TOKEN:existing};
  const key=appId+'\0'+appSecret;
  const token=cache.get(key);
  if(token && token.expiresAt>Date.now()+120000) return {...env,FEISHU_TENANT_TOKEN:token.value};
  if(!pending.has(key)) {
    const request=(async()=>{
      const response=await fetcher('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',{
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({app_id:appId,app_secret:appSecret}),signal:AbortSignal.timeout(30000)
      });
      if(!response.ok)throw new Error('飞书应用令牌请求失败');
      const data=await response.json();
      if(data.code!==0 || !data.tenant_access_token || !Number(data.expire))
        throw new Error('飞书应用令牌获取失败');
      cache.set(key,{value:data.tenant_access_token,expiresAt:Date.now()+Number(data.expire)*1000});
      return data.tenant_access_token;
    })();
    pending.set(key,request);
  }
  try {return {...env,FEISHU_TENANT_TOKEN:await pending.get(key)}}
  finally {pending.delete(key)}
}
