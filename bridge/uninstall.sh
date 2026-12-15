#!/usr/bin/env bash
# 브리지를 멈추고 자동 실행을 지워요. 설정·열쇠·로그는 그대로 둬요.
set -u
LABEL="com.junseok.agentroom.bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
rm -f "$PLIST"
echo "브리지를 멈추고 자동 실행을 지웠어요. (~/Claude/agent-room 안의 파일은 그대로예요)"
