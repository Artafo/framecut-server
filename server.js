const https = require('https');
const http = require('http');

const PORT = process.env.PORT || 3000;
const REPLICATE_TOKEN = process.env.REPLICATE_API_TOKEN;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

const server = http.createServer((req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  if (req.method === 'POST' && req.url === '/generate') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const { prompt } = JSON.parse(body);
        if (!prompt) { res.writeHead(400); res.end(JSON.stringify({ error: 'No prompt' })); return; }

        // Start prediction
        const startData = JSON.stringify({
          input: {
            prompt: prompt,
            go_fast: true,
            num_outputs: 1,
            aspect_ratio: '1:1',
            output_format: 'jpg',
            output_quality: 80
          }
        });

        const startRes = await makeRequest('api.replicate.com', '/v1/models/black-forest-labs/flux-schnell/predictions', 'POST', startData, REPLICATE_TOKEN);
        
        if (!startRes.urls || !startRes.urls.get) {
          res.writeHead(500);
          res.end(JSON.stringify({ error: 'Failed to start', details: startRes }));
          return;
        }

        // Poll for result
        const pollUrl = new URL(startRes.urls.get);
        for (let i = 0; i < 30; i++) {
          await sleep(1500);
          const pollRes = await makeRequest(pollUrl.hostname, pollUrl.pathname, 'GET', null, REPLICATE_TOKEN);
          if (pollRes.status === 'succeeded' && pollRes.output) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ url: pollRes.output[0] }));
            return;
          }
          if (pollRes.status === 'failed') {
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Generation failed', details: pollRes.error }));
            return;
          }
        }
        res.writeHead(504);
        res.end(JSON.stringify({ error: 'Timeout' }));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: e.message }));
      }
    });
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'FRAMECUT Server OK' }));
  }
});

function makeRequest(hostname, path, method, data, token) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname,
      path,
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    };
    if (data) options.headers['Content-Length'] = Buffer.byteLength(data);
    
    const req = https.request(options, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('Invalid JSON: ' + body)); }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

server.listen(PORT, () => console.log(`FRAMECUT Server running on port ${PORT}`));
