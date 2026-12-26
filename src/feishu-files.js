import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The hosting Feishu integration supplies a current tenant token for this app.
export async function sendExcel(chatId, excel, dir, env = process.env, fetcher = fetch) {
  if (!chatId || !env.FEISHU_TENANT_TOKEN) return { delivered: false, reason: '缺少会话或飞书应用令牌' };
  const bytes = await readFile(join(dir, excel.name));
  const form = new FormData();
  form.append('file_type', 'stream');
  form.append('file_name', excel.name);
  form.append('file', new Blob([bytes]), excel.name);
  const upload = await fetcher('https://open.feishu.cn/open-apis/im/v1/files', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.FEISHU_TENANT_TOKEN },
    body: form, signal: AbortSignal.timeout(60000)
  });
  if (!upload.ok) throw new Error('飞书文件上传失败');
  const uploaded = await upload.json();
  if (uploaded.code !== 0 || !uploaded.data?.file_key) throw new Error('飞书未返回文件标识');
  const sent = await fetcher('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.FEISHU_TENANT_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ receive_id: chatId, msg_type: 'file', content: JSON.stringify({ file_key: uploaded.data.file_key }) }),
    signal: AbortSignal.timeout(30000)
  });
  if (!sent.ok || (await sent.json()).code !== 0) throw new Error('飞书文件消息发送失败');
  return { delivered: true };
}

export async function sendChatText(chatId, text, env = process.env, fetcher = fetch) {
  if (!chatId || !env.FEISHU_TENANT_TOKEN) return { delivered: false, reason: '缺少会话或飞书应用令牌' };
  const r = await fetcher('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.FEISHU_TENANT_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ receive_id: chatId, msg_type: 'text', content: JSON.stringify({ text }) }),
    signal: AbortSignal.timeout(30000)
  });
  if (!r.ok || (await r.json()).code !== 0) throw new Error('飞书文本消息发送失败');
  return { delivered: true };
}

export function botEnvironment(env, botId) {
  const scoped = env['FEISHU_' + String(botId).toUpperCase() + '_TENANT_TOKEN'];
  return scoped ? { ...env, FEISHU_TENANT_TOKEN: scoped } : env;
}
