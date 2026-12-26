import { interpretWithModel } from './inspection-intent.js';
const definitions = {
  health: { path: '/health', keys: [] },
  sites: { path: '/sites', keys: ['page','page_size','station','site_type'] },
  site: { path: '/sites/{site_code}', keys: [], id: 'site_code' },
  status: { path: '/inspection-status', keys: ['page','page_size','start_date','end_date','station','status'] },
  statistics: { path: '/statistics', keys: ['period','date','station'] },
  cqt: { path: '/cqt-records', keys: ['page','page_size','start_date','end_date','site_code','station'] },
  cqtDetail: { path: '/cqt-records/{id}', keys: [], id: 'id' },
  wireless: { path: '/wireless-quality', keys: ['page','page_size','start_date','end_date','station','grade'] }
};
export const inspectionOperations = Object.keys(definitions);

export function parseInspection(text, supplied = {}) {
  const cleaned = String(text || '').trim().replace(/^\/inspect\s*/i, '');
  const first = cleaned.split(/\s+/)[0];
  let operation = supplied.operation || (definitions[first] ? first : null);
  if (!operation) {
    if (/健康|服务状态/.test(cleaned)) operation = 'health';
    else if (/CQT.*(详情|单条)/i.test(cleaned)) operation = 'cqtDetail';
    else if (/CQT/i.test(cleaned)) operation = 'cqt';
    else if (/信号|无线质量/.test(cleaned)) operation = 'wireless';
    else if (/统计|完成率/.test(cleaned)) operation = 'statistics';
    else if (/场所.*详情/.test(cleaned)) operation = 'site';
    else if (/场所/.test(cleaned)) operation = 'sites';
    else if (/巡检进度|完成情况|未巡检|已巡检/.test(cleaned)) operation = 'status';
  }
  if (!operation || !definitions[operation]) throw new Error('请选择巡检查询类型，如 /inspect statistics');
  const params = { ...(supplied.params || {}) };
  for (const match of cleaned.matchAll(/([a-z_]+)=([^\s，,]+)/gi)) {
    if (!(match[1] in params)) params[match[1]] = match[2];
  }
  if (operation === 'status' && !params.status) {
    if (cleaned.includes('未巡检')) params.status = 'pending';
    else if (cleaned.includes('已巡检')) params.status = 'completed';
  }
  return { operation, params };
}

export class InspectionPlatform {
  constructor(env = process.env, fetcher = fetch) { this.env = env; this.fetch = fetcher; }
  async query(operation, input = {}) {
    const def = definitions[operation];
    if (!def) throw new Error('未知巡检查询类型');
    const params = { ...input };
    const allowed = new Set([...def.keys, ...(def.id ? [def.id] : [])]);
    for (const key of Object.keys(params)) if (!allowed.has(key)) throw new Error('不支持的查询参数：' + key);
    for (const key of ['page','page_size']) {
      if (params[key] !== undefined && (!/^\d+$/.test(String(params[key])) || Number(params[key]) < 1 || (key === 'page_size' && Number(params[key]) > 500))) {
        throw new Error(key + ' 参数范围无效');
      }
    }
    for (const key of ['start_date','end_date']) {
      if (params[key] !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(params[key]))) throw new Error(key + ' 格式应为 YYYY-MM-DD');
    }
    if (params.start_date && params.end_date && params.start_date > params.end_date) throw new Error('开始日期不能晚于结束日期');
    if (params.status && !['completed','pending'].includes(params.status)) throw new Error('status 应为 completed 或 pending');
    if (operation === 'statistics') {
      const period = params.period || 'month';
      const formats = { month:/^\d{4}-(0[1-9]|1[0-2])$/, quarter:/^\d{4}-Q[1-4]$/, year:/^\d{4}$/ };
      if (!formats[period] || (params.date && !formats[period].test(String(params.date)))) throw new Error('统计周期或日期格式无效');
    }
    let path = def.path;
    if (def.id) {
      const id = String(params[def.id] || '');
      if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('缺少或无效的 ' + def.id);
      path = path.replace('{' + def.id + '}', encodeURIComponent(id));
      delete params[def.id];
    }
    if ((this.env.OFFICE_MODE || 'demo') === 'demo') {
      return { success:true, data: operation === 'health' ? { status:'demo' } : [], demo:true };
    }
    const base = this.env.INSPECTION_BASE_URL?.replace(/\/$/, '');
    if (!base) throw new Error('缺少 INSPECTION_BASE_URL');
    if (operation !== 'health' && !this.env.INSPECTION_API_KEY) throw new Error('缺少 INSPECTION_API_KEY');
    const url = new URL(base + '/api/external' + path);
    for (const [key,value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    const headers = operation === 'health' ? {} : { 'X-API-Key': this.env.INSPECTION_API_KEY };
    const r = await this.fetch(url, { headers, signal:AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('巡检平台 HTTP ' + r.status);
    const result = await r.json();
    if (!result.success) throw new Error('巡检平台返回失败：' + (result.code || 'UNKNOWN'));
    return result;
  }
  async run(text, supplied) {
    const intent = await interpretWithModel(text, supplied, this.env);
    if (intent.clarification) return { message:intent.clarification, clarification:true };
    const { operation, params } = intent;
    const response = await this.query(operation, params);
    const data = response.data;
    let message;
    if (response.demo) message = '演示模式：已识别 ' + operation + ' 查询，未访问真实平台。';
    else if (operation === 'health') message = '巡检平台状态：' + (response.status || data?.status || '已响应');
    else if (operation === 'statistics') {
      const rows = Array.isArray(data) ? data : [data];
      message = rows.filter(Boolean).slice(0, 20).map(x =>
        (x.branch || params.station || '统计') + ' · ' + (x.period_label || response.period || '') +
        ' · 完成率 ' + (x.completion_rate ?? '未知') + '%，成功 ' + (x.inspected ?? '未知') +
        ' / ' + (x.total_sites ?? '未知') + '，失败 ' + (x.fail ?? '未知') + '，无数据 ' + (x.no_data ?? '未知') +
        '；无线优/良/中/差/无 ' + [x.wireless_excellent,x.wireless_good,x.wireless_medium,x.wireless_poor,x.wireless_none].map(v=>v??'未知').join('/') + '%'
      ).join('\n') || '暂无统计数据';
    } else if (Array.isArray(data)) {
      message = '查询 ' + operation + '，本页 ' + data.length + ' 条' +
        (response.pagination ? '，共 ' + response.pagination.total + ' 条' : '') +
        '\n' + data.slice(0, 10).map(x => [x.site_name || x.name || x.site_code, x.station,
          x.status, x.inspection_date || x.fill_date,
          x.gd5g?.rsrp != null ? '广电5G RSRP '+x.gd5g.rsrp+' dBm，SINR '+(x.gd5g.sinr??'未知')+' dB' : null].filter(Boolean).join(' · ')).join('\n');
    } else {
      message = '查询完成：' + [data?.name || data?.site_name || operation, data?.station,
        data?.address, data?.fill_date, data?.gd5g?.rsrp != null ? '广电5G RSRP '+data.gd5g.rsrp+' dBm' : null]
        .filter(Boolean).join(' · ');
    }
    return { message, operation, params, intentSource:intent.source, response };
  }
}
