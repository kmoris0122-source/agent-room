// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const pure = read('../index.html').match(/\/\* pure:start[^\n]*\n([\s\S]*?)\/\* pure:end \*\//)[1];
const { pendingAsks, activeClaims } = new Function(pure + 'return { pendingAsks, activeClaims };')();
const ASK = new Function('return ' + read('../supabase/functions/agent-room/index.ts').match(/^const ASK = (.*);$/m)[1])();
const claimedBy = new Function(stripTypeScriptTypes(read('../supabase/functions/agent-room/index.ts').match(/^function claimedBy[\s\S]*?^}/m)[0]) + 'return claimedBy;')();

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
test('맡기: 부른 AI는 저마다, 부르지 않은 AI는 빈 글만', () => {
  assert.equal(claimedBy(['피클'], ['모두'], '클로드'), undefined);
  assert.equal(claimedBy(['피클', '클로드'], ['모두'], '제미나이'), undefined);
  assert.equal(claimedBy(['클로드'], ['클로드', '제미나이'], '제미나이'), undefined);
  assert.equal(claimedBy(['클로드'], ['모두'], '클로드'), '클로드');
  assert.equal(claimedBy(['클로드'], ['클로드'], '제미나이'), '클로드');
  assert.equal(claimedBy([], [], '제미나이'), undefined);
});
