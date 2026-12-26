import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';

export class DataPlatform {
  constructor(env = process.env, fetcher = fetch) { this.env = env; this.fetch = fetcher; }
  async post(path, body) {
    const base = this.env.DATA_PLATFORM_URL?.replace(/\/$/, '');
    if (!base) throw new Error('缺少 DATA_PLATFORM_URL');
    const r = await this.fetch(base + path, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(30000)
    });
    if (!r.ok) throw new Error('取数平台 HTTP ' + r.status);
    const json = await r.json();
    if (json.code !== 200) throw new Error('取数平台返回失败');
    return json.data;
  }
  async generate(text) {
    if ((this.env.OFFICE_MODE || 'demo') === 'demo') {
      return { sql: '-- 演示 SQL，不会执行\nSELECT 1', taskName: '演示取数' };
    }
    const data = await this.post('/api/report/generateSql', { requirement: text });
    if (!data?.sql) throw new Error('取数平台未返回 SQL');
    return { sql: data.sql, taskName: data.taskName || '取数任务' };
  }
  async create(preview) {
    if ((this.env.OFFICE_MODE || 'demo') === 'demo') return 'demo-platform';
    const { DATA_CUST_ID, DATA_ORG_ID, DATA_REGION } = this.env;
    if (!DATA_CUST_ID || !DATA_ORG_ID || !DATA_REGION) throw new Error('请配置取数任务所属用户、组织和区域');
    const now = new Date();
    const data = await this.post('/api/report/createtask', {
      LargeCategory: '一次性', reportName: String(preview.taskName).slice(0, 80),
      reportPriority: '普通', OneTime: now.toISOString().slice(0, 10) + ' 12:00:00',
      taskAssignOrg: DATA_ORG_ID, custID: DATA_CUST_ID, region: DATA_REGION
    });
    if (!data?.reportId) throw new Error('创建任务未返回 reportId');
    return data.reportId;
  }
  async attachAndSubmit(reportId, sql) {
    if ((this.env.OFFICE_MODE || 'demo') === 'demo') return;
    await this.post('/api/report/addsql', { sqlType: 3, reportSqlData: sql, reportId });
    await this.post('/api/report/update', { reportId, reportState: 1 });
  }
  async waitForResult(reportId) {
    if ((this.env.OFFICE_MODE || 'demo') === 'demo') return { demo: true };
    const interval = Math.max(1000, Number(this.env.DATA_POLL_MS) || 5000);
    const timeout = Math.max(interval, Number(this.env.DATA_TIMEOUT_MS) || 600000);
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const detail = await this.post('/api/report/detail', { taskId: reportId });
      const state = Number(detail?.reportState);
      if (state === 2) return detail;
      if (state === 3 || state === 4) throw new Error('平台任务' + (state === 3 ? '已中止' : '执行错误'));
      await sleep(Math.min(interval, Math.max(0, deadline - Date.now())));
    }
    throw new Error('等待平台结果超时，请按平台任务 ID 查询');
  }
  async saveExcel(detail, taskId, dir) {
    if (detail.demo) return null;
    const file = detail.reportLink || (typeof detail.excelData === 'string' && /\.xlsx?$/i.test(detail.excelData) ? detail.excelData : null);
    if (!file || typeof file !== 'string' || !/\.xlsx?$/i.test(file)) throw new Error('平台已完结但未返回 Excel 文件名');
    const base = this.env.DATA_FILE_BASE_URL || (this.env.DATA_PLATFORM_URL?.replace(/\/$/, '') + '/public/out/');
    const url = base.replace(/\/$/, '') + '/' + encodeURIComponent(basename(file));
    const response = await this.fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('Excel 下载失败，HTTP ' + response.status);
    const limit = 20 * 1024 * 1024;
    if (Number(response.headers.get('content-length')) > limit) throw new Error('Excel 超过 20 MB');
    const chunks = []; let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > limit) throw new Error('Excel 超过 20 MB');
      chunks.push(chunk);
    }
    if (!length) throw new Error('Excel 文件为空');
    const content = Buffer.concat(chunks);
    if (!(content.subarray(0, 2).toString() === 'PK' || content.subarray(0, 4).toString('hex') === 'd0cf11e0')) {
      throw new Error('下载内容不是可识别的 Excel 文件');
    }
    await mkdir(dir, { recursive: true });
    const name = taskId + (/\.xlsx$/i.test(file) ? '.xlsx' : '.xls');
    await writeFile(join(dir, name), content);
    return { name, size: length, downloadPath: '/office/tasks/' + taskId + '/excel' };
  }
}
