// 방에서 승인한 배포: 코드 지문 만들기와 배포 요청 글 꾸미기 (bridge.mjs가 씀)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const SKIP = new Set(['.git', '.DS_Store', 'node_modules']);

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

const sha = (data) => createHash('sha256').update(data).digest('hex');
const fileSha = (dir, f) => sha(fs.readFileSync(path.join(dir, f)));

// 파일 이름과 내용 전체의 지문. 한 글자라도 바뀌면 달라짐
export function fingerprint(dir) {
  return sha(JSON.stringify(listFiles(dir).map((f) => [f, fileSha(dir, f)])));
}

export function changedFiles(dir, repo) {
  return listFiles(dir).filter((f) => !fs.existsSync(path.join(repo, f)) || fileSha(dir, f) !== fileSha(repo, f));
}

export function snapshot(dir, dest) {
  for (const f of listFiles(dir)) {
    const to = path.join(dest, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(dir, f), to);
  }
}

export const wantsDeploy = (text) => /^\[배포 요청\]\s*$/m.test(text);

// AI가 쓴 지문은 지우고, 다리가 직접 잰 지문과 바뀐 파일을 붙임
export function requestBody(text, hash, files) {
  const clean = cleanBody(text).replace(/^\s*\[확인\s*필요\]\s*/, '').slice(0, 10000);
  const shown = files.slice(0, 30).map((f) => `- \`${f}\``).join('\n') + (files.length > 30 ? `\n- 그 밖에 ${files.length - 30}개` : '');
  return `[확인 필요] ${clean}\n\n**배포할 파일 ${files.length}개** (맥에서 직접 비교)\n${shown}\n\n[배포 지문: ${hash}]`;
}
export function cleanBody(text) {
  return text.replace(/^\[배포 요청\]\s*$/gm, '').replace(/\[배포 지문:[^\]]*\]/g, '').trim();
}
