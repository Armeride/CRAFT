# 개발 환경과 검증 절차

Windows x64 네이티브 환경에서 PowerShell과 Git for Windows를 사용한다. 앱을 실행하기만 할 때는 [설치 안내](LOCAL_RELEASE.md)를 따른다. 개발용 검사와 원격 작업의 기준은 [AGENTS.md](../AGENTS.md)다. 품질 도구 README에 남은 이전 실행 환경과 봇 계정 절차는 폐기했다.

## 새 checkout 준비

저장소 루트의 드라이브 문자를 대문자로 맞춘다. [Node 버전](../.node-version)과 [프로젝트](../package.json) 및 [검사 도구](../tools/quality/package.json)의 engines는 Node **24.21.0**, npm **11.19.0**으로 고정돼 있다. 버전이 다르면 해당 셸에서 맞는 런타임을 선택한다. PowerShell 실행 정책으로 npm 스크립트가 차단되면 `npm.cmd`를 사용한다.

~~~powershell
git status --short --branch
git log -1 --oneline
node --version
npm.cmd --version
npm.cmd ci
uv tool install semgrep==1.185.0
semgrep --version
npm.cmd run quality:setup
~~~

- Semgrep이 이미 지정 버전이면 설치를 생략한다. `tools/quality/node_modules`가 없을 때 setup을 실행한다. 별도 검사 의존성, SHA-256을 확인한 Windows용 gitleaks·osv-scanner, 로컬 Git 훅이 설치된다.
- `npm ci`는 루트 lockfile을 사용한다. 네이티브 모듈은 OS·아키텍처·Node ABI가 달라지면 다시 설치한다. `better-sqlite3`는 색인 worker에서 사용한다.
- TypeScript, React/Vite, Fastify, Vitest, Playwright 및 SDK의 버전은 루트 manifest와 lockfile에서 확인한다. 외부 실행기는 [AI 실행 안내](AGENT_WORKFLOW.md)에 따라 선택적으로 준비한다.

## 검사와 실행

| 시점 | 명령 | 확인 사항 |
|---|---|---|
| 코드 수정 후 | `npm run check:fast` | 타입 검사와 변경 파일 ESLint |
| 커밋·완료 보고 전 | `npm run check` | 스키마 생성물 일치, 타입, 서버·UI 빌드, 전체 린트·타입 커버리지·미사용 코드·의존 구조·번들 크기, Vitest |
| 커밋·완료 보고 전 | `npm run check:security` | Semgrep, 두 lockfile의 OSV 검사, Git 이력 gitleaks. 규칙과 취약점 조회에 네트워크가 필요하다. |
| 화면 회귀 | `npm run test:ui` | 설치된 Chrome을 사용하는 별도 Playwright 시험 |
| 예시 프로젝트 | `npm run ui:preview` | 빌드 후 로컬 예시 서버 실행. [화면 안내](UI_PREVIEW.md) |
| 일반 실행 | `npm run build`, `npm run ui:build`, `npm start` | 예시 없이 로컬 앱 시작 |

`npm run schema:types`는 schema에서 타입을 재생성하고 `npm run schema:check`는 차이만 확인한다. 단독 `npm test` 실행 전에는 worker와 별도 프로세스가 사용할 `dist`를 빌드한다. [Git 작업](WORKSPACES.md), [색인](INDEXING.md), [형식 변환](MIGRATIONS.md)의 CLI도 빌드 결과를 사용한다.

## 로컬 자료와 검증 경계

[파일 캐시 회귀 시험](../packages/project-fs/src/files.test.ts)은 캐시한 경로를 파일 심볼릭 링크로 바꾼다. Windows에서 링크 생성이 `EPERM`으로 거부되는 경우에만 같은 경로에 디렉터리 정션을 만든다. 두 경우 모두 해당 경로를 `PATH_SYMLINK`로 거부해야 한다. 이 시험을 위해 시스템 권한을 바꾸지 않는다.

자동 시험용 임시 Git 저장소와 사용자의 프로젝트를 구별한다. `node_modules`와 `dist`는 다시 만들 수 있다. `.tmp/ui-preview`에는 저장한 작업과 운영 자료가 있을 수 있다. 정리할 때는 이번 실행이 만든 경로와 포함된 worktree를 확인한다.

실제 모델 호출, 원격 CI와 로컬 회귀는 결과를 따로 기록한다. [단계 9 인수](tasks/009-release-acceptance.md)와 [011 측정](tasks/011-measurements.md)의 과거 환경별 수치는 당시 조건에서 해석한다.
