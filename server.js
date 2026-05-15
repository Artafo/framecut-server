const https = require('https');
const http = require('http');
 
const PORT = process.env.PORT || 3000;
const REPLICATE_TOKEN = process.env.REPLICATE_API_TOKEN;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
 
console.log('Server starting...');
console.log('Replicate token:', REPLICATE_TOKEN ? 'SET' : 'NOT SET');
 
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
 
  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
 
  console.log(req.method, req.url);
 
  if (req.method === 'POST' && req.url === '/generate') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const { prompt } = JSON.parse(body);
        if (!prompt) { res.writeHead(400); res.end(JSON.stringify({ error: 'No prompt' })); return; }
        if (!REPLICATE_TOKEN) { res.writeHead(500); res.end(JSON.stringify({ error: 'No token' })); return; }
 
        console.log('Prompt:', prompt.substring(0, 60));
 
        const startData = JSON.stringify({
          input: { prompt, go_fast: true, num_outputs: 1, aspect_ratio: '1:1', output_format: 'jpg', output_quality: 85 }
        });
 
        const startRes = await makeRequest('api.replicate.com', '/v1/models/black-forest-labs/flux-schnell/predictions', 'POST', startData, REPLICATE_TOKEN);
        console.log('Started:', startRes.id, 'status:', startRes.status);
 
        if (!startRes.urls || !startRes.urls.get) {
          res.writeHead(500);
          res.end(JSON.stringify({ error: 'No poll URL', details: startRes }));
          return;
        }
 
        const pollUrl = new URL(startRes.urls.get);
        for (let i = 0; i < 40; i++) {
          await sleep(1500);
          const pollRes = await makeRequest(pollUrl.hostname, pollUrl.pathname + pollUrl.search, 'GET', null, REPLICATE_TOKEN);
          console.log('Poll', i+1, ':', pollRes.status);
 
          if (pollRes.status === 'succeeded' && pollRes.output && pollRes.output[0]) {
            console.log('Done!', pollRes.output[0]);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ url: pollRes.output[0] }));
            return;
          }
          if (pollRes.status === 'failed') {
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Failed', details: pollRes.error }));
            return;
          }
        }
        res.writeHead(504);
        res.end(JSON.stringify({ error: 'Timeout' }));
      } catch (e) {
        console.error('Error:', e.message);
        res.writeHead(500);
        res.end(JSON.stringify({ error: e.message }));
      }
    });
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'FRAMECUT OK', token: REPLICATE_TOKEN ? 'ok' : 'missing' }));
  }
});
 
function makeRequest(hostname, path, method, data, token) {
  return new Promise((resolve, reject) => {
    const options = { hostname, path, method, headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 30000 };
    if (data) options.headers['Content-Length'] = Buffer.byteLength(data);
    const req = https.request(options, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch(e) { reject(new Error('JSON error: ' + body.substring(0,100))); } });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    if (data) req.write(data);
    req.end();
  });
}
 
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
 
server.listen(PORT, () => console.log(`FRAMECUT running on port ${PORT}`));
 
