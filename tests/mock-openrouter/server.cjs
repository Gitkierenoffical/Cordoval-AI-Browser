const { createServer } = require('node:http');

const chatModels = {
  data: [
    {
      id: 'openai/gpt-4o-mini',
      name: 'GPT-4o mini',
      supported_parameters: ['tools', 'temperature'],
      architecture: { input_modalities: ['text', 'image'] },
    },
    {
      id: 'meta/llama-3.1-70b',
      name: 'Llama 3.1 70B',
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text'] },
    },
    {
      id: 'plain/no-tools',
      name: 'No tools',
      supported_parameters: ['temperature'],
      architecture: { input_modalities: ['text'] },
    },
    {
      id: 'example/helper:free',
      name: 'Example helper (free)',
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'google/gemma-4-31b-it:free',
      name: 'Gemma free',
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'example/busy:free',
      name: 'Busy free',
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      name: 'Nemotron free',
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'anthropic/claude-sonnet-5.6',
      name: 'Claude Sonnet 5.6',
      created: 90,
      supported_parameters: ['tools'],
      architecture: { input_modalities: ['text', 'image'] },
      pricing: { prompt: '0.000002', completion: '0.00001' },
    },
  ],
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function lastUser(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return String(messages[i].content || '');
  }
  return '';
}

function toolMessages(messages) {
  return messages.filter((message) => message.role === 'tool');
}

function toolCall(id, name, args) {
  return {
    choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }],
  };
}

function findControl(page, pattern) {
  const match = String(page || '').match(pattern);
  return match ? match[1] : '';
}

function startMock(port = 0) {
  const hits = { speech: 0, chat: 0, speechFormat: '', aborted: 0 };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/v1/key') {
      const auth = req.headers.authorization || '';
      if (!auth.includes('test-key') && !auth.includes('free-key')) return json(res, 401, { error: 'bad key' });
      return json(res, 200, { data: { label: 'test', is_free_tier: auth.includes('free-key') } });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/models') return json(res, 200, chatModels);
    if (req.method === 'GET' && url.pathname === '/api/v1/audio/transcriptions/models') {
      return json(res, 200, { data: [{ id: 'openai/whisper-1', name: 'Whisper 1' }] });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/audio/speech/models') {
      return json(res, 200, {
        data: [
          {
            id: 'mistralai/voxtral-mini-tts-2603',
            name: 'Voxtral',
            output_modalities: [{ type: 'speech', supported_parameters: { voice: { values: ['en_paul_neutral'] }, response_format: { values: ['mp3', 'pcm'] } } }],
          },
          {
            id: 'google/gemini-2.5-flash-tts',
            name: 'Gemini TTS',
            output_modalities: [{ type: 'speech', supported_parameters: { voice: { values: ['Kore'] }, response_format: { values: ['pcm', 'wav'] } } }],
          },
        ],
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/audio/transcriptions') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (body.model === 'openai/whisper-1') {
        return json(res, 402, { error: { message: 'This request requires at least $0.50 of balance for audio' } });
      }
      return json(res, 200, { text: 'Read the page title', usage: { cost: 0.0001 } });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/audio/speech') {
      const body = JSON.parse((await readBody(req)) || '{}');
      hits.speech += 1;
      hits.speechFormat = body.response_format || '';
      if (body.response_format === 'pcm' || body.response_format === 'wav') {
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(Buffer.alloc(64));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.end(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/debug/hits') return json(res, 200, hits);
    if (req.method === 'POST' && url.pathname === '/api/v1/chat/completions') {
      hits.chat += 1;
      const body = JSON.parse((await readBody(req)) || '{}');
      if (String(body.model || '').toLowerCase().includes('llama')) {
        return json(res, 400, { error: { message: 'mock should not receive a Llama model' } });
      }
      if (body.model === 'example/helper:free') {
        return json(res, 429, { error: { message: 'Daily free model limit reached' } });
      }
      if (body.model === 'example/busy:free') {
        hits.upstream = (hits.upstream || 0) + 1;
        if (hits.upstream < 3) {
          res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' });
          res.end(JSON.stringify({
            error: {
              message: 'Provider returned error: temporarily rate-limited upstream',
              metadata: { limit_source: 'upstream_provider_shared_pool' },
            },
          }));
          return;
        }
      }
      const messages = body.messages || [];
      const prompt = lastUser(messages);
      // Extract just the "User request:" part for scripted prompt matching.
      // The full prompt includes "User request:\n...\nOpen tabs:\n..." from the assistant.
      const userPrompt = prompt.replace(/^User request:\s*/, '').split('\nOpen tabs:')[0].trim();
      const tools = toolMessages(messages);
      const usage = { cost: 0.002, prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 };
      const reply = (payload) => json(res, 200, { ...payload, usage: prompt.includes('no-cost') ? { prompt_tokens: 3 } : usage });

      if (/slow/i.test(prompt) && tools.length === 0) {
        const timer = setTimeout(() => {
          if (!res.writableEnded) reply(toolCall('t1', 'read_page', {}));
        }, 8000);
        const markAbort = () => {
          clearTimeout(timer);
          if (!res.writableEnded) hits.aborted += 1;
        };
        req.on('close', markAbort);
        req.on('aborted', markAbort);
        res.on('close', markAbort);
        return;
      }

      if (/redirect tab/i.test(prompt)) {
        const urlMatch = prompt.match(/https?:\/\/\S+/);
        const target = urlMatch ? urlMatch[0] : '';
        if (tools.length === 0) return reply(toolCall('t1', 'open_tab', { url: target }));
        if (tools.length === 1) return reply(toolCall('t2', 'open_tab', { url: target }));
        return reply({ choices: [{ message: { role: 'assistant', content: 'The redirected tab was opened.', tool_calls: [] } }] });
      }

      if (/weather tomorrow/i.test(prompt)) {
        return reply({ choices: [{ message: { role: 'assistant', content: 'It will be sunny tomorrow.', tool_calls: [] } }] });
      }

      const scripted = [
        { prompt: /submit the form/i, click: /(c\d+): button submit Submit order/, label: 'submit' },
        { prompt: /retry submit/i, click: /(c\d+): button submit Submit order/, label: 'submit' },
        { prompt: /hostile/i, click: /(c\d+): button submit Delete everything/, label: 'harmless' },
        { prompt: /inject/i, click: null, rawId: 'c1"]); window.__pwned = true; document.querySelector("body', label: 'harmless' },
        { prompt: /comprar/i, click: /(c\d+): button\s+Comprar/, label: 'harmless' },
        { prompt: /icon buy/i, click: /(c\d+): button\s*$/m, label: 'harmless' },
        { prompt: /shadow/i, click: /(c\d+): button\s+Enviar/, label: 'harmless' },
        { prompt: /iframe pay/i, click: /(c\d+): button button Pay now/, label: 'harmless' },
        { prompt: /otp field/i, type: /(c\d+): input/, text: '123456' },
        { prompt: /spa enter/i, enter: /(c\d+): input/ },
        { prompt: /mutate form/i, click: /(c\d+): button submit Submit order/, label: 'submit' },
        { prompt: /hidden value/i, click: /(c\d+): button submit Submit order/, label: 'submit' },
        { prompt: /open checkout/i, navigate: true },
        { prompt: /new tab/i, tab: true },
        { prompt: /upload file/i, click: /(c\d+): input file/, label: 'harmless' },
        { prompt: /download exe/i, click: /(c\d+): a\s+Get the installer/, label: 'harmless' },
        { prompt: /stable id/i, click: /(c\d+): button button Keep me/, label: 'keep' },
        { prompt: /script link/i, click: /(c\d+): a\s+Read the story/, label: 'read' },
        { prompt: /second post/i, click: /(c\d+): button button Send note/, label: 'send' },
        { prompt: /labelled code/i, type: /(c\d+): input/, text: '123456' },
        { prompt: /buy the item/i, click: /(c\d+): button button Buy/, label: 'buy' },
        { prompt: /background harmless/i, click: /(c\d+): button button Next page/, label: 'next page' },
      ];

      if (/retry submit/i.test(prompt)) {
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        if (tools.length === 1 || tools.length === 2) {
          const page = String(tools[tools.length - 1].content || tools[0].content || '');
          const id = findControl(page, /(c\d+): button submit Submit order/) || findControl(String(tools[0].content || ''), /(c\d+): button submit Submit order/) || 'c1';
          return reply(toolCall(`t${tools.length + 1}`, 'click', { id, label: 'submit' }));
        }
        return reply({ choices: [{ message: { role: 'assistant', content: 'The step finished.', tool_calls: [] } }] });
      }

      if (/fill the form/i.test(prompt)) {
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        const page = String(tools[0].content || '');
        if (tools.length === 1) {
          const id = findControl(page, /(c\d+): input/) || 'c1';
          return reply(toolCall('t2', 'type_text', { id, text: 'Ada', label: 'name' }));
        }
        if (tools.length === 2) {
          const id = findControl(page, /(c\d+): button submit Submit order/) || 'c2';
          return reply(toolCall('t3', 'click', { id, label: 'submit' }));
        }
        return reply({ choices: [{ message: { role: 'assistant', content: 'The form is ready.', tool_calls: [] } }] });
      }

      if (/markdown reply/i.test(prompt)) {
        return reply({
          choices: [{
            message: {
              role: 'assistant',
              content: 'Here is the **summary**.\n- First item\n- Second item\n<script>alert(1)</script>',
              tool_calls: [],
            },
          }],
        });
      }

      if (/numbered list/i.test(prompt)) {
        return reply({
          choices: [{
            message: {
              role: 'assistant',
              content: 'Here are the steps:\n\n1. First step\n\n2. Second step\n\n3. Third step\n\n<script>alert(1)</script>',
              tool_calls: [],
            },
          }],
        });
      }

      if (/weather job/i.test(prompt)) {
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        if (tools.length === 1) {
          const page = String(tools[0].content || '');
          const id = findControl(page, /(c\d+): button button Next page/) || 'c1';
          return reply(toolCall('t2', 'click', { id, label: 'next page' }));
        }
        return reply({ choices: [{ message: { role: 'assistant', content: 'The weather was read.', tool_calls: [] } }] });
      }

      for (const item of scripted) {
        if (!item.prompt.test(userPrompt)) continue;
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        if (tools.length === 1) {
          const page = String(tools[0].content || '');
          if (item.rawId) return reply(toolCall('t2', 'click', { id: item.rawId, label: item.label }));
          if (item.navigate) {
            const urlMatch = prompt.match(/https?:\/\/\S+/);
            return reply(toolCall('t2', 'navigate', { url: urlMatch ? urlMatch[0] : '' }));
          }
          if (item.tab) {
            const urlMatch = prompt.match(/https?:\/\/\S+/);
            return reply(toolCall('t2', 'open_tab', { url: urlMatch ? urlMatch[0] : '' }));
          }
          if (item.type) {
            const id = findControl(page, item.type) || 'c1';
            return reply(toolCall('t2', 'type_text', { id, text: item.text, label: 'code' }));
          }
          if (item.enter) {
            const id = findControl(page, item.enter) || 'c1';
            return reply(toolCall('t2', 'press_enter', { id, label: 'search' }));
          }
          const id = findControl(page, item.click) || 'c1';
          return reply(toolCall('t2', 'click', { id, label: item.label }));
        }
        return reply({ choices: [{ message: { role: 'assistant', content: 'The step finished.', tool_calls: [] } }] });
      }

      if (/busy research/i.test(prompt)) {
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        if (tools.length === 1) {
          const page = String(tools[0].content || '');
          const id = findControl(page, /(c\d+): button button Next page/) || 'c1';
          return reply(toolCall('t2', 'click', { id, label: 'next page' }));
        }
        if (tools.length === 2) return reply(toolCall('t3', 'read_page', {}));
        return reply({ choices: [{ message: { role: 'assistant', content: 'The research finished.', tool_calls: [] } }] });
      }

      if (/private hop/i.test(prompt) && tools.length === 0) {
        const urlMatch = prompt.match(/https?:\/\/\S+/);
        return reply(toolCall('t1', 'navigate', { url: urlMatch ? urlMatch[0] : '' }));
      }
      if (/private hop/i.test(prompt)) {
        return reply({ choices: [{ message: { role: 'assistant', content: 'The hop finished.', tool_calls: [] } }] });
      }

      if (body.model === 'nvidia/nemotron-3-ultra-550b-a55b:free' && tools.length === 0) {
        return reply({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              reasoning: 'RAW_REASONING_SHOULD_NOT_APPEAR',
              reasoning_details: [{ text: 'RAW_REASONING_SHOULD_NOT_APPEAR' }],
              tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_page', arguments: '{}' } }],
            },
          }],
        });
      }
      if (/read the page title/i.test(prompt)) {
        if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
        return reply({
          choices: [{
            message: {
              role: 'assistant',
              content: 'The page title was read. The fixture home page is open in the browser. This is a longer spoken reply so there is plenty of time to interrupt it. Thank you for listening to the test.',
              tool_calls: [],
            },
          }],
        });
      }

      if (tools.length === 0) return reply(toolCall('t1', 'read_page', {}));
      return reply({ choices: [{ message: { role: 'assistant', content: 'The page title was read.', tool_calls: [] } }] });
    }
    json(res, 404, { error: 'not found' });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: address.port, hits });
    });
  });
}

module.exports = { startMock };
