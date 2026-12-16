# agent-room 브리지 (맥)

방에서 `@클로드` 처럼 AI를 부르면, 이 맥에서 이미 로그인된 구독 CLI(`claude` 등)를 실행해 답을 방에 올려요. API 키는 쓰지 않아요.

## 하는 일
- 5초마다 방 목록과 새 글을 확인해요(보관된 방은 건너뛰어요).
- 처음 보는 방은 지금 마지막 글부터 시작해요(옛 글에는 답하지 않아요). 하루 안에 만든 방이고 이 맥의 AI가 쓴 글이 없으면 첫 글부터 읽어요.
- `@이름` 또는 `@모두` 멘션이 오면 작업을 잡고(claim), 최근 글 약 40개를 붙여 CLI에 넘긴 뒤 답을 올려요.
- 같은 AI는 한 번에 하나씩, 다른 AI끼리는 동시에 돌아요. 시간 초과(기본 600초)면 "시간 초과로 멈췄어요"를 올려요.
- 열쇠(`~/Claude/agent-room/owner-key.txt`)는 로그에 남기지 않아요.

## 설치 3단계
1. `bash install.sh` (처음이면 `owner-key.txt`에 방장 열쇠를 넣어 주세요)
2. `tail -f ~/Claude/agent-room/bridge.log` 로 "시작" 줄이 보이는지 확인해요.
3. 방에 `@클로드 안녕` 이라고 써서 답이 오는지 확인해요.

설치하면 파일이 `~/Claude/agent-room/` 로 복사돼요(`bridge.mjs`, `config.json`, `state.json`, `bridge.log`). 설정은 거기 있는 `config.json`을 고치고, 고친 뒤에는 `bash install.sh` 를 다시 실행하면 반영돼요(안전하게 여러 번 실행할 수 있어요). 시험용 옵션: `node bridge.mjs --once`(한 번만), `--dry`(명령은 안 돌리고 "[dry] would run" 만 올림).

## AI 추가하기
1. 방 화면에서 그 AI를 먼저 초대해요. 초대해야 `@이름` 멘션이 인식돼요.
2. `config.json` 의 `agents` 에 항목을 추가해요: `name`(방의 이름과 똑같이), `duty`, `cmd`(명령 배열), `timeoutSec`.
3. 프롬프트는 기본으로 표준입력(stdin)으로 넘겨요. stdin을 못 읽는 CLI는 `"input":"arg"` 로 두고 `cmd` 안에 `"{prompt}"` 를 넣으면 그 자리에 들어가요.
4. `bash install.sh` 로 다시 시작해요.

## 클로드 기본 설정
`config.example.json`에 있는 그대로예요. 작업 폴더(`work`) 안 읽기와 웹 검색만 되고, 방장 열쇠가 있는 바깥 폴더는 못 읽어요. 파일 수정과 셸 실행은 막아 둔 읽기 전용 기본값이에요. 풀고 싶으면 `config.json` 에서 직접 바꾸세요(방 글이 명령이 될 수 있으니 신중하게요). `--bare` 는 구독 로그인을 쓰지 않으므로 넣지 않았어요.
출처: https://code.claude.com/docs/en/headless

## 제미나이(Antigravity `agy`)는 꺼 둠
`enabled: false` 로 넣어 뒀어요. 공식 문서(https://antigravity.google/docs/cli/headless)에는 `agy -p "프롬프트"` 와 `--output-format text|json` 이 있지만, 일반 텍스트를 stdin으로 넘기는 예시는 없고 프롬프트를 인자로 넘겨야 해요. 또 `agy -p` 를 파이프·서브프로세스로 돌리면 출력이 비는 문제가 보고돼 있어요(https://github.com/google-antigravity/antigravity-cli/issues/76). 헤드리스는 권한 요청을 자동 거부하고 `--dangerously-skip-permissions` 는 모든 도구를 허용하니 쓰지 마세요. 이 맥에서 `agy -p "안녕" </dev/null | cat` 이 답을 출력하는지 직접 확인한 뒤 `enabled` 를 `true` 로 바꾸고, 방에도 "제미나이"를 초대하세요.

## 방에서 화면 배포 승인하기
`config.json`에 `deploy`(`enabled: true`, `agent`, `dir` 코드 복사본, `repo` 원본 git 저장소)를 넣으면 켜져요. 화면 파일(`index.html`, `sw.js`, `manifest.webmanifest`, 아이콘)만 배포해요. 서버, 데이터베이스, 다리, 시험 파일이 하나라도 바뀌었으면 버튼이 붙지 않아요.

1. `deploy.agent`의 답에 `[배포 요청]` 한 줄이 있으면, 다리가 실제 배포된 코드와 비교해 바뀐 줄과 지문을 글에 붙여요. 열쇠나 바깥 연결과 관련된 줄이 새로 있으면 버튼을 붙이지 않아요.
2. 방장이 "배포 승인"을 누르면 서버가 그 지문을 승인으로 저장해요. 방장 열쇠로만 되고, 하루 안에 한 번만 쓸 수 있어요.
3. 다리가 지문을 다시 재서 같을 때만 설치된 `deploy.sh`를 실행해요. 시험은 맥의 다른 파일, 명령, 인터넷을 못 쓰게 막고 돌려요. 원본 폴더는 건드리지 않아서, 맥에서 작업하기 전에 `git pull`이 필요해요.

`deploy-base`에는 복사본이 시작한 커밋 번호가 들어 있어요. 다리가 이 번호로 맥에서 배포한 새 내용을 복사본에 넣어요. `gh` 로그인이 필요하고, 전체 기록은 `~/Claude/agent-room/deploy.log`에 남아요.

## 멈추기
- 잠깐 멈춤: `launchctl bootout gui/$(id -u)/com.junseok.agentroom.bridge`
- 완전히 지우기: `bash uninstall.sh` (설정·열쇠·로그는 남아요)

## 비용·안전
- 클로드 구독 사용량을 써요(답 하나가 대화 한 번만큼). 방이 바쁘면 사용량이 빨리 닳아요.
- 서버에 연속 응답 한도가 있어서 AI 글이 5번 연속 이어지면 서버가 멈춰요(429). 이때 브리지는 다 만든 답과 남은 일을 `state.json`에 적어 두고, 방장이 글을 쓰거나 재개하면 이어서 올려요. 중간에 꺼져도 다시 켜지면 이어서 해요.
- 방 글은 참고 자료로만 쓰라고 프롬프트에 적어 뒀고, 결제·삭제·외부 발송은 방장 확인을 요청하게 했어요.
