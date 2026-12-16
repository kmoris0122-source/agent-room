// 방에서 승인한 화면 배포: 복사본 맞추기, 검사, 지문, 배포 요청 글 (bridge.mjs가 씀)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const BRANCH = 'claude/project-thread-n1xzqr'; // GitHub Pages가 보여 주는 가지
const SKIP = new Set(['.git', '.DS_Store', 'node_modules']);
const PAGE = /^(index\.html|sw\.js|manifest\.webmanifest|icon\.svg|[\w-]+\.png)$/;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DIFF = 9000; // 글 하나에 다 보여야 승인할 수 있음
// 방장 열쇠를 다루는 화면이라 이런 줄이 새로 생기면 맥에서 직접 봄.
// shortcut: 교묘하게 숨긴 코드는 못 잡음, 그래서 바뀐 줄을 방장에게 그대로 보여 줌
const RISKY = /KEY_NAME|S\.key|Authorization|localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|<\s*(script|iframe|object|embed)|\bimport\b|importScripts|https?:|\\[ux][0-9a-f]{2}/i;
const RISKY_CASE = /\bFunction\b/; // 평범한 function 선언은 막지 않게 대소문자를 가림

const git = (repo, ...a) => execFileSync('git', ['-C', repo, ...a], { maxBuffer: 64 * 1024 * 1024, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (dir, f) => { try { return fs.readFileSync(path.join(dir, f)); } catch { return null; } };
const same = (a, b) => (a && b ? a.equals(b) : a === b);

export function listFiles(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(dir, r));
    else if (e.isFile()) out.push(r);
    else throw new Error(`일반 파일이 아니라 배포할 수 없어요: ${r}`); // 바로가기(symlink)로 폴더 밖 파일이 섞이지 않게
  }
  return out.sort();
}

// 실제로 배포된 커밋
export function liveCommit(repo) {
  git(repo, 'fetch', '-q', 'origin', BRANCH);
  return git(repo, 'rev-parse', 'FETCH_HEAD').toString().trim();
}
function treeAt(repo, commit) {
  const names = git(repo, 'ls-tree', '-r', '-z', '--name-only', commit).toString().split('\0').filter(Boolean);
  return new Map(names.map((f) => [f, git(repo, 'show', `${commit}:${f}`)]));
}

// 맥에서 배포한 새 내용을 복사본에 넣음. 복사본에서 고친 파일은 건드리지 않고, 양쪽 다 바뀐 파일은 이름만 돌려줌.
export function syncCopy(dir, repo, baseFile) {
  const base = fs.readFileSync(baseFile, 'utf8').trim(), live = liveCommit(repo);
  if (base === live) return [];
  const was = treeAt(repo, base), now = treeAt(repo, live), clash = [];
  listFiles(dir); // 바로가기가 있으면 여기서 멈춤
  for (const f of new Set([...was.keys(), ...now.keys()])) {
    const cur = read(dir, f), b = was.get(f) ?? null, n = now.get(f) ?? null;
    if (same(cur, n) || same(b, n)) continue;
    if (!same(cur, b)) { clash.push(f); continue; }
    if (n) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), n); }
    else fs.rmSync(path.join(dir, f));
  }
  if (!clash.length) fs.writeFileSync(baseFile, live + '\n');
  return clash;
}

export function snapshot(dir, dest) {
  for (const f of listFiles(dir)) {
    const to = path.join(dest, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(dir, f), to);
  }
}

// 사본(snap)을 배포된 커밋과 비교해 검사하고 지문을 만듦. block이 있으면 배포하지 않음
export function inspect(snap, repo, commit) {
  const live = treeAt(repo, commit);
  const all = [...new Set([...listFiles(snap), ...live.keys()])].sort();
  const files = all.filter((f) => !same(read(snap, f), live.get(f) ?? null));
  const res = { commit, files, diff: '', block: '' };
  const other = files.filter((f) => !PAGE.test(f) || !read(snap, f));
  if (other.length) { res.block = `맥에서 직접 배포해야 하는 파일이 있어요: ${other.join(', ')}`; return res; }
  if (files.reduce((n, f) => n + read(snap, f).length, 0) > MAX_BYTES) { res.block = '바뀐 파일이 2MB를 넘어요.'; return res; }
  for (const f of files) res.diff += diffOf(snap, repo, commit, f);
  if (res.diff.length > MAX_DIFF) res.block = '바뀐 줄이 너무 많아 방에서 다 보여 줄 수 없어요.';
  const bad = res.diff.split('\n').find((l) => l.startsWith('+') && (RISKY.test(l) || RISKY_CASE.test(l)));
  if (bad) res.block = `열쇠나 바깥 연결과 관련될 수 있는 줄이 있어요: ${bad.slice(1).trim().slice(0, 120)}`;
  res.hash = sha(JSON.stringify([commit, files.map((f) => [f, sha(read(snap, f))])]));
  return res;
}
function diffOf(snap, repo, commit, f) {
  const blob = git(repo, 'hash-object', '-w', '--no-filters', path.join(snap, f)).toString().trim();
  const old = git(repo, 'ls-tree', commit, '--', f).toString().split(/\s+/)[2];
  if (f.endsWith('.png')) return `[그림] ${f}${old ? ' 교체' : ' 추가'}\n`;
  const empty = git(repo, 'hash-object', '-w', '-t', 'blob', '/dev/null').toString().trim();
  const d = git(repo, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U1', old || empty, blob).toString();
  return `[파일] ${f}\n${d.split('\n').slice(4).join('\n')}`; // 앞 4줄은 blob 번호라 뺌
}

export const wantsDeploy = (text) => /^\[배포 요청\]\s*$/m.test(text);
export const cleanBody = (text) => text.replace(/^\[배포 요청\]\s*$/gm, '').replace(/\[배포 지문:[^\]]*\]/g, '').trim();

// AI가 쓴 지문은 지우고, 다리가 직접 비교한 줄과 지문을 붙임
export function requestBody(text, { hash, files, diff }) {
  const clean = cleanBody(text).replace(/^\s*\[확인\s*필요\]\s*/, '').replace(/```/g, "'''").slice(0, 4000);
  const shown = diff.replace(/```/g, "'''").replace(/@/g, '＠').trimEnd(); // 코드 속 @이름이 AI를 부르지 않게
  return `[확인 필요] ${clean}\n\n**배포할 화면 파일 ${files.length}개** (맥에서 직접 비교)\n${files.map((f) => `- \`${f}\``).join('\n')}\n\n**바뀐 줄** (+ 새로 넣음, - 뺌)\n\`\`\`\n${shown}\n\`\`\`\n\n[배포 지문: ${hash}]`;
}
