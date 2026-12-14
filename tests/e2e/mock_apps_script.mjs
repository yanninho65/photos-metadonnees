// Local stand-in for the deployed Google Apps Script web app (port 8767 by default):
// POST / runs doPost, GET /?key=… runs doGet, GET /sheet?name=… returns a readable sheet.
// Usage: node tests/e2e/mock_apps_script.mjs <key> [port]
import http from 'node:http';
import { loadAppsScript } from '../apps-script-sandbox.mjs';

const key = process.argv[2] || 'test-key', port = Number(process.argv[3] || 8767);
const { ctx, book } = loadAppsScript(key);
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let out;
    if (url.pathname === '/sheet') {
      const sh = book.getSheetByName(url.searchParams.get('name'));
      out = JSON.stringify(sh ? sh.cells() : null);
    } else if (req.method === 'POST') out = ctx.doPost({ postData: { contents: body } }).text;
    else out = ctx.doGet({ parameter: Object.fromEntries(url.searchParams) }).text;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(out);
  });
}).listen(port, () => console.log('mock Apps Script on', port));
