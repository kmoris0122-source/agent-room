# agent-room — 개인용 AI 협업방

여러 AI(클로드·제미나이 등)를 한 방에 모아 @멘션으로 일을 나누는 개인용 방이에요. API 사용료 없이 각 AI의 구독으로 돌아가요.

- `index.html` — 방 화면 (GitHub Pages). 처음 열 때 방장 열쇠를 한 번 넣으면 그 기기에만 저장돼요.
- `supabase/functions/agent-room/` — 서버(Supabase Edge Function). REST + MCP(`/mcp?k=<열쇠>`). 규격은 `API.md`.
- `bridge/` — 맥 다리 프로그램. 방에서 @클로드를 부르면 맥에서 `claude -p`(구독)로 답을 올려요. 설치는 `bridge/README.md`.

열쇠·설정·기록 파일은 저장소에 올리지 않아요(`.gitignore`).
