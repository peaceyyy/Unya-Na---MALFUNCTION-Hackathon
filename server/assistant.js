import { SYSTEM_PROMPT } from './assistantPrompt.js';
import {
  guardReelComment,
  guardReply,
  mockReply,
  reelCommentHint,
  topicHint,
} from '../src/features/assistant/topicHint.js';

const MAX_BYTES = 16 * 1024;
const MAX_MESSAGES = 8;
const MAX_CHARS = 1000;
const MAX_IN_FLIGHT = 2;
const TIMEOUT_MS = 30_000;

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readRequest(req, res) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_BYTES) {
      res.setHeader('Connection', 'close');
      return json(res, 413, { error: 'too_large' });
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function parseInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { messages, reel, recentComments = [] } = body;
  if (Array.isArray(messages) && Object.keys(body).length === 1) {
    if (!messages.length || messages.length > MAX_MESSAGES || messages.at(-1)?.role !== 'user') return;
    const valid = messages.every((message) =>
      ['user', 'assistant'].includes(message?.role) &&
      typeof message.content === 'string' &&
      message.content.trim() &&
      message.content.length <= MAX_CHARS
    );
    if (valid) return { messages: messages.map(({ role, content }) => ({ role, content })) };
    return;
  }

  if (!reel || typeof reel !== 'object' || Array.isArray(reel)) return;
  if (!Object.keys(body).every((key) => ['reel', 'recentComments'].includes(key))) return;
  if (!Object.keys(reel).every((key) => ['user', 'caption', 'alt', 'sound'].includes(key))) return;
  if (!Object.values(reel).every((value) => typeof value === 'string' && value.length <= MAX_CHARS)) return;
  if (!Array.isArray(recentComments) || recentComments.length > 3) return;
  if (!recentComments.every((value) => typeof value === 'string' && value.length <= 100)) return;
  return { reel, recentComments };
}

function chatRequest({ messages, reel, recentComments }, model) {
  const hint = reel ? reelCommentHint(reel, recentComments) : topicHint(messages);
  const history = reel ? [{ role: 'user', content: 'what do you think of this reel?' }] : messages;
  return {
    model,
    stream: false,
    messages: [
      { role: 'system', content: [SYSTEM_PROMPT, hint].filter(Boolean).join(' ') },
      ...history,
    ],
    options: reel ? { temperature: 0.8, num_predict: 60 } : { temperature: 0.7, num_predict: 90 },
  };
}

export function createAssistant({
  ASSISTANT_MODE: mode = 'mock',
  OLLAMA_BASE_URL: base = 'http://127.0.0.1:11434',
  OLLAMA_MODEL: model = 'llama3.2:3b',
  PUBLIC_ORIGIN: origin,
}) {
  if (!['mock', 'ollama'].includes(mode)) throw new Error('ASSISTANT_MODE must be mock or ollama.');
  if (origin && new URL(origin).origin !== origin) throw new Error('PUBLIC_ORIGIN must be an origin without a path.');

  let endpoint;
  if (mode === 'ollama') {
    const url = new URL(base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) {
      throw new Error('OLLAMA_BASE_URL must be an HTTP(S) origin without credentials or a path.');
    }
    if (!model.trim()) throw new Error('OLLAMA_MODEL must name a model.');
    endpoint = new URL('/api/chat', url);
  }

  let inFlight = 0;

  return async function assistant(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return json(res, 405, { error: 'method_not_allowed' });
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        (origin && req.headers.origin && req.headers.origin !== origin)) {
      return json(res, 403, { error: 'origin_denied' });
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return json(res, 415, { error: 'json_required' });
    }

    let input;
    try {
      const body = await readRequest(req, res);
      if (res.writableEnded || res.destroyed) return;
      input = parseInput(body);
    } catch {
      if (res.destroyed) return;
    }
    if (!input) return json(res, 400, { error: 'invalid_request' });

    const { messages, reel } = input;
    if (mode === 'mock') {
      return json(res, 200, { reply: reel ? guardReelComment('', reel) : mockReply(messages) });
    }
    if (inFlight >= MAX_IN_FLIGHT) return json(res, 429, { error: 'busy' });

    const controller = new AbortController();
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    res.once('close', () => controller.abort());
    inFlight += 1;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chatRequest(input, model)),
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, timeout]),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return json(res, 502, { error: 'model_unavailable' });
      }
      const data = await response.json();
      const text = data?.message?.content;
      if (typeof text !== 'string' || !text.trim()) return json(res, 502, { error: 'invalid_reply' });
      const reply = reel ? guardReelComment(text, reel) : guardReply(text, messages);
      return json(res, 200, { reply });
    } catch {
      if (res.destroyed) return;
      if (timeout.aborted) return json(res, 504, { error: 'model_timeout' });
      return json(res, 502, { error: 'model_unavailable' });
    } finally {
      inFlight -= 1;
    }
  };
}
