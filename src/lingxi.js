import { readFile } from 'node:fs/promises';
import { dateOnly, ranges } from './natural-time.js';
import { requestIntentJson, validateIntentShape } from './semantic-query.js';

export function localLingxiIntent(text, now=new Date()) {
  const range=ranges(text,now);
  if(range?.error)return {clarification:range.error};
  if(!/使用|访问|活跃|埋点|点击|登录|使用量|使用情况|使用率/.test(text))
    return {clarification:'请说明需要查看哪段时间的平台使用情况。'};
  if(!range)return {clarification:'请提供时间范围，例如昨天、上周或 2026-08-01 至 2026-08-31。'};
  const params={start_date:range.start,end_date:range.end};
  const event=text.match(/(?:事件|埋点)\s*(?:名称|名)?\s*[:：=]\s*([^\s，,。]+)/);
  if(event)params.event=event[1];
  return {operation:'usage',params,source:'local-rules'};
}

export class LingxiPlatform {
  constructor(env=process.env,fetcher=fetch) {this.env=env;this.fetch=fetcher}
  async config() {
    const path=this.env.LINGXI_CONFIG_PATH || new URL('../config/lingxi.json',import.meta.url);
    return JSON.parse(await readFile(path,'utf8'));
  }
  async run(text,supplied={}) {
    const config=await this.config();
    const schema=Object.fromEntries(Object.entries(config.operations).map(([k,v])=>[k,v.parameters]));
    let intent;
    if(supplied.operation)intent={...supplied,source:'structured'};
    else {
      const url=this.env.INSPECTION_NLU_URL || (this.env.DEEPSEEK_API_KEY?'https://api.deepseek.com/chat/completions':'');
      const model=this.env.INSPECTION_NLU_MODEL || (this.env.DEEPSEEK_API_KEY?'deepseek-flash':'');
      if(url&&model) {
        const prompt=`你是灵锡营销平台埋点查询意图解析器。仅输出 JSON。
当前服务器日期 ${dateOnly(new Date())}。上周按周一至周日，本周截至今天。
可用操作及参数 ${JSON.stringify(schema)}。
操作说明 ${JSON.stringify(Object.fromEntries(Object.entries(config.operations).map(([k,v])=>[k,v.description])))}。
输出 {"operation":"usage","params":{"start_date":"YYYY-MM-DD","end_date":"YYYY-MM-DD"}} 或 {"clarification":"需要补充的问题"}。
只使用用户给出的事件名称。缺少时间范围时追问。不要编造事件和指标。`;
        intent=await requestIntentJson({text,prompt,url,model,apiKey:this.env.INSPECTION_NLU_API_KEY||this.env.DEEPSEEK_API_KEY,fetcher:this.fetch});
      } else intent=localLingxiIntent(text);
    }
    intent=validateIntentShape(intent,schema);
    if(intent.clarification)return {message:intent.clarification,clarification:true};
    const {operation,params}=intent;
    if(params.start_date && params.end_date && params.start_date>params.end_date)
      throw new Error('开始日期不能晚于结束日期');
    for(const key of ['start_date','end_date'])
      if(params[key]&&!/^\d{4}-\d{2}-\d{2}$/.test(params[key]))throw new Error('日期格式应为 YYYY-MM-DD');
    if(params.event && !text.includes(String(params.event)) && !supplied.operation)
      return {message:'请确认埋点事件名称。',clarification:true};
    if((this.env.OFFICE_MODE||'demo')==='demo')
      return {operation,params,intentSource:intent.source,message:'演示模式：已解析灵锡查询，未访问真实平台。'};
    const def=config.operations[operation];
    const urlText=this.env.LINGXI_ANALYTICS_URL || def.url;
    if(!urlText)throw new Error('灵锡埋点接口尚未配置');
    const mapping=def.parameterMap||{};
    const missing=Object.keys(params).filter(k=>!mapping[k]);
    if(missing.length)throw new Error('灵锡接口参数映射尚未配置：'+missing.join(', '));
    const payload=Object.fromEntries(Object.entries(params).map(([k,v])=>[mapping[k],v]));
    const method=def.method||'POST';
    if(!['GET','POST'].includes(method))throw new Error('灵锡接口方法暂不支持');
    const url=new URL(urlText);
    if(method==='GET')for(const [k,v] of Object.entries(payload))url.searchParams.set(k,String(v));
    const r=await this.fetch(url,{method,headers:{'content-type':'application/json'},
      ...(method==='POST'?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw new Error('灵锡平台 HTTP '+r.status);
    const response=await r.json();
    return {operation,params,intentSource:intent.source,response,message:'灵锡埋点查询完成。'};
  }
}
