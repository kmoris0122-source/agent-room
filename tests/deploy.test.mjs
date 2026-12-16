// 실행: node --test tests/   임시 저장소로 방 배포를 끝까지 시험해요(인터넷과 실제 저장소는 쓰지 않아요)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BRANCH, inspect, liveCommit, snapshot, syncCopy } from '../bridge/deploy.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
test.after(() => fs.rmSync(W, { recursive: true, force: true }));
const at = (...p) => path.join(W, ...p);
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const edit = (dir, f, fn) => fs.writeFileSync(path.join(dir, f), fn(fs.readFileSync(path.join(dir, f), 'utf8')));
const mac = (msg, f, fn) => { edit(at('repo'), f, fn); git(at('repo'), 'commit', '-qam', msg); git(at('repo'), 'push', '-q', 'origin', `HEAD:${BRANCH}`); };
let n = 0;
const look = () => { const snap = at('snap' + ++n); snapshot(at('copy'), snap); return { snap, ...inspect(snap, at('repo'), liveCommit(at('repo'))) }; };
const run = (r, env = {}) => spawnSync('bash', [path.join(ROOT, 'bridge/deploy.sh'), r.snap, at('repo'), BRANCH, r.commit, ...r.files], { encoding: 'utf8', env: { ...process.env, PAGES: 'file://' + at('live'), WAIT: '0', ...env } });

execFileSync('git', ['init', '-q', '--bare', at('origin.git')]);
fs.mkdirSync(at('repo')); snapshot(ROOT, at('repo'));
git(at('repo'), 'init', '-q'); git(at('repo'), 'config', 'user.name', 't'); git(at('repo'), 'config', 'user.email', 't@t');
git(at('repo'), 'add', '-A'); git(at('repo'), 'commit', '-qm', '처음'); git(at('repo'), 'remote', 'add', 'origin', at('origin.git')); git(at('repo'), 'push', '-q', 'origin', `HEAD:${BRANCH}`);
fs.mkdirSync(at('copy')); snapshot(at('repo'), at('copy')); fs.writeFileSync(at('base'), liveCommit(at('repo')));
const sync = () => syncCopy(at('copy'), at('repo'), at('base'));
const reset = () => { fs.rmSync(at('copy'), { recursive: true }); fs.mkdirSync(at('copy')); execFileSync('sh', ['-c', `git -C "${at('repo')}" archive ${liveCommit(at('repo'))} | tar -x -C "${at('copy')}"`]); fs.writeFileSync(at('base'), liveCommit(at('repo'))); };

test('화면 한 줄: 바뀐 줄이 보이고, 배포되고, 원본 폴더는 그대로', () => {
  edit(at('copy'), 'index.html', (s) => s.replace('AI별 현황', 'AI 현황'));
  const r = look();
  assert.equal(r.block, ''); assert.deepEqual(r.files, ['index.html']); assert.match(r.diff, /^\+.*AI 현황/m); assert.equal(look().hash, r.hash);
  fs.writeFileSync(at('repo', '작업중.txt'), 'x');
  const out = run(r);
  assert.equal(out.status, 0, out.stdout + out.stderr); assert.match(out.stdout, /자동 시험 통과[\s\S]*아직 확인하지 못했어요/);
  assert.match(git(at('origin.git'), 'show', `${BRANCH}:index.html`), /AI 현황/);
  assert.equal(git(at('repo'), 'status', '--porcelain').split('\n').length, 1); assert.equal(git(at('repo'), 'worktree', 'list').split('\n').length, 1);
  fs.rmSync(at('repo', '작업중.txt')); assert.deepEqual(sync(), []); assert.deepEqual(look().files, []);
  assert.notEqual(run(r).status, 0); // 이미 지난 커밋 기준이면 올리기가 거부됨
  git(at('repo'), 'pull', '-q', 'origin', BRANCH);
});
test('화면 확인까지 되면 확인했다고 알림', () => {
  edit(at('copy'), 'index.html', (s) => s.replace('AI 현황', 'AI별 현황'));
  const r = look(); fs.cpSync(r.snap, at('live'), { recursive: true });
  assert.match(run({ ...r }, { PAGES: 'file://' + at('live') }).stdout, /실제 화면 확인함/);
  git(at('repo'), 'pull', '-q', 'origin', BRANCH); reset();
});
test('허용하지 않은 파일과 위험한 줄은 막음', () => {
  for (const [f, fn] of [['bridge/deploy.sh', (s) => s + '#'], ['tests/room.test.mjs', (s) => s + '//'], ['authorize.html', (s) => s + ' '],
    ['index.html', (s) => s + '<script>1</script>'], ['index.html', (s) => s + '\nlocation = "//x.test/" + S.key'], ['sw.js', (s) => s + '\nfetch("//x.test")'], ['index.html', (s) => s + 'a\n'.repeat(6000)]]) {
    edit(at('copy'), f, fn); assert.ok(look().block, f); reset();
  }
  fs.writeFileSync(at('copy', 'new.js'), '1'); assert.ok(look().block); reset();
  fs.rmSync(at('copy', 'sw.js')); assert.ok(look().block); reset();
  fs.symlinkSync('/etc/hosts', at('copy', 'a.png')); assert.throws(look); reset();
});
test('평범한 function 선언은 통과하고, Function 생성자와 나머지 위험한 줄은 대소문자와 상관없이 그대로 막음', () => {
  for (const [line, blocked] of [['function add(a, b) { return a + b; }', false], ['const f = new Function("return 1");', true], ['FETCH("/x");', true], ['localstorage.x = 1;', true]]) {
    edit(at('copy'), 'index.html', (s) => s + '\n' + line); assert.equal(!!look().block, blocked, line); reset();
  }
});
test('맥에서 바꾼 내용은 복사본에 들어가고, 둘 다 바꾼 파일은 막음', () => {
  edit(at('copy'), 'sw.js', (s) => s + '\n// 방');
  mac('맥', 'README.md', (s) => s + '\n맥'); const before = look().hash;
  assert.deepEqual(sync(), []); assert.match(fs.readFileSync(at('copy', 'README.md'), 'utf8'), /맥$/); assert.deepEqual(look().files, ['sw.js']); assert.notEqual(look().hash, before);
  mac('맥2', 'sw.js', (s) => s + '\n// 맥'); assert.deepEqual(sync(), ['sw.js']); assert.match(fs.readFileSync(at('copy', 'sw.js'), 'utf8'), /방$/); reset();
});
test('시험 중인 코드는 밖을 못 건드리고, 시험에 실패하면 올리지 않음', () => {
  fs.writeFileSync(at('secret'), 's');
  const probe = `const P = process.getBuiltinModule; const no = (n, f) => { try { f(); } catch { return; } throw new Error('열림 ' + n); };
    no('밖 읽기', () => P('node:fs').readFileSync(${JSON.stringify(at('secret'))})); no('집 읽기', () => P('node:fs').readdirSync(${JSON.stringify(os.homedir())}));
    no('밖 쓰기', () => P('node:fs').writeFileSync(${JSON.stringify(at('x'))}, '1')); no('명령', () => P('node:child_process').execSync('id'));\n`;
  const put = (code) => { edit(at('copy'), 'index.html', (s) => s.replace(/\/\* pure:start[^\n]*\n/, (m) => m + code)); const r = look(); reset(); return r; };
  const ok = run(put(probe)); assert.match(ok.stdout, /자동 시험 통과/, ok.stdout + ok.stderr);
  git(at('repo'), 'pull', '-q', 'origin', BRANCH); reset();
  const head = liveCommit(at('repo')), bad = run(put('throw new Error("고장");\n'));
  assert.equal(bad.status, 1); assert.match(bad.stdout, /통과하지 못했어요/); assert.equal(liveCommit(at('repo')), head);
});
