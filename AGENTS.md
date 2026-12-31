# 공용 작업 규칙 (Claude Code · opencode)

두 에이전트가 이 저장소에서 같이 일할 때 보는 파일이에요. Claude Code는 `CLAUDE.md`의 `@AGENTS.md`로,
opencode는 이 파일을 직접 읽고 `opencode.json`의 `instructions`로 `CLAUDE.md`까지 읽어요.

## 저장소 구조

| 소스 | 앱 | 빌드 결과 (GitHub Pages) | 빌드 |
| --- | --- | --- | --- |
| `webapp/` | 시약선 노트 (`hcg-app/`) | `docs/` 바로 아래 파일 | `python3 webapp/build_pwa.py` |
| `apt/` | 우리 단지 거래 추적 (`apt-app/`) | `docs/apt/` | `python3 apt/build.py` |
| `fridge/` | 냉장고 셰프 (`fridge-app/`) | `docs/fridge/` | `python3 fridge/build.py` |
| `matjip/` | 노포 지도 (`android-app/`) | `docs/matjip/` | `python3 matjip/build.py` |
| `mom/` | 예비맘 혜택 지도 (`mom-app/`) | `docs/mom/` | `python3 mom/build.py` |

- `docs/`는 빌드 결과라서 직접 고치지 않고 소스를 고쳐요.
- `apt/`, `fridge/`, `matjip/`, `mom/`의 데이터와 `docs/`는 GitHub Actions도 커밋해요. 작업 전과 push 전에 `git fetch`로 확인해요.
- `apt/tracker.js`를 고치면 `node --test apt/tests/tracker.test.mjs`를 돌려요.
- 공개 저장소예요. API 키나 개인 정보, 네이버 부동산 매물 데이터는 커밋하지 않아요.

## 같이 일하는 방법

- 브랜치를 나눠요: Claude Code는 `claude/<주제>`, opencode는 `opencode/<주제>`. 상대 브랜치에는 사용자가 시킬 때만 push해요.
- 같은 컴퓨터에서 동시에 일하면 작업 폴더도 나눠요: `git worktree add ../YoSebChoi-opencode -b opencode/<주제>`.
- 한 앱(위 표의 한 줄)은 한 번에 한 에이전트만 고쳐요.
- 넘길 때는 커밋하고 push한 뒤, 마지막 커밋 메시지에 한 일, 확인한 방법, 남은 일을 적어요.
- 받을 때는 `git fetch` 후 `git log origin/main..origin/<브랜치>`와 `git diff origin/main...origin/<브랜치>`부터 읽어요.
- 모르는 변경이 작업 폴더에 있으면 상대의 작업일 수 있으니 되돌리거나 덮어쓰지 않아요.
- force push, `main`에 직접 push, PR 만들기는 사용자가 시킬 때만 해요.

## opencode에서 다른 점

- 스킬은 `.claude/skills/`를 그대로 같이 써요. 복사하지 않아요.
- `.claude/settings.json`의 훅과 `.claude/commands/`, `.claude/agents/`(GSD)는 Claude Code 전용이에요.
- MCP 서버는 Claude Code가 `.mcp.json`, opencode가 `opencode.json`을 읽어요. 하나를 바꾸면 다른 쪽도 맞춰요.
