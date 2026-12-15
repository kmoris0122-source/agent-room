#!/usr/bin/env bash
# 방장이 방에서 승인한 화면 파일만 배포해요. 다리가 부름:
#   deploy.sh <승인된 사본> <원본 저장소> <가지> <비교한 커밋> <파일...>
# 원본 폴더의 작업 중인 파일은 건드리지 않고, 임시 폴더에서 시험 → 커밋 → 올리기 → 실제 화면 확인을 해요.
# "배포:"로 시작하는 줄만 방에 올라가요.
set -euo pipefail

SRC="$1" REPO="$2" BRANCH="$3" COMMIT="$4"; shift 4
PAGES="${PAGES:-https://kmoris0122-source.github.io/agent-room}"
WAIT="${WAIT:-300}"

say() { echo "배포: $*"; }
stop() { say "$* 실제 화면은 바뀌지 않았어요."; exit 1; }

W="$(cd "$(mktemp -d)" && pwd -P)"
cleanup() { git -C "$REPO" worktree remove --force "$W/site" 2>/dev/null || true; rm -rf "$W"; }
trap cleanup EXIT
git -C "$REPO" worktree add --quiet --detach "$W/site" "$COMMIT" || stop "배포할 폴더를 만들지 못했어요."
for f in "$@"; do cp "$SRC/$f" "$W/site/$f"; done

# 시험 파일은 이미 배포된 것을 쓰고, AI가 고친 코드는 맥의 다른 파일·명령·인터넷을 못 쓰게 막고 돌림
mkdir "$W/t"
NODE="$(command -v node)"
BOX="(version 1)(allow default)(deny network*)(deny file-write* (subpath \"/\"))(allow file-write* (subpath \"$W/t\") (literal \"/dev/null\"))(deny file-read* (subpath \"/Users\"))(allow file-read* (subpath \"$W\"))"
(cd "$W/site" && perl -e 'alarm 60; exec @ARGV or exit 1' /usr/bin/env -i TMPDIR="$W/t" /usr/bin/sandbox-exec -p "$BOX" \
  "$NODE" --permission --allow-fs-read="$W" --allow-fs-write="$W/t" tests/room.test.mjs) || stop "자동 시험을 통과하지 못했어요."
say "자동 시험 통과"

cd "$W/site"
git add -- "$@"
git commit --quiet -m "방에서 승인한 화면 배포" || stop "저장하지 못했어요."
# 맥 기본 git 로그인은 이 저장소에 쓰기 권한이 없어 gh 로그인을 씀. 그사이 다른 배포가 있었으면 거부됨
git -c credential.helper= -c credential.helper='!gh auth git-credential' push --quiet origin "HEAD:$BRANCH" || stop "올리지 못했어요."
say "올림 (되돌릴 때 쓸 이전 번호 ${COMMIT:0:7})"

END=$((SECONDS + WAIT))
while :; do
  ok=1
  for f in "$@"; do curl -fsS --max-time 15 "$PAGES/$f?t=$RANDOM$SECONDS" -o "$W/live" && cmp -s "$W/live" "$f" || { ok=0; break; }; done
  [ "$ok" = 1 ] && { say "실제 화면 확인함. 새로고침하면 보여요."; exit 0; }
  [ "$SECONDS" -lt "$END" ] || break
  sleep 5
done
say "올렸지만 실제 화면이 바뀐 건 아직 확인하지 못했어요. 잠시 뒤 새로고침해 보세요."
