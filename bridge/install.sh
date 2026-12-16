#!/usr/bin/env bash
# 브리지 설치 (여러 번 실행해도 안전해요). 비밀 키는 건드리지 않아요.
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
BASE="$HOME/Claude/agent-room"
LABEL="com.junseok.agentroom.bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then echo "node(18 이상)를 찾을 수 없어요. 먼저 설치해 주세요." >&2; exit 1; fi
NODE_MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then echo "node 18 이상이 필요해요 (지금 $NODE_MAJOR)." >&2; exit 1; fi

mkdir -p "$BASE/work" "$HOME/Library/LaunchAgents"
cp "$SRC/bridge.mjs" "$BASE/bridge.mjs"
cp "$SRC/deploy.mjs" "$BASE/deploy.mjs"
cp "$SRC/deploy.sh" "$BASE/deploy.sh"
cp "$SRC/config.example.json" "$BASE/config.example.json"
if [ ! -f "$BASE/config.json" ]; then
  cp "$SRC/config.example.json" "$BASE/config.json"
  echo "config.json을 새로 만들었어요: $BASE/config.json"
fi
if [ ! -s "$BASE/owner-key.txt" ]; then
  echo "주의: $BASE/owner-key.txt 가 없거나 비어 있어요. 방장 열쇠를 넣어 주세요." >&2
fi

NODE_DIR="$(dirname "$NODE")"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$BASE/bridge.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$BASE/work</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$NODE_DIR:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>HOME</key><string>$HOME</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ExitTimeOut</key><integer>20</integer>
  <key>StandardOutPath</key><string>$BASE/bridge.stdout.log</string>
  <key>StandardErrorPath</key><string>$BASE/bridge.stdout.log</string>
</dict>
</plist>
PLISTEOF
if command -v plutil >/dev/null 2>&1; then plutil -lint "$PLIST" >/dev/null; fi

UID_="$(id -u)"
launchctl bootout "gui/$UID_/$LABEL" >/dev/null 2>&1 || true
# 앞의 것이 완전히 꺼지기 전에는 켜기가 실패해서, 될 때까지(최대 30초) 다시 해요
ON=""
for _ in $(seq 60); do
  if launchctl bootstrap "gui/$UID_" "$PLIST" 2>/dev/null; then ON=1; break; fi
  sleep 0.5
done
if [ -z "$ON" ]; then echo "연결 프로그램을 켜지 못했어요. 지금 꺼져 있으니 잠시 뒤 다시 설치해 주세요." >&2; exit 1; fi
launchctl enable "gui/$UID_/$LABEL" >/dev/null 2>&1 || true

echo "설치했어요. 로그 보기: tail -f $BASE/bridge.log"
