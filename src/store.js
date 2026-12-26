import { mkdir, readFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';

// Single-process append-only task history. All writes are serialized.
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.tasks = new Map();
    this.events = new Set();
    this.queue = Promise.resolve();
  }
  async init() {
    await mkdir(this.dir, { recursive: true });
    let content = '';
    try { content = await readFile(join(this.dir, 'events.jsonl'), 'utf8'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const line of content.split('\n').filter(Boolean)) this.apply(JSON.parse(line));
    return this;
  }
  apply(event) {
    if (event.type === 'task') this.tasks.set(event.task.id, event.task);
    if (event.type === 'seen') this.events.add(event.id);
  }
  async write(event) {
    const operation = this.queue.then(async () => {
      await appendFile(join(this.dir, 'events.jsonl'), JSON.stringify(event) + '\n');
      this.apply(event);
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
  async put(task) { await this.write({ type: 'task', task }); return task; }
  async seen(id) { await this.write({ type: 'seen', id }); }
}
