import { randomUUID } from 'node:crypto';
import { createTools } from './platforms.js';
import { DataPlatform } from './data-platform.js';
import { sendExcel, sendChatText } from './feishu-files.js';
import { resolveBotEnvironment } from './feishu-tokens.js';
import { join } from 'node:path';

export class Office {
  constructor(store, bots, env = process.env) {
    this.store = store;
    this.bots = bots;
    this.env = env;
    this.tools = createTools(env);
    this.inflightEvents = new Map();
    this.confirming = new Set();
    this.data = new DataPlatform(env);
    this.resultDir = join(store.dir, 'results');
  }
  route(text, selected) {
    if (selected) return this.bots.find(b => b.id === selected);
    const explicit = this.bots.find(b => text.trim().split(/\s+/)[0] === b.command);
    if (explicit) return explicit;
    const matches = this.bots.filter(b => b.keywords.some(k => text.toLowerCase().includes(k.toLowerCase())));
    return matches.length === 1 ? matches[0] : undefined;
  }
  async submit({ text, botId, eventId, chatId, params }) {
    if (typeof text !== 'string' || !text.trim() || text.length > 8000) throw new Error('请输入有效需求文本');
    const bot = this.route(text, botId);
    if (!bot) throw new Error('无法确定机器人，请使用 /data、/inspect 或 /boss 指定');
    if (bot.availability === 'developing') throw new Error(bot.name + '服务开发中，暂不可创建任务');
    if (!this.tools[bot.tool]) throw new Error('机器人未绑定可用业务能力');
    const key = eventId ? bot.id + ':' + eventId : null;
    if (key && this.inflightEvents.has(key)) return this.inflightEvents.get(key);
    const create = async () => {
      if (key) {
        const existing = [...this.store.tasks.values()].find(t => t.eventKey === key);
        if (existing) return existing;
      }
      let contextText = null;
      if (['inspection','lingxi'].includes(bot.id) && chatId && !params) {
        const previous = [...this.store.tasks.values()].reverse().find(t => t.botId === bot.id && t.chatId === chatId && t.status === 'awaiting_clarification');
        const supplement = /^(?:\/inspect\s*)?(?:station=|site_code=|id=|上周|本周|上月|本月|最近|\d{4}[-年])/.test(text.trim());
        if (previous && supplement) contextText = previous.text + '；补充：' + text.replace(/^\/inspect\s*/, '');
      }
      const task = {
        id: randomUUID(), botId: bot.id, tool: bot.tool, text: text.trim(),
        chatId: chatId || null, contextText, params: params || null, eventKey: key, status: 'queued',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      await this.store.put(task);
      setImmediate(() => this.run(task, bot).catch(() => {}));
      return task;
    };
    const pending = create();
    if (key) this.inflightEvents.set(key, pending);
    try { return await pending; }
    finally { if (key) this.inflightEvents.delete(key); }
  }
  async run(task, bot) {
    let current = { ...task, status: 'running', updatedAt: new Date().toISOString() };
    await this.store.put(current);
    try {
      const text = (task.contextText || task.text).replace(/^\/\w+\s*/, '');
      if (bot.tool === 'data.generate') {
        const preview = await this.data.generate(text);
        current = { ...current, status: 'awaiting_confirmation', preview };
      } else {
        const result = await this.tools[bot.tool]({ text, taskId: task.id, params: task.params || {} });
        current = { ...current, status: result.clarification ? 'awaiting_clarification' : 'completed', result };
      }
    } catch (e) {
      current = { ...current, status: 'failed', error: e.message };
    }
    current.updatedAt = new Date().toISOString();
    await this.store.put(current);
    if (task.chatId) {
      let message = current.result?.message || current.error;
      if (current.status === 'awaiting_confirmation') {
        message = 'SQL 草稿：\n' + current.preview.sql.slice(0, 2500) +
          '\n确认执行请输入 /confirm ' + task.id;
      }
      let delivery;
      try { delivery = await sendChatText(task.chatId, `[${bot.name}] 任务 ${task.id}\n` + message, await resolveBotEnvironment(this.env, bot.id)); }
      catch { delivery = { delivered: false, reason: '群消息发送失败' }; }
      const latest = this.store.tasks.get(task.id);
      if (latest?.status === current.status) await this.store.put({ ...latest, delivery, updatedAt: new Date().toISOString() });
    }
  }
  async confirm(id, context = {}) {
    const task = this.store.tasks.get(id);
    if (!task || task.tool !== 'data.generate') throw new Error('取数任务不存在');
    if (context.chatId && task.chatId !== context.chatId) throw new Error('会话不匹配');
    if (context.botId && task.botId !== context.botId) throw new Error('机器人不匹配');
    if (task.status !== 'awaiting_confirmation' || this.confirming.has(id)) throw new Error('任务不处于待确认状态');
    this.confirming.add(id);
    try {
      const accepted = { ...task, status: 'running', updatedAt: new Date().toISOString() };
      await this.store.put(accepted);
      setImmediate(() => this.executeData(accepted).catch(() => {}));
      return accepted;
    } finally { this.confirming.delete(id); }
  }
  async executeData(task) {
    let current = task;
    const save = async patch => {
      current = { ...current, ...patch, updatedAt: new Date().toISOString() };
      await this.store.put(current);
    };
    try {
      const reportId = await this.data.create(task.preview);
      await save({ platformReportId: reportId, stage: 'created' });
      await this.data.attachAndSubmit(reportId, task.preview.sql);
      await save({ stage: 'submitted' });
      const detail = await this.data.waitForResult(reportId);
      const excel = await this.data.saveExcel(detail, task.id, this.resultDir);
      await save({ status: 'completed', stage: 'finished', result: {
        message: excel ? '取数完成，Excel 已保存。' : '演示流程完成，未生成真实 Excel。', excel
      } });
      if (excel && task.chatId) {
        let delivery;
        try { delivery = await sendExcel(task.chatId, excel, this.resultDir, await resolveBotEnvironment(this.env, task.botId)); }
        catch { delivery = { delivered: false, reason: '飞书文件发送失败' }; }
        await save({ fileDelivery: delivery });
      }
    } catch (e) {
      await save({ status: 'failed', error: e.message });
    }
  }
  async recover() {
    for (const task of this.store.tasks.values()) {
      if (['queued', 'running'].includes(task.status)) {
        await this.store.put({ ...task, status: 'interrupted', updatedAt: new Date().toISOString() });
      }
    }
  }
}
