import assert from 'node:assert/strict';
import 'dotenv/config';
import {
  getErrorStatus,
  isTransientOrUnavailableError,
  toFriendlyGeminiError,
  withExponentialBackoff,
} from '../server/gemini.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

interface StreamResult {
  text: string;
  model: string;
  done: boolean;
  finishReason: string;
  truncated: boolean;
  chunks: number;
}

async function streamChat(
  body: Record<string, unknown>,
  opts?: { token?: string; abortAfterChars?: number }
): Promise<StreamResult & { aborted: boolean }> {
  const controller = new AbortController();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;

  const res = await fetch(`${BASE_URL}/api/chat/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: controller.signal,
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    const err = new Error(errJson.error || `HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const reader = res.body?.getReader();
  assert.ok(reader, 'Expected readable SSE stream');

  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let model = '';
  let done = false;
  let finishReason = '';
  let truncated = false;
  let chunks = 0;
  let aborted = false;

  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        const payload = JSON.parse(line.slice(6).trim()) as {
          text?: string;
          model?: string;
          done?: boolean;
          finishReason?: string;
          truncated?: boolean;
          error?: string;
        };
        if (payload.error) throw new Error(payload.error);
        if (payload.model) model = payload.model;
        if (payload.text) {
          text += payload.text;
          chunks += 1;
        }
        if (payload.done) {
          done = true;
          finishReason = payload.finishReason || 'STOP';
          truncated = Boolean(payload.truncated);
        }
        if (opts?.abortAfterChars && text.length >= opts.abortAfterChars) {
          aborted = true;
          controller.abort();
          break;
        }
      }
      if (aborted) break;
    }
  } catch (err) {
    if ((err as Error).name !== 'AbortError') throw err;
    aborted = true;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore release error
    }
  }

  return { text: text.trim(), model, done, finishReason, truncated, chunks, aborted };
}

async function jsonReq(path: string, opts: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { ...opts, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, ok: res.ok, data };
}

async function runSuite() {
  let passed = 0;
  const runCase = async (name: string, fn: () => Promise<void>) => {
    const started = Date.now();
    await fn();
    passed += 1;
    console.log(`PASS [${name}] (${Date.now() - started} ms)`);
  };

  // A. Greetings
  await runCase('A. Greetings — Hello, How are you, What can you offer today', async () => {
    for (const greeting of ['Hello.', 'How are you?', 'What can you offer today?']) {
      const res = await streamChat({ prompt: greeting, mode: 'general' });
      assert.equal(res.done, true, `Greeting "${greeting}" did not signal stream completion`);
      assert.ok(res.text.length >= 25, `Greeting "${greeting}" response too short`);
      assert.equal(
        /today,\s*i['’]m here to help you/i.test(res.text),
        false,
        `Avoid robotic opener in: ${res.text}`
      );
    }
  });

  // B. General knowledge
  await runCase('B. General knowledge — What is artificial intelligence?', async () => {
    const res = await streamChat({
      prompt: 'What is artificial intelligence?',
      mode: 'general',
    });
    assert.equal(res.done, true);
    assert.ok(res.text.length >= 120);
    assert.match(res.text, /machine|data|learn|system|intelligence/i);
  });

  // C. Follow-up context
  await runCase('C. Follow-up context — Remembers name Alex across turns', async () => {
    const turn1 = await streamChat({ prompt: 'My name is Alex.', mode: 'general' });
    assert.equal(turn1.done, true);

    const turn2 = await streamChat({
      prompt: 'What name did I just give you?',
      mode: 'general',
      history: [
        { role: 'user', content: 'My name is Alex.' },
        { role: 'assistant', content: turn1.text },
      ],
    });
    assert.equal(turn2.done, true);
    assert.match(turn2.text, /\bAlex\b/i, `Expected assistant to remember "Alex", got: ${turn2.text}`);
  });

  // D. Complex explanation
  await runCase('D. Complex explanation — How a computer processor works', async () => {
    const res = await streamChat({
      prompt: 'Explain how a computer processor works.',
      mode: 'education',
    });
    assert.equal(res.done, true);
    assert.ok(res.text.length >= 250);
    assert.match(res.text, /instruction|fetch|decode|execute|clock|register|alu|core/i);
  });

  // E. Writing
  await runCase('E. Writing — Professional business proposal', async () => {
    const res = await streamChat({
      prompt: 'Help me write a professional business proposal for a solar cold-storage service.',
      mode: 'writing',
    });
    assert.equal(res.done, true);
    assert.ok(res.text.length >= 250);
    assert.match(res.text, /proposal|executive|objective|scope|pricing|summary|timeline/i);
  });

  // F. Technical help
  await runCase('F. Technical help — How to create a website', async () => {
    const res = await streamChat({
      prompt: 'Explain how to create a website.',
      mode: 'coding',
    });
    assert.equal(res.done, true);
    assert.ok(res.text.length >= 200);
    assert.match(res.text, /html|css|domain|host|deploy|code/i);
  });

  // G. Long responses
  await runCase('G. Long responses — Detailed multi-section guide completes cleanly', async () => {
    const prompt =
      'Write a detailed 5-section guide to planning, building, securing, pricing, and launching a modern web software product.';
    let res = await streamChat({
      prompt,
      mode: 'business',
      personalization: { responseStyle: 'detailed' },
    });
    assert.equal(res.done, true);
    if (res.truncated) {
      const cont = await streamChat({
        prompt,
        mode: 'business',
        continueFrom: res.text,
        personalization: { responseStyle: 'detailed' },
      });
      assert.equal(cont.done, true);
      res = { ...cont, text: `${res.text}\n${cont.text}` };
    }
    assert.ok(res.text.length >= 800, `Expected thorough long response, got ${res.text.length} chars`);
  });

  // H. Interrupted responses + Safe continuation
  await runCase('H. Interrupted responses — Mid-stream abort and seamless continuation', async () => {
    const prompt =
      'Write a 4-paragraph overview of how mobile money transformed retail and small businesses in East Africa.';
    const partial = await streamChat(
      { prompt, mode: 'general' },
      { abortAfterChars: 140 }
    );
    assert.equal(partial.aborted, true, 'Expected live stream to abort mid-flight');
    assert.ok(partial.text.length >= 100, 'Expected partial text captured before abort');

    const continued = await streamChat({
      prompt,
      mode: 'general',
      continueFrom: partial.text,
    });
    assert.equal(continued.done, true, 'Continuation should complete cleanly');
    assert.ok(continued.text.length >= 40, 'Continuation should return remaining content');
    const openingSlice = partial.text.slice(0, 60);
    assert.equal(
      continued.text.startsWith(openingSlice),
      false,
      'Continuation must not restart the answer from the beginning'
    );
  });

  // I. Network & HTTP error handling + retry bounds
  await runCase('I. Network & HTTP errors (400/401/403/404/429/500/502/503) + bounded retries', async () => {
    // 1. Live empty prompt returns 400
    let emptyStatus = 0;
    try {
      await streamChat({ prompt: '   ' });
    } catch (err) {
      emptyStatus = (err as { status?: number }).status || 0;
    }
    assert.equal(emptyStatus, 400, 'Empty prompt must return 400');

    // 2. Simulated 503 retries up to 2 times (3 attempts total) and succeeds on 3rd attempt
    let transientAttempts = 0;
    const recovered = await withExponentialBackoff(
      async () => {
        transientAttempts += 1;
        if (transientAttempts < 3) {
          const e = new Error('503 UNAVAILABLE: model overloaded') as Error & { status?: number };
          e.status = 503;
          throw e;
        }
        return 'ok';
      },
      2,
      20
    );
    assert.equal(recovered, 'ok');
    assert.equal(transientAttempts, 3, 'Expected exactly 2 retries (3 attempts)');

    // 3. Simulated persistent 503 stops after 3 attempts and maps cleanly without secrets
    let failAttempts = 0;
    await assert.rejects(
      () =>
        withExponentialBackoff(
          async () => {
            failAttempts += 1;
            const e = new Error('503 UNAVAILABLE key=AIzaFakeSecretShouldNeverLeak') as Error & {
              status?: number;
            };
            e.status = 503;
            throw e;
          },
          2,
          20
        ),
      /503/
    );
    assert.equal(failAttempts, 3);

    // 4. Permanent 400, 401, 403, 404 errors must NOT retry
    for (const code of [400, 401, 403, 404]) {
      let attempts = 0;
      const errObj = Object.assign(new Error(`HTTP ${code}`), { status: code });
      assert.equal(getErrorStatus(errObj), code);
      assert.equal(isTransientOrUnavailableError(errObj), false);
      await assert.rejects(() =>
        withExponentialBackoff(
          async () => {
            attempts += 1;
            throw errObj;
          },
          2,
          20
        )
      );
      assert.equal(attempts, 1, `HTTP ${code} must not retry`);
      const friendly = toFriendlyGeminiError(errObj);
      assert.equal(friendly.statusCode, code);
      assert.equal(/AIza|sk_genius/i.test(friendly.message), false);
    }

    // 5. Network reset / 429 / 500 / 502 classification
    for (const sample of [
      Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }),
      Object.assign(new Error('500 INTERNAL'), { status: 500 }),
      Object.assign(new Error('502 BAD_GATEWAY'), { status: 502 }),
      new Error('fetch failed ECONNRESET'),
    ]) {
      assert.equal(isTransientOrUnavailableError(sample), true);
      const friendly = toFriendlyGeminiError(sample);
      assert.ok(friendly.message.length > 20);
    }
  });

  // J. Formatting (tables, numbered lists, fenced code, paragraphs)
  await runCase('J. Formatting — Markdown table, numbered list, fenced code block, paragraphs', async () => {
    const res = await streamChat({
      prompt:
        'Give a short 2-sentence paragraph comparing REST and GraphQL, followed by a 2-row Markdown comparison table, a 3-step numbered list, and a short TypeScript fetch code block.',
      mode: 'coding',
    });
    assert.equal(res.done, true);
    assert.ok(res.text.includes('|'), 'Expected Markdown table pipe characters');
    assert.match(res.text, /\b1\.\s+/, 'Expected numbered list item');
    const fences = res.text.match(/```/g) || [];
    assert.ok(fences.length >= 2 && fences.length % 2 === 0, 'Expected balanced fenced code blocks');
  });

  // K. User isolation across accounts
  await runCase('K. User isolation — Cross-user conversation access blocked with 403', async () => {
    const stamp = Date.now();
    const pwd = 'TestPassword123!';
    const regA = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Isolation User A',
        email: `iso_a_${stamp}@example.com`,
        password: pwd,
        countryCode: '+254',
        phoneNumber: '0711111111',
      }),
    });
    assert.equal(regA.status, 201);
    const tokenA = String(regA.data.token);

    const regB = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Isolation User B',
        email: `iso_b_${stamp}@example.com`,
        password: pwd,
        countryCode: '+254',
        phoneNumber: '0722222222',
      }),
    });
    assert.equal(regB.status, 201);
    const tokenB = String(regB.data.token);

    const convId = `conv_iso_${stamp}`;
    const saveA = await jsonReq(
      '/api/conversations',
      {
        method: 'POST',
        body: JSON.stringify({
          id: convId,
          title: 'Secret A Thread',
          mode: 'general',
          isSaved: true,
          messages: [{ id: 'm1', role: 'user', content: 'Private code 9941', createdAt: new Date().toISOString() }],
        }),
      },
      tokenA
    );
    assert.equal(saveA.status, 201);

    const listB = await jsonReq('/api/conversations', {}, tokenB);
    assert.equal(listB.status, 200);
    assert.equal((listB.data.conversations as Array<{ id: string }>).some((c) => c.id === convId), false);

    const getB = await jsonReq(`/api/conversations/${convId}`, {}, tokenB);
    assert.equal(getB.status, 403);

    const patchB = await jsonReq(
      `/api/conversations/${convId}`,
      { method: 'PATCH', body: JSON.stringify({ title: 'Hijacked' }) },
      tokenB
    );
    assert.equal(patchB.status, 403);

    const delB = await jsonReq(`/api/conversations/${convId}`, { method: 'DELETE' }, tokenB);
    assert.equal(delB.status, 403);

    // Chat stream targeting another user's conversationId must also return 403
    let streamErrStatus = 0;
    try {
      await streamChat({ prompt: 'Hello', conversationId: convId }, { token: tokenB });
    } catch (err) {
      streamErrStatus = (err as { status?: number }).status || 0;
    }
    assert.equal(streamErrStatus, 403);

    // Clean up both test accounts
    const cleanA = await jsonReq(
      '/api/auth/account',
      { method: 'DELETE', body: JSON.stringify({ confirmText: 'DELETE', password: pwd }) },
      tokenA
    );
    const cleanB = await jsonReq(
      '/api/auth/account',
      { method: 'DELETE', body: JSON.stringify({ confirmText: 'DELETE', password: pwd }) },
      tokenB
    );
    assert.equal(cleanA.status, 200);
    assert.equal(cleanB.status, 200);
  });

  console.log(`\nALL ${passed} ASSISTANT QUALITY TEST SUITES PASSED`);
}

runSuite().catch((err) => {
  console.error('QUALITY SUITE FAILURE:', err);
  process.exit(1);
});
