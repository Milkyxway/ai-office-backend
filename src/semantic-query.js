// Shared model transport for business intent extraction.
export async function requestIntentJson({ text, prompt, url, model, apiKey, fetcher=fetch }) {
  if(!url || !model) throw new Error('缺少语义模型地址或名称');
  const headers={'content-type':'application/json'};
  if(apiKey) headers.Authorization='Bearer '+apiKey;
  const r=await fetcher(url,{
    method:'POST',headers,body:JSON.stringify({
      model,temperature:0,
      messages:[{role:'system',content:prompt},{role:'user',content:text}],
      response_format:{type:'json_object'}
    }),signal:AbortSignal.timeout(30000)
  });
  if(!r.ok)throw new Error('语义模型调用失败，HTTP '+r.status);
  const raw=(await r.json()).choices?.[0]?.message?.content;
  try {
    const value=JSON.parse(raw);
    if(!value || typeof value!=='object' || Array.isArray(value))throw Error();
    return value;
  } catch { throw new Error('语义模型未返回有效 JSON'); }
}

export function validateIntentShape(parsed, operations) {
  if(typeof parsed.clarification==='string')return {clarification:parsed.clarification};
  const definition=operations[parsed.operation];
  if(!definition || !parsed.params || typeof parsed.params!=='object' || Array.isArray(parsed.params))
    throw new Error('语义模型返回的意图无效');
  for(const key of Object.keys(parsed.params)) {
    if(!definition.includes(key))throw new Error('意图包含不支持的参数 '+key);
  }
  return {operation:parsed.operation,params:parsed.params,source:parsed.source||'model'};
}
