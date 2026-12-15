// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedFiles, fingerprint, requestBody, snapshot, wantsDeploy } from '../bridge/deploy.mjs';
import { stripTypeScriptTypes } from 'node:module';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const pure = read('../index.html').match(/\/\* pure:start[^\n]*\n([\s\S]*?)\/\* pure:end \*\//)[1];
const { pendingAsks, activeClaims, boardRows } = new Function(pure + 'return { pendingAsks, activeClaims, boardRows };')();
const ASK = new Function('return ' + read('../supabase/functions/agent-room/index.ts').match(/^const ASK = (.*);$/m)[1])();
const claimedBy = new Function(stripTypeScriptTypes(read('../supabase/functions/agent-room/index.ts').match(/^function claimedBy[\s\S]*?^}/m)[0]) + 'return claimedBy;')();

const leadFor = new Function(stripTypeScriptTypes(read('../supabase/functions/agent-room/index.ts').match(/^function leadFor[\s\S]*?^}/m)[0]) + 'return leadFor;')();

const DEPLOY = new Function('return ' + read('../supabase/functions/agent-room/index.ts').match(/^const DEPLOY = (.*);$/m)[1])();
const liveDeploy = new Function(stripTypeScriptTypes(read('../supabase/functions/agent-room/index.ts').match(/^function liveDeploy[\s\S]*?^}/m)[0]) + 'return liveDeploy;')();

const ai = (seq, body, ask = false, author = '클로드') => ({ seq, author, body, ask, kind: 'msg', is_owner: false });
const me = (seq, body) => ({ seq, author: '방장', body, kind: 'msg', is_owner: true });
const claim = (seq, author, body, min = 0) => ({ seq, author, body, kind: 'claim', created_at: new Date(min * 60000).toISOString() });
const seqs = a => a.map(m => m.seq);

test('확인 필요 글 알아보기', () => {
  for (const s of ['[확인 필요] 배포할까요?', '결론\n**방장님이 해 주실 것**\n1. 승인', '**방장님 확인 사항**', '확인이 필요해요. #3에 대한 답이에요.']) assert.ok(ASK.test(s), s);
  for (const s of ['다 했어요.', '2. **"방장님 확인 필요" 강조**', '배지는 `[확인 필요]`로', '방장님 확인 필요 없음']) assert.ok(!ASK.test(s), s);
});
test('대기 목록: 바로 다음 방장 글이나 #번호로만 풀림', () => {
  assert.deepEqual(seqs(pendingAsks([ai(1, 'q', true), claim(2, '피클', '#1 맡음'), me(3, '승인')])), []);
  assert.deepEqual(seqs(pendingAsks([ai(1, 'q', true), ai(2, 'x'), me(3, '다른 질문')])), [1]);
  assert.deepEqual(seqs(pendingAsks([ai(1, 'q', true), ai(2, 'x'), me(3, '#12 좋아요')])), [1]);
  assert.deepEqual(seqs(pendingAsks([ai(1, 'q', true), ai(2, 'x'), me(3, '#1 좋아요')])), []);
  assert.deepEqual(seqs(pendingAsks([ai(1, 'q', true), ai(2, 'q2', true), me(3, '#1 승인할게요.')])), [2]);
});
test('진행 중: 답이 오거나 오래되면 사라짐', () => {
  const refs = (l, min = 1) => activeClaims(l, min * 60000).map(c => c.ref);
  assert.deepEqual(refs([claim(2, '클로드', '#1 맡음: 답하는 중')]), [1]);
  assert.deepEqual(refs([claim(2, '클로드', '#1 맡음: 답하는 중'), ai(3, '끝')]), []);
  assert.deepEqual(refs([claim(2, '클로드', '#1 맡음: 답하는 중')], 16), []);
  const mail = [claim(2, '피클', '#1 맡음: 우편함 이슈 #3'), claim(4, '피클', '#3 맡음: 우편함 이슈 #4')];
  assert.deepEqual(refs([...mail, ai(5, '#1에 대한 답이에요.', false, '피클')], 60), [3]);
});
test('태그 없는 방장 글은 총괄에게', () => {
  const agents = [{ name: '제미나이', duty: '리서치' }, { name: '클로드', duty: '총괄 팀장' }, { name: '폰', duty: null }];
  assert.equal(leadFor('이거 해 줘', agents), '클로드');
  assert.equal(leadFor('#43 확인했어요.', agents), undefined);
  assert.equal(leadFor('이거 해 줘', agents.slice(0, 1)), undefined);
});
test('AI별 현황', () => {
  const agents = ['클로드', '제미나이', '피클'].map(name => ({ name }));
  const rows = boardRows([ai(1, '정할 것', true, '제미나이'), claim(2, '클로드', '#1 맡음: 답하는 중'), claim(3, '피클', '#1 맡음: 우편함 이슈 #3')], agents, 60000);
  assert.deepEqual(rows.map(r => r.state), ['답하는 중', '확인 대기', '우편함 대기']);
  assert.deepEqual(boardRows([], agents, 0).map(r => r.state), ['쉬는 중', '쉬는 중', '쉬는 중']);
});
test('배포 요청: 다리가 잰 지문만 남고 확인 필요로 올라감', () => {
  const hash = 'a'.repeat(64), fake = 'b'.repeat(64);
  const text = `고쳤어요.\n[배포 요청]\n[배포 지문: ${fake}]`;
  assert.ok(wantsDeploy(text)); assert.ok(!wantsDeploy('`[배포 요청]`을 쓰면 돼요'));
  const body = requestBody(text, hash, ['index.html']);
  assert.equal(DEPLOY.exec(body)[1], hash); assert.ok(!body.includes(fake)); assert.ok(ASK.test(body));
  assert.equal(leadFor('#80 배포를 승인했어요.', [{ name: '클로드', duty: '총괄' }]), undefined);
});
test('배포 승인: 30분 안에 한 번만', () => {
  const v = (state, at) => JSON.stringify({ seq: 1, hash: 'a', state, at });
  assert.equal(liveDeploy(v('approved', 0), 1000).seq, 1);
  assert.equal(liveDeploy(v('approved', 0), 1800000), null);
  assert.equal(liveDeploy(v('taken', 0), 1000), null);
  assert.equal(liveDeploy('', 0), null);
});
test('코드 지문: 사본은 같고, 고치면 달라짐', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'room-test-')), a = path.join(tmp, 'a'), b = path.join(tmp, 'b');
  try {
    fs.mkdirSync(path.join(a, 'sub'), { recursive: true }); fs.mkdirSync(b);
    fs.writeFileSync(path.join(a, 'sub', 'x.txt'), '1');
    snapshot(a, b);
    assert.equal(fingerprint(a), fingerprint(b)); assert.deepEqual(changedFiles(a, b), []);
    fs.writeFileSync(path.join(a, 'sub', 'x.txt'), '2');
    assert.notEqual(fingerprint(a), fingerprint(b)); assert.deepEqual(changedFiles(a, b), ['sub/x.txt']);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('맡기: 부른 AI는 저마다, 부르지 않은 AI는 빈 글만', () => {
  assert.equal(claimedBy(['피클'], ['모두'], '클로드'), undefined);
  assert.equal(claimedBy(['피클', '클로드'], ['모두'], '제미나이'), undefined);
  assert.equal(claimedBy(['클로드'], ['클로드', '제미나이'], '제미나이'), undefined);
  assert.equal(claimedBy(['클로드'], ['모두'], '클로드'), '클로드');
  assert.equal(claimedBy(['클로드'], ['클로드'], '제미나이'), '클로드');
  assert.equal(claimedBy([], [], '제미나이'), undefined);
});
