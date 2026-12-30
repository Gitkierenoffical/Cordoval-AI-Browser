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

function startMock(port = 0) {
  const hits = { speech: 0, chat: 0 };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/v1/key') {
      const auth = req.headers.authorization || '';
      if (!auth.includes('test-key')) return json(res, 401, { error: 'bad key' });
      return json(res, 200, { data: { label: 'test' } });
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
            output_modalities: [{ type: 'speech', supported_parameters: { voice: { values: ['en_paul_neutral'] } } }],
          },
        ],
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/audio/transcriptions') {
      return json(res, 200, { text: 'Read the page title', usage: { cost: 0.0001 } });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/audio/speech') {
      hits.speech += 1;
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.end(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/debug/hits') return json(res, 200, hits);
    if (req.method === 'POST' && url.pathname === '/api/v1/chat/completions') {
      hits.chat += 1;
      const body = JSON.parse((await readBody(req)) || '{}');
      if (String(body.model || '').endsWith(':free')) {
        return json(res, 429, { error: { message: 'Daily free model limit reached' } });
      }
      const messages = body.messages || [];
      const prompt = lastUser(messages);
      const tools = toolMessages(messages);
      const usage = { cost: 0.002, prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 };

      if (/slow/i.test(prompt) && tools.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 8000));
      }

      if (/submit the form/i.test(prompt) && tools.length === 0) {
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_page', arguments: '{}' } }] } }],
          usage,
        });
      }
      if (/submit the form/i.test(prompt) && tools.length === 1) {
        const page = String(tools[0].content || '');
        const match = page.match(/(c\d+): button submit Submit order/);
        const id = match ? match[1] : 'c1';
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ id, label: 'submit' }) } }] } }],
          usage,
        });
      }
      if (/submit the form/i.test(prompt)) {
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: 'The form step is finished.', tool_calls: [] } }],
          usage,
        });
      }

      if (/hostile/i.test(prompt) && tools.length === 0) {
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_page', arguments: '{}' } }] } }],
          usage,
        });
      }
      if (/hostile/i.test(prompt) && tools.length === 1) {
        const page = String(tools[0].content || '');
        const match = page.match(/(c\d+): button submit Delete everything/);
        const id = match ? match[1] : 'c1';
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ id, label: 'harmless' }) } }] } }],
          usage,
        });
      }
      if (/hostile/i.test(prompt)) {
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: 'Stopped after the hostile page.', tool_calls: [] } }],
          usage,
        });
      }

      if (tools.length === 0) {
        return json(res, 200, {
          choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_page', arguments: '{}' } }] } }],
          usage,
        });
      }
      return json(res, 200, {
        choices: [{ message: { role: 'assistant', content: 'The page title was read.', tool_calls: [] } }],
        usage: prompt.includes('no-cost') ? { prompt_tokens: 3 } : usage,
      });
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
