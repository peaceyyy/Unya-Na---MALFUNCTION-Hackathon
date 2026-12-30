async function requestReply(body, signal) {
  try {
    const response = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) return { status: response.status };
    const { reply } = await response.json();
    if (typeof reply === 'string' && reply.trim()) return { reply };
  } catch (error) {
    if (signal.aborted) throw error;
  }
  return { status: 503 };
}

export async function askAssistant(history, signal) {
  const messages = history.slice(-8).map(({ role, content }) => ({ role, content }));
  const { reply, status } = await requestReply({ messages }, signal);
  if (reply) return reply;
  if (status === 400 || status === 413) throw new Error('Try a shorter question.');
  if (status === 429) throw new Error('The assistant is busy. Try again in a moment.');
  throw new Error('The assistant is unavailable. Try again later.');
}

export async function askForComment(reel, recent, signal) {
  const { user, caption, alt, sound } = reel;
  const recentComments = recent.slice(-3).map((comment) => comment.slice(0, 100));
  const { reply } = await requestReply({
    reel: {
      user: String(user || '').slice(0, 30),
      caption: String(caption || '').slice(0, 140),
      alt: String(alt || '').slice(0, 140),
      sound: String(sound || '').slice(0, 80),
    },
    recentComments,
  }, signal);
  if (!reply) throw new Error('Reel comment unavailable.');
  return reply;
}
