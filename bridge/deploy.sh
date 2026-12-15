#!/usr/bin/env bash
# 방장이 방에서 승인한 코드만 배포해요. 다리가 부름: deploy.sh <승인된 코드 사본> <원본 저장소>
# 시험 → 백업 → 서버 → 화면 순서. 중간에 실패하면 이전 상태로 되돌려요.
# "배포:"로 시작하는 줄만 방에 올라가요.
set -Eeuo pipefail

SRC="$1"
REPO="$2"
REF="cwyvuiwfrkelnmpmynzk"
URL="https://$REF.supabase.co/functions/v1/agent-room"

say() { echo "배포: $*"; }
stop() { say "$* 아무것도 바꾸지 않았어요."; exit 1; }
server() { supabase functions deploy agent-room --project-ref "$REF" --no-verify-jwt --use-api; }

for c in git node supabase curl; do command -v "$c" >/dev/null || stop "맥에 $c 명령이 없어요."; done
cd "$REPO"
[ "$(git rev-parse --show-toplevel)" = "$(pwd -P)" ] || stop "원본 폴더가 git 저장소의 맨 위가 아니에요."
[ -z "$(git status --porcelain)" ] || stop "원본에 저장하지 않은 변경이 있어요."

for f in "$SRC"/supabase/migrations/*; do
  [ -e "$f" ] || continue
  cmp -s "$f" "$REPO/supabase/migrations/$(basename "$f")" || stop "데이터베이스 변경이 있어 맥에서 직접 해야 해요."
done

(cd "$SRC" && node --test tests/room.test.mjs) || stop "시험을 통과하지 못했어요."
say "시험 통과"

BEFORE="$(git rev-parse HEAD)"
TAG="backup-$(date +%Y%m%d-%H%M%S)"
git tag "$TAG"
say "백업 $TAG"

TOUCHED=0
undo() {
  trap - ERR TERM INT
  set +e
  git reset --hard "$BEFORE"
  if [ "$TOUCHED" = 1 ] && ! server; then
    say "실패했고 서버를 되돌리지 못했어요. 맥에서 확인해 주세요."
    exit 1
  fi
  say "실패해서 이전 상태로 되돌렸어요. 자세한 내용은 맥의 deploy.log에 있어요."
  exit 1
}
trap undo ERR TERM INT

cp -R "$SRC/." "$REPO/"
git add -A
if git diff --cached --quiet; then
  trap - ERR TERM INT
  stop "원본과 달라진 게 없어요."
fi
git commit -m "방에서 승인한 배포"

TOUCHED=1
server
curl -fsS --max-time 20 "$URL" | grep -q "agent-room"
say "서버 배포 완료"

git push origin HEAD
trap - ERR TERM INT
say "화면 올림. 1~2분 뒤 새로고침하면 보여요."
if ! git diff --quiet "$BEFORE" HEAD -- bridge; then
  say "맥 다리 변경은 저장만 했어요. 적용하려면 맥에서 bridge/install.sh를 실행해 주세요."
fi
