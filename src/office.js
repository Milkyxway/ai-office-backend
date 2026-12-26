import { randomUUID } from 'node:crypto';
import { createTools, sendFeishu } from './platforms.js';

export class Office {
  constructor(store, bots, env = process.env) {
    this.store = store;
    this.bots = bots;
    this.env = env;
    this.tools = createTools(env);
    this.inflightEvents = new Map();
  }
  route(text, selected) {
    if (selected) return this.bots.find(b => b.id === selected);
    const explicit = this.bots.find(b => text.trim().split(/\s+/)[0] === b.command);
    if (explicit) return explicit;
    const matches = this.bots.filter(b => b.keywords.some(k => text.toLowerCase().includes(k.toLowerCase())));
    return matches.length === 1 ? matches[0] : undefined;
  }
  async submit({ text, botId, eventId, chatId }) {
    if (typeof text !== 'string' || !text.trim() || text.length > 8000) throw new Error('请输入有效需求文本');
    const bot = this.route(text, botId);
    if (!bot) throw new Error('无法确定机器人，请使用 /data 或 /ops 指定');
    if (!this.tools[bot.tool]) throw new Error('机器人未绑定可用业务能力');
    const key = eventId ? bot.id + ':' + eventId : null;
    if (key && this.inflightEvents.has(key)) return this.inflightEvents.get(key);
    const create = async () => {
      if (key) {
        const existing = [...this.store.tasks.values()].find(t => t.eventKey === key);
        if (existing) return existing;
      }
      const task = {
        id: randomUUID(), botId: bot.id, tool: bot.tool, text: text.trim(),
        chatId: chatId || null, eventKey: key, status: 'queued',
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
      const result = await this.tools[bot.tool]({ text: task.text.replace(/^\/\w+\s*/, ''), taskId: task.id });
      current = { ...current, status: 'completed', result };
    } catch (e) {
      current = { ...current, status: 'failed', error: e.message };
    }
    current.updatedAt = new Date().toISOString();
    await this.store.put(current);
    if (task.chatId) {
      // Group webhook posts to the configured group, not an arbitrary chatId.
      let delivery;
      try { delivery = await sendFeishu(bot, `[${bot.name}] 任务 ${task.id}\n` + (current.result?.message || current.error), this.env); }
      catch { delivery = { delivered: false, reason: '群消息发送失败' }; }
      await this.store.put({ ...current, delivery, updatedAt: new Date().toISOString() });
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
