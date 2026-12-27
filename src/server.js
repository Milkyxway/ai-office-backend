import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
import { Store } from './store.js';
import { Office } from './office.js';

const bots = JSON.parse(await readFile(new URL('../config/bots.json', import.meta.url), 'utf8'));
const store = await new Store(process.env.OFFICE_DATA_DIR || './data').init();
const office = new Office(store, bots);
await office.recover();

function reply(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  try {
    if (req.method === 'GET' && path === '/health') return reply(res, 200, { ok: true });
    if (req.method === 'GET' && path === '/office/bots') {
      return reply(res, 200, bots.map(({ id, name, project, description, command, tool, availability, gender }) => ({ id, name, project, description, command, tool, availability, gender })));
    }
    if (req.method === 'GET' && path === '/office/tasks') {
      return reply(res, 200, [...store.tasks.values()].reverse());
    }
    const confirmMatch = path.match(/^\/office\/tasks\/([^/]+)\/confirm$/);
    if (req.method === 'POST' && confirmMatch) return reply(res, 202, await office.confirm(confirmMatch[1]));
    const excelMatch = path.match(/^\/office\/tasks\/([^/]+)\/excel$/);
    if (req.method === 'GET' && excelMatch) {
      const excel = store.tasks.get(excelMatch[1])?.result?.excel;
      if (!excel || basename(excel.name) !== excel.name) return reply(res, 404, { error: 'Excel 不存在' });
      const bytes = await readFile(join(office.resultDir, excel.name));
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="' + excel.name + '"' });
      res.end(bytes); return;
    }
    if (req.method === 'GET' && path.startsWith('/office/tasks/')) {
      const task = store.tasks.get(path.slice('/office/tasks/'.length));
      return reply(res, task ? 200 : 404, task || { error: '任务不存在' });
    }
    if (req.method === 'POST' && path === '/office/lingxi/query') {
      const input = await body(req);
      const task = await office.submit({ botId:'lingxi', text:'/lingxi ' + (input.operation || ''), params:{ operation:input.operation, params:input.params || {} } });
      return reply(res, 202, task);
    }
    if (req.method === 'POST' && path === '/office/inspection/query') {
      const input = await body(req);
      const task = await office.submit({ botId:'inspection', text:'/inspect ' + (input.operation || ''), params:{ operation:input.operation, params:input.params || {} } });
      return reply(res, 202, task);
    }
    if (req.method === 'POST' && path === '/office/tasks') {
      return reply(res, 202, await office.submit(await body(req)));
    }
    if (req.method === 'POST' && path.startsWith('/feishu/events/')) {
      const botId = path.slice('/feishu/events/'.length);
      if (!bots.some(b => b.id === botId)) return reply(res, 404, { error: '机器人不存在' });
      const event = await body(req);
      if (event.type === 'url_verification') return reply(res, 200, { challenge: event.challenge });
      if (event.header?.event_type !== 'im.message.receive_v1') return reply(res, 200, { ok: true });
      const message = event.event?.message;
      if (message?.message_type !== 'text') return reply(res, 200, { ok: true });
      const content = JSON.parse(message.content || '{}');
      const eventId = event.header?.event_id || message.message_id;
      if (!eventId) return reply(res, 400, { error: '缺少事件标识' });
      const confirm = typeof content.text === 'string' && content.text.trim().match(/^\/confirm\s+([a-f0-9-]+)$/i);
      if (confirm) {
        const task = await office.confirm(confirm[1], { botId, chatId: message.chat_id });
        return reply(res, 200, { ok: true, taskId: task.id });
      }
      const task = await office.submit({ botId, text: content.text, eventId, chatId: message.chat_id });
      return reply(res, 200, { ok: true, taskId: task.id });
    }
    return reply(res, 404, { error: '接口不存在' });
  } catch (e) {
    return reply(res, 400, { error: e.message });
  }
});
const host = process.env.HOST || '127.0.0.1';
server.listen(Number(process.env.PORT || 3100), host, () => {
  console.log('AI Office 后端已启动 http://' + host + ':' + server.address().port);
});
