// Abre uma URL no Edge headless via CDP, coleta erros/console e avalia expressões na página.
// Uso: node test/cdp.mjs "<url>" <segundos> "<expressão JS>"
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const [url, secs = '10', expr = 'document.title'] = process.argv.slice(2);
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9300 + Math.floor(Math.random() * 500);
const edge = spawn(EDGE, [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=1280,720',
  `--remote-debugging-port=${port}`, `--user-data-dir=${process.env.TEMP}\\edgecdp${port}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let k = 0; k < 40 && !target; k++) {
  await sleep(250);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {}
}
if (!target) {
  console.log('não achou a página do Edge');
  edge.kill();
  process.exit(1);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.on('open', r));
let id = 0;
const pending = new Map();
const call = (method, params = {}) =>
  new Promise((res) => {
    const i = ++id;
    pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
ws.on('message', (d) => {
  const m = JSON.parse(d.toString());
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result);
    pending.delete(m.id);
  } else if (m.method === 'Runtime.exceptionThrown') {
    const e = m.params.exceptionDetails;
    console.log('EXCEÇÃO:', e.exception?.description || e.text, e.url ? `${e.url}:${e.lineNumber}` : '');
  } else if (m.method === 'Runtime.consoleAPICalled') {
    console.log(`console.${m.params.type}:`, m.params.args.map((a) => a.value ?? a.description).join(' '));
  } else if (m.method === 'Log.entryAdded') {
    console.log('log:', m.params.entry.level, m.params.entry.text);
  }
});
await call('Runtime.enable');
await call('Log.enable');
await call('Page.enable');
await call('Page.navigate', { url });
await sleep(Number(secs) * 1000);
const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log('RESULTADO:', JSON.stringify(r?.result?.value ?? r?.result?.description ?? r));
if (process.env.SHOT) {
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  (await import('node:fs')).writeFileSync(process.env.SHOT, Buffer.from(shot.data, 'base64'));
  console.log('captura:', process.env.SHOT);
}
ws.close();
edge.kill();
process.exit(0);
