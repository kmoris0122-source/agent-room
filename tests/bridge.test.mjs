// 실행: node --test tests/   가짜 방 서버와 임시 폴더로 연결 프로그램을 돌려요(실제 방과 열쇠는 쓰지 않아요)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const until = async (f, what) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail('기다리다 멈춤: ' + what); };

async function setup(t, agents, init = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-test-')), base = path.join(home, 'Claude', 'agent-room');
  fs.mkdirSync(base, { recursive: true });
  for (const f of ['bridge.mjs', 'deploy.mjs']) fs.copyFileSync(path.join(ROOT, 'bridge', f), path.join(base, f));
  fs.writeFileSync(path.join(base, 'owner-key.txt'), 'test-key');
  const room = { streak: 0, limit: 5, down: false, asks: [], claims: [], posts: [], ...init };
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const d of req) raw += d;
    const b = raw ? JSON.parse(raw) : {}, send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const last = room.asks.at(-1)?.seq ?? 0;
    if (req.url === '/rooms') return send(200, [{ id: 'r', created_at: room.created_at, streak: room.streak, streak_limit: room.limit }]);
    if (req.url.includes('/context')) return send(200, { last_seq: last, messages: room.asks });
    if (req.url.includes('/brief')) return send(200, '');
    if (req.url.endsWith('/claim')) { const k = `${b.as}#${b.task_ref_seq}`; if (room.claims.includes(k)) return send(409, {}); room.claims.push(k); return send(200, {}); }
    if (room.down) return send(500, {});
    if (room.streak >= room.limit) return send(429, {});
    room.streak++; room.posts.push(`${b.as}: ${b.body}`); send(200, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ api: `http://127.0.0.1:${server.address().port}`, pollSec: 0.1, agents }));
  const state = () => JSON.parse(fs.readFileSync(path.join(base, 'state.json'), 'utf8'));
  let child;
  const start = () => { child = spawn(process.execPath, [path.join(base, 'bridge.mjs')], { env: { ...process.env, HOME: home }, stdio: 'ignore' }); };
  const stop = (sig = 'SIGTERM') => new Promise((r) => { child.once('exit', r); child.kill(sig); });
  t.after(() => { child.kill('SIGKILL'); server.closeAllConnections(); server.close(); fs.rmSync(home, { recursive: true, force: true }); });
  start(); await until(() => fs.existsSync(path.join(base, 'state.json')), '방 등록');
  return { room, state, start, stop, ask: (seq, ...mentions) => room.asks.push({ seq, kind: 'msg', author: '방장', body: 'x', mentions }) };
}
const agent = (name, sec = 0) => ({ name, cmd: ['sh', '-c', `cat >/dev/null; sleep ${sec}; echo 답`] });

test('연속 응답 한도와 서버 오류: 답을 남겨 뒀다가 풀리면 한 번만 올림', async (t) => {
  const b = await setup(t, [agent('가'), agent('나')]);
  b.room.streak = 4; b.ask(1, '모두');
  await until(() => b.room.posts.length === 1 && b.state().outbox.length === 1, '한쪽 답만 올라감');
  b.ask(2, '가'); await until(() => b.state().jobs.length === 1, '멈춘 동안 부른 일이 남음');
  b.room.down = true; b.room.streak = 0; await new Promise((r) => setTimeout(r, 300)); assert.equal(b.room.posts.length, 1);
  b.room.down = false;
  await until(() => b.room.posts.length === 3 && !b.state().outbox.length && !b.state().jobs.length, '남은 답이 올라감');
  assert.deepEqual(b.room.posts.sort(), ['가: 답', '가: 답', '나: 답']);
});
for (const sig of ['SIGTERM', 'SIGKILL']) test(`재시작(${sig}): 하던 일과 기다리던 일을 이어서 한 번씩만 답함`, async (t) => {
  const b = await setup(t, [agent('가', 1)]);
  b.ask(1, '가'); b.ask(2, '가');
  await until(() => b.room.claims.length === 1, '첫 일을 잡음');
  await b.stop(sig); assert.equal(b.room.posts.length, 0); assert.equal(b.state().jobs.length, 2);
  b.start();
  await until(() => b.room.posts.length === 2 && !b.state().jobs.length, '둘 다 답함');
  await new Promise((r) => setTimeout(r, 300)); assert.deepEqual(b.room.posts, ['가: 답', '가: 답']);
});
test('새로 만든 방은 첫 글부터 답하고, 오래된 방의 옛 글은 건너뜀', async (t) => {
  const first = () => [{ seq: 1, kind: 'msg', author: '방장', body: 'x', mentions: ['가'] }], old = new Date(Date.now() - 2 * 86400000).toISOString();
  const b = await setup(t, [agent('가')], { created_at: new Date().toISOString(), asks: first() });
  await until(() => b.room.posts.length === 1, '첫 글에 답함');
  const c = await setup(t, [agent('가')], { created_at: old, asks: first() });
  await new Promise((r) => setTimeout(r, 500)); assert.deepEqual(c.room.posts, []);
});
test('계속 끊기는 일은 두 번까지만 다시 함', async (t) => {
  const b = await setup(t, [agent('가', 30)]);
  b.ask(1, '가');
  for (const n of [1, 2]) { await until(() => b.state().jobs[0]?.runs === n, n + '번째 실행'); await b.stop(); b.start(); }
  await until(() => b.room.posts.length === 1, '안내 글'); assert.match(b.room.posts[0], /다시 불러 주세요/); assert.deepEqual(b.state().jobs, []);
});
