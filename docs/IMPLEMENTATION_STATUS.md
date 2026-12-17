# 구현 상태

## 2026-12-17 · GreatVoyage 전환 로드맵 확정

- GreatVoyage `28f4d3a`의 GitHub 트리와 Markdown 68개를 읽기 전용으로 대조했다. CRAFT는 원격 main `3c50b16`과 로컬 `codex/agent-metrics`의 012~014를 구별했다. [전환 로드맵](GREATVOYAGE_ROADMAP.md)에 단계별 통과 기준과 대표 사례 3건을 기록했다.
- 다음 작업은 [015A 첫 응답 축약과 전송량 계측](tasks/015a-brief-context.md)이다. 이번 작업은 문서에 한정했다. 구현, 실제 모델 비교, 원문 이관과 정본 변경은 진행하지 않았다.
- Windows 로컬 CRAFT에서 `npm run check`(31개 파일 241건), `npm run check:security`, `git diff --check` 통과. 문서의 로컬 경로와 GreatVoyage 고정 커밋 인용 위치를 확인했다. GreatVoyage 검사 코드는 실행하지 않고 규칙을 대조해 독립 집계했다.

## 2026-12-14 · 작업 014 MCP 일괄 조회·초안 제안

- 원격 main `3c50b16` 기준 로컬 `codex/agent-metrics` 브랜치에서 013에 이어 작업했다. Windows Node 24.21.0, npm 11.19.0. [도구 계약·예제·성능 비교](tasks/014-agent-batches.md).
- 작가 모드에서 `entity.getMany`와 `changes.proposeBatch`를 제공한다. 한 스냅샷의 순서 있는 조회, 임시 키로 연결된 초안, 요청 단위 검증·저장, 항목 오류 위치와 재시도를 지원한다. 원본 연결 시 같은 부모의 대안만 만들며 기존 검토·통합 절차를 유지한다.
- `npm run check:fast`, `npm run check`(31파일 241건), `npm run check:security` 통과. `npm run lint:prune`으로 apps/server/agents.ts의 미사용 예외 1건을 줄였다. 모델 없는 설정집 실험은 개별·일괄 모두 통합까지 통과했다. 6건에서 에이전트 시간은 60.619초에서 24.862초로 줄고 최대 상주 메모리는 801MiB에서 1,355MiB로 늘었다.
- 실모델과 Chrome E2E, 원격 CI는 014에서 실행하지 않았다. 변경은 로컬 작업 트리에 보존했다. 다음 단계는 015 목적별 컨텍스트 구성이다.

## 2026-12-14 · 작업 013 조회 스냅샷 재사용

- `codex/agent-metrics`에서 012에 이어 작업했다. 원격 main은 `3c50b16`이다. Windows Node 24.21.0, npm 11.19.0에서 [013 구현·측정 기록](tasks/013-agent-snapshot-reuse.md)의 비교를 진행했다.
- 고정 커밋 파일 재사용과 조회 근거·초안의 중복 캡처 제거를 적용했다. 100요소 모의 작업에서 p95는 working 문맥 815ms, working 단건 820ms, basis 단건 351ms였다. 1천 요소 일반 색인의 exact 200ms와 증분 점검 1초 목표는 미달했다.
- `npm run check:fast`, `npm run check`(31파일 239건), `npm run check:security`, `node dist/tools/agent-read-scale.js`, `npm run bench:index` 통과. 기존 단언·조건 제거에 따라 `npm run lint:prune`으로 미사용 억제 4건만 줄였다. 실제 공급자, UI E2E와 원격 CI는 013에서 실행하지 않았다.
- 변경은 로컬 작업 트리에 보존했다. 다음 단계는 014 일괄 조회·제안이며, 일반 색인의 외부 편집 감지 비용은 별도 후속 과제다.

## 2026-12-14 · 작업 012 AI 실행 계측

- GitHub main `3c50b16`에서 만든 로컬 `codex/agent-metrics` 브랜치. Windows, Node 24.21.0, npm 11.19.0. 사용자 요청으로 WSL을 사용하지 않았다. 아래 2026-11-24 기록은 이전 단계의 인수 내역이다.
- [로드맵과 측정 기준](tasks/012-agent-metrics.md) 중 012만 구현했다. `packages/agent-core/src/service.ts`와 `metrics.ts`에서 실행별 누계와 호출별 시간을 기록하고 `apps/web/src/AgentPanel.tsx`에서 종료 상태와 함께 ko/en으로 표시한다. 프로젝트 스키마 변경은 없다.
- `npm ci`로 누락된 앱 의존성을 복원했다. 기존 OSV 경고 때문에 앱 전이 의존성을 갱신하고 사용자 승인 범위에서 `tools/quality/package.json`과 잠금 파일만 변경했다. 도구의 cross-spawn은 7.1.2이며 10.x에 수정판이 없는 minimatch는 11.0.10으로 고정했다. 상위 패키지가 수정판을 지원하면 override를 재검토한다. 보안 규칙과 기존 예외는 변경하지 않았다. OSV가 기존 GHSA-g3hv-75wg-m249 예외를 미사용으로 보고한다.
- `npm run check:fast`, `npm run check`(Vitest 31파일 239개), `npm run check:security`, `npm run test:ui -- tests/ui/agents.spec.ts`(Chrome 2개) 통과. 도구 갱신 후 `node tools/quality/run.mjs check`도 다시 통과했다. 실제 공급자, 전체 UI 모음, 대규모 벤치마크와 원격 CI는 이번 검증에서 제외했다.
- 변경은 로컬 작업 트리에 보존했다. 다음 작업은 013을 시작할 때 같은 환경에서 반복 조회 기준을 먼저 측정하는 것이다.

## 2026-11-24 · 단계 9 인수 기록

갱신: 2026-11-24, Asia/Seoul. **단계 0~8 완료. 단계 9의 WSL2·Windows 로컬 인수 통과, Windows CI 미확인.** 최신 인수 근거와 남은 확인 항목은 [작업 009](tasks/009-release-acceptance.md)를 따른다. 새 UI 요구는 [별도 작업](tasks/README.md)으로 관리한다.

## 단계 9 — 통합·장애·성능·로컬 배포

- `e79ceb2`에서 만든 `codex/stage-9-acceptance`에서 작업했다. Git 공통 조상의 확인, 채택 선택 단위의 3-way, 조합에서 생긴 의미 충돌과 검토 안내, 원래 commit·diff에 결속된 승인을 구현했다. 등록 변환의 B/R 정규화는 실제 Git fixture로 검증했다. 현 제품 스키마는 core 1이며 지원하지 않는 3-way 변환은 보존 가능한 상태로 보류한다.
- `npm start`로 예시 없이 로컬 앱을 실행한다. 임시 Git 프로젝트에서 HTTP 등록과 정확 조회, Git bundle의 정본과 작업 참조 복원을 확인했다. 설치·업데이트·지원표·백업·복구는 [로컬 배포 안내](LOCAL_RELEASE.md)에 있다.
- 최종 WSL2 회귀에서 `npm run check:fast`, `npm run check`(Vitest 27파일 225개), `npm run check:security`, Chrome E2E 19개가 통과했다. [AT-01~68의 시나리오와 근거](tasks/009-release-acceptance.md#at-회귀-근거)를 기록했다.
- 2026-11-23 Windows x64에서 `3d8baa7`의 `npm ci`, `npm run check`(Vitest 27파일 225개), `npm run check:security`, Chrome E2E 19개가 통과했다. `npm start`로 실행한 앱에서 HTTP 200, 초기 화면, 로컬 Git 프로젝트 등록, 리비전 조회를 확인했다. 2026-11-24 GitHub Actions 조회에서 이 브랜치의 실행 기록은 없었다. [Windows 검증 기록](tasks/009-release-acceptance.md#windows-로컬-인수)
- 1,000요소/10,000리비전과 8,000참조에서 실제 worktree의 파일 검증을 포함해 측정했다. 목표와 비교한 결과와 재현 명령은 [작업 009의 성능 기록](tasks/009-release-acceptance.md#성능-재현)을 따른다.
- 두 실제 모델의 지원 근거는 사용자 승인 후 실행한 2026-11-18 기록이다. 단계 9의 WSL2·Windows 회귀는 로컬 테스트 실행기와 공급자 프로토콜 fixture를 사용했다.

## 기준과 범위 구분

- 목표: PROJECT_SPEC.md v1.4 전체, REVIEW_NOTES.md. [확정 요구·설계 기준·미결정](REQUIREMENTS.md)을 구분한다. FR 26개·AT 68개는 제품 전체 기준이며 아래 테스트 수와 다르다.
- 원격 main에 단계 0~8이 보존돼 있다. 단계 0·1은 3847002, 2는 6a83094, 3은 906e996, 추가 기획은 2220dc5, 단계 4는 1fe44d2, UI 초안 01은 2bbd8cf, 초안 02는 6391781, 초안 03은 50b5b6c, 단계 5 완료 구현은 96847f4다. origin은 https://github.com/Armeride/CRAFT.git이며 단계 5와 인계 문서는 fcc9635까지 원격 보존했다. 단계 6의 실제 실행기 검증은 08415d2, 단계 7은 7338b81, 단계 8은 74cc91a에 보존했다.
- 실행 기준: Windows x64, Node 24.21.0/npm 11.19.0과 exact lockfile. 전역 설정·소유권·인증을 변경하지 않는다.
- FR-021: 진단 code/messageKey/params와 fallback 문구를 분리했다. 단계 5 초안 01에서 ko/en catalog·언어 전환/선호·폼 상태 보존을 연결했다. 현재 구현한 웹 화면 인수는 작업 005에서 검증했으며 후속 화면도 같은 gate를 유지한다.
- FR-022: state_model@1 파일과 색인 위에 시점·개체·가정·조건 평가 결과와 비교를 구현했다. 평가 정책과 입력 digest를 결과에 기록한다. [상태 v1](STATE_MODEL_V1.md).
- 공개 core/narrative/game_design v1·core 생성 타입·기존 fixture/semantic model 1은 유지했다. 새 상태 확장과 fixture만 별도로 추가했다. 문서 v1.4도 제품 core v2가 아니다.

## 단계 8 — 시점·상태 평가와 소설·게임 조회

[작업 008](tasks/008-domain-queries.md)과 [ADR-018](adr/018-state-evaluation-and-scoped-perspective.md)의 계약으로 구현했다. 같은 스냅샷에서 장면/시간 경계, 조건과 개체, 명시 가정의 전후를 비교한다. 정본·계획·잠정·가정, 독자 공개 순서와 세계 시간, 기획 값과 빌드 관찰을 구별한다. 앱의 제한 관점 검색과 확정 Claude 프로필은 공개 자료로만 조회를 구성한다. [사용 안내와 실행 예시](DOMAIN_WORKFLOW.md).

검증: `npm run check`에서 스키마·타입·서버/웹 빌드와 Vitest 27파일 218개가 통과했다. Chrome 18개 시나리오를 검증했고, 모바일 수정 후 접근성·모바일·도메인 5개, 늦은 관점 응답 제어 추가 후 도메인 3개를 다시 통과했다. 로컬 미리보기의 확정 1장/5장 조회도 확인했다.

## 단계 7 — 재개·스킬·외부 MCP 완료

[작업 007](tasks/007-resume-skills-mcp.md)과 [ADR-017](adr/017-portable-continuation-and-managed-tools.md)에 범위와 검증을 보존한다. Git 체크포인트를 기준으로 기준 입력 차이·초안·결정·이전 실행 결과를 복원한다. 실행기 전환 때 보존 문맥과 선택한 스킬 사본으로 새 세션을 구성한다. 선택한 외부 MCP 도구는 사용자 승인, 요청 전 체크포인트, 작업 ID와 멱등 키, 외부 상태 조회를 거친다. 사용자 PNG 첨부는 원문 링크와 함께 복원·통합할 수 있다. [사용 안내](RESUME_AND_TOOLS.md).

검증: 생성 스키마·타입 검사·서버/웹 빌드와 Vitest 23파일 208개, Chrome E2E 기존 14개 및 재개·PNG 신규 1개가 통과했다. 공급자 전환과 외부 변경은 로컬 시험에서 확인했다. 실제 이미지 공급자 연결은 별도 후속 작업이다.

## 단계 6 — 실행기와 내부 MCP 완료

2026-11-18 같은 세션에서 이어가도록 지시받아 [작업 006](tasks/006-agent-runners.md)을 완료했다. [ADR-016](adr/016-isolated-agent-runners-and-internal-mcp.md), [사용·중단·검토 안내](AGENT_WORKFLOW.md)를 따른다. 확정 요구는 두 실행기·격리·웹 제어·같은 scope의 MCP이며 SDK/transport/운영 상태 저장은 설계 선택이다. 재문맥화·스킬·외부 MCP는 단계 7, 전체 상태 평가/POV는 8, 규모·타 OS/장애 전체 인수는 9다.

- agent-core: 공통 설치/capability/event, Codex App Server, native Claude+공식 SDK exact 0.3.327, 모델 없는 fake. 코드가 있는 한 패키지 안에서 공급자 모듈을 분리했다. 공개 core/schema/fixture는 변경하지 않았다.
- 시작 전 지시·checkpoint, execution OS lease, 버전·인증 분리, native/알려진 npm shim, stdio 구조화 프로토콜, 질문/승인 답변·중단과 프로세스 트리 종료, stale 요청 만료와 새 run 재시도. 공급자 session resume는 false다.
- 내부 MCP 7개는 서버 바인딩 token과 기존 ProjectIndex/ManualService/TaskService를 공유한다. basis/working·조회 query/snapshot/commit/digest를 추적하고 draft/select:false만 생성한다. 원본/기준/사용자 review를 자동 변경하지 않는다. 도구 밖 수정은 결과 검증 실패로 보존·격리하고 종료 미확인은 통합/cleanup을 막는다.
- UI의 명시 실행기/모델·경로 선택, 질문/승인/사용량·진행·중단·실시간 작업 문서와 기존 수동 review/통합 연결, ko/en·테마/입력 유지. 로컬 테스트 실행기는 질문·승인까지 모델 없이 제공한다.

설치 조사: Codex 0.169.0-alpha.11.1, Claude Code 2.1.294. 두 실행기의 로컬 auth status를 확인했으나 계정/토큰/이메일은 저장하지 않았다. Codex는 실제 native initialize/config/read와 read-only ephemeral thread/start까지 **모델 turn 없이** 확인했다. nullable MCP 설정을 TOML override에 그대로 전달하면 실패하는 것을 발견해 null 제거와 기존 MCP 비활성화를 적용했다. 설치 help/schema·SDK 타입과 공식 문서를 대조했다. 이후 사용자 명시 동의 후 두 공급자의 실제 모델 시험도 통과했다.

검증: 전체 npm run check — **21파일 206개 Vitest 통과(381.21초, 실제 호환 수정 후 최종 실행)**, 생성 스키마·core/web typecheck·서버/worker/Vite build 통과. 이후 checkpoint의 실제 공급자 종류 표시를 보강하고 typecheck/build와 agent/MCP 서비스 6개를 재검증했다. 표준 HTTP MCP와 두 공급자 protocol fixture, 실제 Windows 자식 프로세스 종료를 포함한다. Codex native가 이 앱 MCP의 context.build를 호출해 bound working scope를 읽는 것까지 모델 turn 없이 확인했다. **npm run test:ui — Chrome E2E 14개 전체 통과(6.5분)**. 실제 로컬 테스트 실행기의 질문→언어/테마 변경과 답변→승인→새 초안→사용자 검토/실제 통합, 대기 중 중단/보존→새 run, 기존 수동/복원/관리·검색/그래프·라이트/다크/390px·자동 WCAG A/AA 회귀를 검증했다. 검토 서버 http://127.0.0.1:4174를 기존 자료를 유지한 채 최신 빌드로 재시작하고 HTTP 200과 오류 로그 없음을 확인했다.

전체 회귀에서 취소 직후 terminal 보존과 별도 run 상태 쓰기가 경합하는 것을 발견해 취소는 execution 기록/abort로만 표시하도록 수정했다. 종료 미확인은 cancelled로 오인하지 않도록 별도 시험한다. AI 통합 E2E는 별도 Git 프로젝트에서 수행해 공용 예시를 변경하지 않는다. 외부 편집 모사 시험은 동시 자동 저장의 정상 WORKTREE_BUSY/BASE_CHANGED에 같은 UUID와 갱신한 snapshot으로 명시 재시도하며 다른 오류는 실패시킨다.

실제 모델 opt-in 결과: Codex 0.169.0-alpha.11.1, Claude Code 2.1.294/SDK 0.3.327 모두 context.build → changes.propose → project.validate → checkpoint를 완료했다. 각각 새 미채택 draft 1개, created_by agent, 원본 HEAD/tree·baseline 선택·기존 사용자 review 불변, 실제 공급자 hint와 조회 receipt를 재확인했다. [검증 증거](validation/phase6-provider-smoke-2026-11-18.json)는 계정/토큰/개인 경로 없이 보존했다. 초기 실패도 격리 작업에 보존했고 실제 프로젝트에는 통합하지 않았다. tools/agent-smoke.ts의 --confirm-model-use가 필요하며 기본 검사/CI는 모델을 호출하지 않는다.

실제 설치에서 Codex의 MCP readOnly/side-effect 힌트와 experimentalApi 선언, Claude의 초기화 전달 미지원(지시 전 SDK 종료), native MCP 도구 이름의 점→밑줄 정규화 차이를 발견했다. Claude는 argv에 환경 참조만 전달하고 token은 자식 환경에 둔다. 버전 숫자만으로 초기화 지원을 추정하지 않는다. 인수 없는 MCP의 생략/null을 정규화하고, 공급자/도구 오류 원문은 토큰을 가려 보존·표시한다. 최종 전체 schema/typecheck/build/Vite/206개 Vitest를 통과했다. 기존 Chrome E2E 14개 전체 통과 후, 실제 호환 수정의 지시/승인·초안/통합과 중단/오류 상세/새 run·라이트/다크 접근성 3개도 다시 통과했다(3.4분). 실행기 실제 시험 결과 및 미해결 범위를 기록하고 단계 6을 종료한다. 단계 7은 시작하지 않았다.

의존성 점검: npm audit --omit=dev는 0건이다. 전체 audit는 기존 개발 도구 체인의 high 6건(picomatch/fdir/tinyglobby와 Vite/Vitest/schema generator)을 보고한다. 자동 major 다운그레이드 제안은 적용하지 않았으며 도구 교체는 별도 검증 대상으로 남긴다. MCP client SDK 1.32.2는 단계 6에서 exact dev dependency로 추가했고 단계 7에서 런타임 의존성으로 옮겼다. 원격 push는 이번 작업에 포함하지 않는다.

## 단계 5 — 수동 작업 흐름 완료

2026-11-13 작업 005 완료. [사용법·복구·API 한도](MANUAL_WORKFLOW.md), [ADR-015](adr/015-manual-review-integration-and-events.md)를 따른다. UI 초안 03의 구조를 유지하고 실제 남은 기능을 연결했다. 외부 그래프 후보는 문서 기록만 유지하며 의존성/lockfile을 변경하지 않았다.

- ManualService/TaskService.edit: 불변 새 요소/revision, scope/reference/state 확장 편집, 사용자 review·baseline 생성/채택, 예상 snapshot·UUID receipt와 checkpoint 동시 보존. 참조만 바뀐 새 revision은 기존 본문/검토를 보존하고 재검토한다.
- 본문/속성 자동 저장·digest CAS·화면 전환 뒤 속성 저장 지속, locale/배치/재접속 복원, 충돌 시 양쪽 원문/백업·별도 run 분기와 백업 열람. 새 작업은 HEAD 또는 명시 선택 dirty snapshot이며 원래 index/파일은 보존한다.
- IntegrationService: 별도 candidate worktree·전체 실제 diff·source/target/diff/review token, 입력/HEAD/index/branch 재검증·원자 ref 검증/갱신, approved/release 사용자 검토 gate, 결과와 consumed_proposals 같은 commit. 적용 전/후 중단 guard·완료/원복, 외부 편집 보존, 중복/불명 결과의 자동 재실행 차단.
- 관리 REST/UI: 로컬/안전 transport clone·명시 문서 import와 별도 기준, Git exact checkpoint 새 run 복원, 제품 v1 migration 지원표/계획/no-op·committed attestation 보고서. 실제 제품 v2나 자동 migration 통합을 만들지 않았다.
- SSE: 인증된 프로젝트 scope, durable 단조 cursor/200개 replay·범위 초과 동기화, writer/실제 파일 watcher·재접속·heartbeat·느린 client 종료. query 검증을 대체하지 않는다. working/basis/source scope 비혼합과 stale 차단을 유지한다.

최종 검증: **npm run check — 18파일 192개 Vitest 통과(301.47초)**, 생성 타입·core/web typecheck·서버/worker/Vite build 통과. 이후 UI의 기준 복원/SSE/viewport 보강은 typecheck·graph/locale 7개 단위 검사와 최종 전체 E2E로 재검증했다. **npm run test:ui — 12개 Chrome E2E 통과(약 4분)**. 모델 없이 본문 자동 저장→새 approved revision→전파/사용자 review→실제 diff 승인·정본 통합→reload, 즉시 화면 이동/미완성 JSON 복원·언어 전환·작업별 baseline 복원/외부 변경 SSE 반영, CAS 충돌/두 원문 보존·새 run, 관리/migration/no-op·명시 checkpoint 복원, 기존 탐색/graph/settings·ko/en/라이트/다크/390px·WCAG A/AA 자동 검사 회귀를 검증했다. 서비스 검증은 참조만 변경 후 재검토, stale snapshot/target/source 변경·중복 UUID/token, 통합 파일 적용/commit 후 중단·복원·외부 편집 보존, HTTP 범위·선택 dirty 원본 보존, 실제 HTTP SSE·fs.watch/프로젝트 비혼합·cursor 재시작·다중 publisher를 포함한다.

추가 실행 검증: 빌드한 서버의 중단 상태 재시작→인증된 pending/restore API→정본 조회 회복 smoke 통과. native 환경 CLI는 Node v24.21.0/win32/x64. 공개 core/extension schema·생성 타입·기존 fixture·package/lockfile은 50b5b6c와 동일하다. 명세 FR 26/AT 68·기존 불변 조건/예시 의미는 유지한다.

첫 전체 회귀에서는 192개 중 migration 기존 파일 교체 1개가 Windows EPERM으로 실패했다. 실제 실패 경로의 단발 rename을 기존 제한된 renameWithRetry로 바꿨다. 대상 파일 삭제 없이 같은 atomic rename만 재시도하며 최종 전체 회귀에서 검증했다. 기존 UI의 명시 Save 전제 시험은 자동 저장 완료와 요청 보관의 session 갱신으로 갱신했다. 충돌 시험은 빈 초안의 실제 digest를 사용한다.

실시간 초기 동기화/재조회에서 동일한 graph model 객체가 다시 만들어져 이동·확대 상태가 초기화되는 문제도 발견했다. 실제 배치 기하가 바뀔 때만 자동 fit하도록 수정하고 drag 후 조회 갱신에도 viewport가 유지되는 Chrome 회귀를 추가했다. 관리 화면 복원 시험은 실행 불가능한 옛 fixture가 아니라 방금 보존한 runnable checkpoint를 명시 선택한다.

현재 main의 로컬 commit으로 보존하며 자동 push하지 않는다. 검토 서버는 http://127.0.0.1:4174, 기존 .tmp/ui-preview를 보존해 최신 빌드로 재시작했고 HTTP/인증된 새 복구 API를 확인했다. 격리된 인수 프로젝트에서 복원된 수동 속성 화면도 시각 확인했다. E2E/smoke는 별도 임시 프로젝트만 사용한다. 단계 5 종료 후 대기한다.

실제 AI/내부 MCP는 6, 공급자 재개는 7, 상태 조건 평가/시점·actor 비교는 8이다. 다른 schema/일반 텍스트 자동 3-way merge, 운영 상태 전체 손실·전원/디스크 장애/규모·타 OS/브라우저와 전체 AT 인수는 9에서 검증한다. 자동 접근성 검사는 수동 스크린리더/모든 환경 인수를 뜻하지 않는다. 새 UI 요청·그래프 외부 도입은 별도 작업이다.

## 단계 5 — UI 초안 03 승인 기준선

아래는 50b5b6c 당시의 검증 이력이다. 현재 단계 5 완료 범위는 위 작업 005를 따른다.

2026-11-13 사용자 그래프 요청을 FR-026/AT-67~68로 기록했다. [후보 비교/확장 계약](GRAPH_ENGINES.md), [ADR-014](adr/014-pluggable-relationship-graph.md)을 따른다. 외부 후보 Cytoscape/fCoSE, Sigma/Graphology/ForceAtlas2/Louvain, react-force-graph-2d는 공식 자료 검토만 했고 설치·실행 비교·채택은 하지 않았다. 의존성과 lockfile은 유지한다.

- 공통 pinned GraphModel·엔진 registry/View·순수 layout·viewport를 분리했다. 설정에 관계 그래프 분류/엔진을 추가하고 구현된 관계 중심/열 배치만 전환·보존한다. 기존 preferences v1·알 수 없는 ID는 기본 내장 엔진으로 복구한다.
- 관계 중심 배치는 표시 범위/필터의 고유 이웃 수·유한 force 휴리스틱과 양의 modularity 병합으로 중심/주변·시각 군집을 배치한다. self/parallel edge는 배치 계산에서만 단순화하고 원래 방향/pin/propagation은 보존한다. 고립 노드는 외곽에 정리해 fit 시 불필요한 축소를 줄였다.
- SVG/HTML 캔버스 viewport에서 drag/방향키 이동, 버튼·Ctrl/Cmd+wheel·+/− 확대/축소, fit/100% 보기, 포커스 노드의 화면 복귀를 제공한다. 관계 목록·한도/과거 pin/외부 분류·ko/en·라이트/다크를 유지한다. 일반 wheel은 페이지 scroll이다.
- core/extension schema v1·생성 타입·fixture·기존 불변 조건·예시는 바꾸지 않았다. 원격/DB/정본에 엔진·좌표·자동 군집을 기록하지 않는다.

검증 완료: npm run check의 생성 타입·전체 typecheck·서버/UI build와 **13파일 178개 Vitest**가 통과했다(206.02초). 시각 검토 후 고립 노드/포커스 수정은 typecheck·웹 14개 단위 테스트로 재검증했다. npm run test:ui의 **8개 Chrome E2E**도 모두 통과했다(44.6초). 중심 star·두 밀집군/bridge·순환/self/parallel/고립/빈 그래프의 유한·결정적 배치, 설정 복구·보존, zoom/pan/fit/정확 선택과 기존 UI/접근성 회귀를 검증한다. 1,000요소/10,000리비전 성능 인수는 아니며 표시 한도는 48노드/120관계다.

UI 검토 중 고립 노드가 전체 fit을 과도하게 축소하는 문제를 발견해 외곽에 정리했다. 포인터 노드 클릭은 키보드용 화면 보정과 분리했고 drag 테스트는 실제 빈 공간을 확인한다. 브라우저 테스트의 초기화 버튼 label 오기도 현재 UI 문구로 수정했다. 검토 서버는 http://127.0.0.1:4174, .tmp/ui-preview 재사용이며 사용자 working 파일을 지우지 않는다. draft-03-graph-light/dark/mobile.png를 로컬 시각 검토용으로 보존한다. 여기서 사용자 UI 피드백을 기다리며 단계 5 전체 완료나 단계 6 착수로 처리하지 않는다.

후순위는 외부 실제 도입/정확 버전·성능/OS·GPU/worker/접근성 실측, 노드 고정/수동 배치·위치 저장/export·pinch·대규모 최적화다. 기존 AI 실행은 6, 상태 평가/시점·actor 비교는 8 경계를 유지한다.

## 단계 5 — UI 초안 02 검증 이력

아래는 6391781 당시 기록이며 현재 실행/지원 범위는 초안 03을 따른다.

사용자 피드백 8개와 추가 답변을 FR-023~025/AT-61~66으로 기록했다. 확정 요구는 설정/시스템 테마/글꼴, 통합 탐색·대시보드/graph, resize·정보 제어, 요소별 대화/문서·직접 편집이다. 기본 왼쪽 대화/오른쪽 문서와 좌우 전환을 적용했다. [실행/검토](UI_PREVIEW.md), [ADR-013](adr/013-workspace-navigation-and-preferences.md)을 따른다. 단계 6은 시작하지 않았다.

- versioned 로컬 preferences/typed registry·전체/분류/검색, 설정 내 언어·system/light/dark, live OS theme 반영. Noto Sans KR Variable 5.3.1/Inter Variable 5.3.0 self-host·OFL 포함, 언어별 font·크기/행간·UI 크기/목록 간격 등 14개 설정.
- 한 왼쪽 탐색의 독립 scroll·높이 공유, 전체/분류 dashboard, 실제 고정 Reference의 bounded graph·과거 pin/외부 분류, pointer/keyboard 너비 조절·보존, 오른쪽 정보 toggle/작은 화면 drawer.
- Document/Chat/useWorkspace/useDrafts로 UI 책임 분리, 독립 working 문서의 직접 편집/실시간 preview·명시 저장, 대화/문서 반전. 사용자 요청은 ui-requests.json, source 문맥은 ui-context.json에 보존한다. 미연결 AI 응답/수정은 생성하지 않는다.
- task/run별 파일·원본 digest·요소/기준/리비전 binding·expectedDigest/요청 ID, legacy unbound 보존. 초기 목록 지연 때 서버 목록을 기다리고, 여러 후보/불완전 목록에는 임의 새 작업이나 latest 선택을 하지 않는다. Session 401만 실행 전 거부를 확인해 한 번 갱신/재시도한다.
- backend API는 WorkingSource/요청 보관/목록을 추가했다. working 문서는 core schema 변경이 아니다. 공개 core/extension v1·생성 타입·기존 fixture/semantic model 1은 유지했다.

검증 완료: npm run check의 생성 타입·core/web typecheck·서버/worker/Vite build와 **12파일 174개 Vitest**가 모두 통과했다(204.33초). npm run test:ui의 **7개 Chrome E2E**도 최종 변경 후 모두 통과했다(40.4초). 폰트 설치 시 npm audit는 149 packages/보고된 취약점 0건이었다. API 6개, locale 4개, preferences 3개, graph 3개와 기존 전체 회귀다. 브라우저에서는 system/명시 theme·선호 reload, category dashboard/정확 pin·search/diff, 설치 font의 사용자 동작/미지원 모의 분기, 큰 모의 목록의 내부 scroll/다른 메뉴 유지·resize/toggle, 요소 A/B 요청 비혼합·저장/언어/배치/세션 갱신·지연된 초기 복원을 검증한다. 라이트/다크/ko/en dashboard·문서·설정·편집/대화의 자동 WCAG A/AA 검사도 포함한다. 실제 OS 폰트 허용·타 브라우저/스크린리더 전체 검증은 아니다.

검증 중 키보드 탭의 비동기 활성화 초점 유실과 초기 작업 목록이 늦을 때의 중복 생성 경계를 발견해 수동 tab 활성화·복원 선행으로 수정했다. 후자는 응답을 지연시키고 새 작업 POST가 0회인지 검사했다. 모의 catalog의 테스트 종료 시 pending route도 정리했다.

현재 서버: http://127.0.0.1:4174, .tmp/ui-preview 재사용. 이전 예시·사용자 working 파일은 덮어쓰거나 제거하지 않는다. E2E는 매번 별도 .tmp/ui-e2e-<식별값>에서 수행한다. screenshot은 draft-02-dashboard/dark/work/mobile.png다. 문서·코드는 로컬 commit으로 보존하고 사용자 확인을 기다린다.

후순위: 고급 graph 배치/위치 저장·내보내기, OS 전반의 font 감지·추가 세부 설정. 실제 AI 실행은 6, 상태 평가/시점·actor 비교는 8이다. 단계 5 나머지 metadata/revision/review/baseline 편집·autosave·통합/승인/SSE 등은 계속 미완료다.

## 단계 5 — UI 초안 01 검증 이력

아래는 2bbd8cf 당시 기록이다. 현재 실행/지원 범위는 위 초안 02를 따른다.

사용자는 단계를 진행하되 UI부터 초안을 제시하고 직접 확인/추가 요구를 전달하는 방식을 요청했다. 현재 초안 범위에서 멈추고 피드백을 기다린다. 실행/검토는 [UI_PREVIEW.md](UI_PREVIEW.md), 결정은 [ADR-012](adr/012-web-draft-and-local-session.md)를 따른다.

- apps/web: 밝은 문서 영역·왼쪽 탐색/목록·오른쪽 참조/영향, 실제 요소/검색·리비전/diff·진단, ko/en 전환, 별도 working 초안 편집/명시 저장·최근 run 복원. 390px/1440px와 키보드 탭·native modal을 확인했다.
- apps/server: Fastify loopback 정적 UI/API, Host/Origin/Sec-Fetch-Site·HttpOnly/SameSite session/CSRF, 서버 project scope와 표준 오류, 기존 ProjectIndex/TaskService 연결. 초기 작업/체크포인트와 lease/journal/expectedDigest를 재사용한다.
- indexer: 같은 generation의 project/baseline/요소 catalog와 exact의 모든 선언된 확장 참조를 추가했다. Node hash 구현과 브라우저가 공유하는 타입을 분리했다. 공개 디스크 schema/semantic model은 유지한다.
- tools/ui-preview.ts: 별도 예시 Git 프로젝트·미채택 검토안 생성, --home/--port, 원본 fixture 보존·재실행 시 기존 자료 유지. default .tmp/ui-preview, http://127.0.0.1:4173.
- React/React DOM 19.3.1, Vite 8.3.8, Fastify 5.12.8/static 10.1.10, i18next 27.1.1/react-i18next 18.0.1과 Playwright 1.65.0/axe 4.14.0 exact pin. 설치 시 npm audit 보고 147 packages/취약점 0건. 런타임 Node/npm pin은 유지했다.

검증: npm run check의 4개 생성 타입·core/web typecheck·서버/worker/Vite build·**10파일 166개 Vitest**, npm run test:ui의 **4개 Chrome E2E**를 실행했다. UI API 4개와 locale/catalog 4개를 기존 158개에 추가했다. 세션/Origin/Host·다른 project 거부, 원본 guard 보존·초안 저장/충돌/복원·stale snapshot 차단을 확인했다. E2E는 검색/리비전/diff·ko/en·목표/미저장 초안 유지·저장 후 재로드·390px/키보드와 보이는 ko/en 화면/모달의 WCAG A/AA axe 자동 검사를 포함한다. 최종 전체 166개 Vitest와 4개 E2E가 모두 통과했다(각 약 169.5초/21.9초). schema/core/web typecheck·서버/worker/Vite build도 통과했다.

첫 전체 회귀에서 기존 stage1 test의 정리 단계가 Windows EBUSY로 실패했다(제품 assert 165개 통과). 소유 경로 검증을 유지한 채 recursive rm에 다른 helper와 같은 제한 재시도(maxRetries 10/retryDelay 100ms)를 추가해 재검증했다. 또 다른 병렬 실행에서 기존 migration 준비가 failed로 반환되었으나 원본 오류가 당시 assert에 표시되지 않았다. 오류를 assertion에 포함했고 해당 단독 시나리오와 migration 전체 24개는 통과했다. native Git/파일 I/O의 파일별 동시 실행을 maxWorkers 2로 제한한 뒤 최종 전체 166개가 통과했다. migration의 간헐 실패 원인을 단정하지 않으며 단계 9에서 Windows 부하/장애 검증을 확대한다. 제품 검증을 생략하거나 테스트를 건너뛰지 않았다.

CUA 브라우저 연결은 sandbox setup/kernel 환경 오류로 초기화되지 않았다. 설치된 Chrome의 격리된 headless context로 실제 렌더링/스크린샷/E2E를 확인했고 외부 배포는 하지 않았다. .tmp/ui-preview/draft-01-ko.png, draft-01-en.png, draft-01-mobile.png는 로컬 검토용이다. 사용자 브라우저의 기존 profile은 사용하지 않았다. preview는 사용자 확인을 위해 실행 중으로 유지한다.

남은 단계 5: 사용자 UI 피드백, 새 revision/review/baseline 편집·autosave/여러 작업 복원, proposal 영속 idempotency·사용자 diff/HEAD 승인·정본 통합, clone/import/migration/scope 화면, SSE cursor/reconnect·watcher 힌트·전체 인수. AT-51~53의 첫 UI 기반을 검증했으며 전체 앱 인수 완료가 아니다. 상태 평가/시점·actor 비교는 단계 8이다.

## 단계 4 완료 범위

| 위치 | 실제 구현/요구 |
|---|---|
| packages/schema/extensions/state_model/v1, packages/state-model | versioned definition/transition/occurrence/scenario, 유한 조건 AST·효과/반복 한도, 완전 Reference 추출, 타입/단위·누락/순환·actor 검증, legacy 단일 출처 읽기 adapter. FR-022/AT-60 기반 |
| packages/project-fs/src/state-support.ts, state-input.ts | 내장 의미 reader pin·지원 차단, portable 가정 입력 manifest/digest와 로컬 scopeCacheKey 분리. 기존 revision에 초기값을 추정 추가하지 않음 |
| packages/indexer | SQLite/WAL worker, raw source 검증·full/incremental 게시 transaction, read transaction·다중 writer OS lock, 손상 cache quarantine·DB 삭제 재구축. FR-016 |
| indexer service/types | registration/run/worktree/basis scope·권한 token·자료 snapshot 분리, 원본 전후 fingerprint·freshness·pending journal 차단. FR-019/AT-11·37 기반 |
| packages/domain/src/analysis.ts | 순수 역참조·SCC·blocking/advisory/none 전파·유한 원인 경로, 적용 baseline 폐쇄성·deprecated 선택·부모 후속/형제·scope 경고·user review/digest 준비도. FR-004~006 |
| packages/domain/src/diff.ts, indexer worker | metadata/reference/body diff, NFC exact/짧은 별칭·FTS5 trigram 한국어 원고·bounded snippet, task/working·상태 원자료 조회. FR-007 기반 |
| git-workspace generation/locks/git, project-fs writer | source epoch, scoped Git metadata 조회 최적화, hooks/filter 비실행 유지, 쓰기 후 동일 worktree 색인 무효화 |
| domain Diagnostic/schema validator, tools/index-cli.ts | code/messageKey/params·위치, support/status/rebuild/각 조회의 JSON CLI. FR-021 기반 |

설계는 [ADR-010](adr/010-versioned-state-model.md)/[상태 모델](STATE_MODEL_V1.md), [ADR-011](adr/011-worker-index-and-generations.md)/[색인 API·오류](INDEXING.md)를 따른다. 상태 입력은 근거 manifest이며 실제 시뮬레이션 결과가 아니다. releaseEligible은 준비도 검사이며 사용자 통합 승인을 대체하지 않는다.

## 단계 4 실제 검증 — 2026-11-11

- npm ci: 67 packages 설치, 68 audit, 보고된 취약점 0건. SQLite를 정확히 고정한 runtime dependency로 이동했다.
- npm run check: core/audit/runtime/state_model 4개 생성 타입 drift 검사, strict typecheck, build, **8파일 158개 테스트 전부 통과**. 이전 123개 + 단계 4의 35개(domain 8/state-model 14/indexer 13)다. 테스트 전체 소요 약 171초.
- 새 schema의 정확한 pin·지원표, 공개 v1 Reference/SnapshotTarget 동등성, 조건 참조 추출·입력 변경 semantic digest, 미래/위조 계약 차단, 기존 narrative 초기값 단일 출처·누락 unknown 보존을 확인했다.
- **실제 이전 commit 2220dc5의 packages를 Git archive→별도 빌드**해 새 상태 fixture를 읽혔다. 옛 reader는 UNSUPPORTED_REQUIRED_EXTENSION·writable:false를 반환했고 source Git diff는 없었다. pin 누락/미지원 값은 현재 reader도 쓰기를 차단한다.
- DB 삭제 전후 exact·진단·task 결과 동일, 증분 revision 추가/삭제·baseline pin 유지, cache 손상 격리/재구축, 불변 revision 수동 편집 차단·오래된 뷰 명시를 확인했다.
- 후보 준비 뒤 파일 변경·query 중 변경·expectedSnapshot 불일치·SQL transaction 실패를 주입했다. 게시 전 실패/rollback은 이전 generation을 보존하고 최신 조회를 거부했다.
- 별도 run A/B의 working 검색, 고정 basis·역사 commit 읽기, 별도 실제 offline bare clone에서 cache/원문 비혼합을 확인했다. 잘못된 token과 pending journal은 allowStale로 우회되지 않는다.
- 두 인스턴스의 writer 경합과 이전 일관 generation 읽기, configured Git filter 미실행, worker thread ID, 한국어·공백 경로를 검증했다.
- draft 간접 2-hop 전파·직접 상태 보존, advisory/compare 비차단, draft pin 유지·approved 후속/형제와 PvP/PvE 공통 scope, 선택 deprecated·blocking SCC, user review 누락/변경 입력 차단을 확인했다.
- NFC 1~2글자 이름·별칭, 3글자 이상 실제 한국어 원고 FTS5, literal 검색 입력, NFD/emoji 원문 snippet·전체 body 미노출·빈 working file을 검증했다.
- 같은 commit의 clone은 같은 portable inputDigest, 서로 다른 scopeCacheKey를 얻는다. player/NPC 선택·가정 변경은 입력 digest를 바꾸며 source는 쓰지 않는다. 상태 결과는 계산하지 않았다.
- 공개 v1/core 생성 타입과 이전 fixture의 Git diff 없음, FR-001~022/AT-01~60 및 명세 불변 조건 9개·기존 예시 보존, 문서 링크를 확인했다.

AT-01/07~10/24/26/32~33/42~43은 현재 application/파일·색인 시나리오를 검증했다. AT-11/37은 색인/basis 격리 기반이며 MCP는 단계 6, AT-44/48은 검토/조회 기반이며 전체 UI·도메인은 5/8이다. AT-58은 입력 digest/격리 기반, AT-60은 새 계약/옛 reader 호환을 검증했고 단계 9에서 전체 회귀한다. AT-51~57/59와 전체 상태 평가·UI는 미완료다. 이전 인수 기록은 아래 역사로 유지한다.

## 단계 4 실제 CLI와 소규모 실측

~~~powershell
npm ci
npm run check
npm run index -- support
npm run project:validate -- fixtures/state-model
npm run workspace -- open --app-data D:/craft-local --root D:/my-project
npm run index -- rebuild --app-data D:/craft-local --registration <등록-ID>
npm run index -- search --app-data D:/craft-local --registration <등록-ID> --text "국경"
~~~

빌드한 CLI를 별도 프로세스로 open→status→rebuild→selected/search/reverse/analyze→player/NPC state-input→DB 삭제→자동 재구축→외부 변경 stale/refresh로 실행했다. analyze는 draft fixture이므로 예상 exit 2였다. source HEAD/index/파일 guard가 동일함을 확인했다. 등록/run별 실행법은 [INDEXING.md](INDEXING.md)를 따른다.

최종 보존 샘플: .tmp/stage4 CLI smoke OrhOfS/의 smoke-results.json에 등록/경로·정확한 manifest/digest와 실측을 남겼다. 실행 프로세스는 종료했다.

| 지표 | 최종 관측 |
|---|---|
| 자료 | 11요소/11리비전/48파일, state-model fixture 복사 Git |
| 같은 인스턴스 selected 연속 조회 | 8회, p50 146.02ms / p95 155.24ms |
| 전체 후보 prepare / SQL 게시 | 176.88ms / 2.59ms |
| worker thread ID | 1 |
| 조회·재구축 동안 메인 5ms timer 최대 간격 | 20.14ms |

이 표는 작은 fixture의 국소 실측이다. 8표본으로 전체 성능을 보장하지 않는다. **1,000요소/10,000리비전의 exact p95 200ms·증분 1초·전체 30초 목표는 단계 9에서 실측**한다. source/revision/FTS 행은 증분이지만 그래프/진단은 전체 재분석한다. 독립 background watcher는 없고 요청 시 hash 감사/자동 refresh와 앱 writer epoch를 사용한다.

## 단계 3 완료 범위

| 위치 | 실제 구현 |
|---|---|
| packages/tasks/src/projects.ts | 로컬 등록, committed tree의 상태 분류, 제한 transport clone, 이동 후 registration·worktree repair |
| packages/tasks/src/service.ts | task/run/worktree ID, 실행 전 brief/초기 checkpoint commit, working save, 선택 dirty snapshot, fake 새 draft/proposal, 중단·실패·checkpoint 보존, 복구·안전 정리, 별도 integration 공간 |
| packages/tasks/src/discovery.ts | HEAD/local/remote-tracking task refs/tree 재발견, checkpoint·schema·불변성 확인, 명시 commit의 새 run 재개 기반 |
| packages/tasks/src/import.ts | 선택한 committed Markdown/text의 전용 branch import, 원문 유지, draft document·출처 확장·별도 working baseline |
| packages/git-workspace/src/locks.ts | native OS lock, owner/heartbeat/lease, repo metadata·worktree 쓰기·실행 잠금 분리, timeout 탈취 금지 |
| packages/git-workspace/src/branches.ts 및 fs.ts | app namespace worktree와 raw Git commit 재사용, Windows atomic rename 일시 오류 재시도 |
| packages/project-fs/src/writer.ts | 후보 전체 검증, expected hash/snapshot, scope·lease, before/after journal, 부분 쓰기 forward 복구·외부 충돌 보존 |
| packages/workspace-runtime | 별도 runtime v1 schema·생성 타입·검증·원자적 운영 JSON. 제품 정본 schema와 분리 |
| tools/workspace-cli.ts | open/clone/tasks/start/status/fake/save/checkpoint/cancel/recover/clean/resume/import/integration/relocate |

단계 1의 DB 없는 exact/baseline/안전 YAML/불변성, 단계 2의 production·fixture registry와 migration 계약은 유지했다. migration 어댑터도 공통 metadata OS lock에 참여하며 legacy sentinel 정책은 보존한다.

## 단계 3 실제 검증 — 2026-11-10

- npm ci: lockfile 재설치 성공, 67 packages 설치·68 packages audit, 보고된 취약점 0건.
- npm run check: core/audit/runtime 타입 drift 검사, strict 타입 검사, build, **5파일 123개 테스트**. 이전 101개 + 단계 3의 22개다.
- 두 작업을 실제 Git worktree에서 병행 실행해 같은 요소의 서로 다른 draft revision·proposal을 보존했다. 부모 pin과 기존 baseline은 유지했다.
- fake의 started 시점에 초기 task/brief/checkpoint가 이미 Git에 있는지 확인했다. 완료 run 중복 실행도 거부했다.
- source의 staged/unstaged/untracked 및 index hash를 보존했다. HEAD 기본값과 선택 경로 snapshot을 비교하고 CRLF·선택하지 않은 파일·stash 부재를 확인했다.
- 실행 중 cancel은 cancelling→확인 후 cancelled로 구분하고 autosaved 결과·실패한 참조 원문을 checkpoint에 보존했다. 실행 중 cleanup과 dirty/untracked/ignored cleanup을 거부했다.
- worktree 정리 뒤 운영 로그와 registration을 지우고 refs/tree에서 목표·출력·checkpoint를 다시 찾아 새 run으로 복원했다.
- offline bare remote clone에서 remote-tracking task를 찾고, 그 뒤 원본에서만 만든 local-only task가 clone에 없음을 확인했다. 실제 서버 접속·인증·push는 하지 않았다.
- Windows 별도 Node 프로세스의 live OS lock을 stale heartbeat/PID로 빼앗지 못함을 확인했다. 프로세스 강제 종료 뒤 커널 release를 통해 새 owner가 획득했다.
- prepared/첫 파일 게시 후 중단을 주입하고 읽기 차단→forward 복구→새 checkpoint를 확인했다. **2 MiB보다 큰 journal**을 만드는 한국어 초안도 복구했다. 제3의 외부 편집은 덮어쓰지 않았다.
- commit 직후 run journal 업데이트 유실을 재현하고 같은 run의 Git checkpoint를 검증해 복구했다. expected hash·다른 task 범위·대소문자 경로 충돌·불변 revision 쓰기를 거부했다.
- 저장된 revision의 수동 변경을 감지하고 폴더 정리를 차단했다. 원본·다른 작업은 유지했다.
- 한국어·공백 경로의 저장소 이동 후 linked .git repair와 같은 project_id 재연결을 확인했다. 이동 fixture는 환경의 directory rename EPERM 때문에 소유 경로 내 복사→이전 경로 제거로 구성했다.
- dirty active target과 별도 integration worktree가 섞이지 않음을 확인했다. merge/target 갱신은 수행하지 않았다.
- manifest 없는 repository를 열기만 할 때 원본을 변경하지 않고, 명시 import만 새 branch에서 수행했다. 원문의 BOM/CRLF와 source hash, draft 상태·출처, 기존 baseline/revision/review 유지와 unborn 무변경을 확인했다.
- 단계 3 당시 원본 3개 SHA-256, 제품 core v1 및 기존 fixture 무변경, 당시 FR 20개·AT 50개 추적과 문서 링크를 대조했다. 이번 v1.2 기획 개정 전 기록이다.

현재 범위의 AT-14/15/16/18/19/30/31/39/40/50 시나리오를 검증했다. AT-11/20/27/28/38/47은 파일·fake·application command 기반이 있으며 전체 색인/MCP/provider/UI 인수는 해당 후속 단계에 남긴다. 모든 AT가 끝났다는 선언은 아니다.

## 단계 3 실행과 검토 산출물 이력

~~~powershell
npm ci
npm run check
npm run workspace -- open --app-data <관리-경로> --root <독립-Git-root>
npm run workspace -- start --app-data <관리-경로> --registration <등록-ID> --goal "초안 작성"
~~~

빌드된 CLI를 별도 프로세스로 실행해 open→start→fake→tasks→integration→clean→**이전 초기 checkpoint로 resume**, bare clone/remote task discovery, 기존 문서 import까지 통과했다. 원본 HEAD/index/정본 guard와 import 원본 bytes를 비교했다.

- 단계 3 샘플: .tmp/stage3 CLI smoke zptFkI/의 smoke-results.json에 경로·등록·task/run·commit을 남겼다.
- fake 결과 commit: 36a384b6c90527d6161982ea3dff3b1f14bac5fe.
- import 결과 commit: 281216f044d6cfff208d3238462377dcf6f0b2a2.
- source, 앱 데이터, queued 상태로 새로 만든 resumed worktree, ready integration 공간, import 결과, offline bare remote와 clone을 검토용으로 유지했다. 실행 프로세스가 남았다는 뜻은 아니다.
- 기존 단계 2 .tmp/stage2 CLI smoke 0CVDZz/와 두 migration 결과는 그대로 보존했다.
- 이들은 사용자 실제 자료가 아닌 fixture 복사본이며 Git 제외 임시 데이터다. 결과 branch/commit도 각 독립 샘플 repo에만 있다. 원격 백업이 아니다.

사용법·오류·한계는 [WORKSPACES.md](WORKSPACES.md), migration은 [MIGRATIONS.md](MIGRATIONS.md)를 따른다.

## 현재 한계와 미결정

- 단계 5의 수동 작성·검토·통합·자동 저장/충돌/복구·SSE·관리 UI를 구현했다. 실제 Codex/Claude 실행기와 내부 MCP는 단계 6, 스킬·외부 MCP와 체크포인트 기반 실행기 교체는 단계 7에서 구현했다.
- 관점 제한은 공급자에게 제공하는 도구와 자료의 경계에서 검증했다. 실제 모델 호출 및 운영체제 수준의 원본 읽기 격리는 별도 범위다. 실제 게임 실행과 연결하는 기능은 제공하지 않으며 상태 결과는 파일에서 계산한다.
- 요소 비교는 metadata/ref 비교와 본문 단일 hunk를 제공하고 통합 검토는 전체 실제 Git diff를 제공한다. 같은 경로의 텍스트 경합은 보존하고 명시적으로 해결한다. 채택 기준은 요소 선택 단위로 병합하고 미지원 스키마는 통합을 보류한다.
- 그래프 전체 재분석과 요청마다 원본 hash 확인은 작업용 색인 성능의 주요 비용이다. 단계 9에서 전체 재구축 목표는 달성했다. 작업 폴더 exact 조회와 증분 점검에는 추가 성능 개선 여지가 있다.
- product migration registry는 core 1만 지원한다. fixture core 2를 제품 업그레이드로 사용하지 않는다. 새 상태 계약은 선택적 추가 확장이며 자동 의미 migration은 없다.
- CLI recover는 task run용이고 UI는 작업 저장 복구와 중단된 승인 통합의 완료/원복을 제공한다. import 등 HTTP 관리 명령의 불명 결과는 보존된 결과를 확인하며 세부 경계는 MANUAL_WORKFLOW.md를 따른다. Git만 남은 재개와 주입된 쓰기 장애를 시험했다.
- OS lock/expected hash는 협력 앱의 경합을 다룬다. worktree는 OS sandbox가 아니다. 물리적 전원 차단·불량 매체·네트워크 볼륨의 내구성은 이번 Linux 시험 범위 밖이다.
- native 모듈은 해당 OS/ABI에서 재설치한다. remotePreserved는 local remote-tracking ref 관측이며 실시간 서버 보장이 아니다. local-only 결과는 새 clone에 없다.
- 2026-11-13 ChatGPT 앱 전환 점검에서도 일반 셸의 helper_unknown_error/setup refresh 오류가 재현됐고 권한 검토를 거친 실행은 통과했다. Node 24.21.0/npm 11.19.0, 타입 검사·SQLite·Chrome·4174 검토 서버·원격 읽기/push dry-run을 확인했다. Git safe.directory는 D:/git/CRAFT 한 명령 범위로 사용했다. 새 세션은 해당 실행 환경의 실제 권한·오류를 확인한다.

## 다음 확인 — 단계 9 인수

1. GitHub Actions의 Windows `check` 결과를 확인한다. Windows 로컬 설치·회귀·배포 실행 결과는 [작업 009](tasks/009-release-acceptance.md#windows-로컬-인수)에 기록했다.
2. 작업 파일 2중 확인 비용을 줄이는 색인 변경은 외부 편집·symlink·부분 journal 경계와 함께 다시 측정한다. 단계 10은 별도 선택 확장이다.

## 보존 상태

단계 5 소스·테스트·완료 문서는 96847f4에 보존했다. 이후 인계 문서 수정은 후속 로컬 commit으로 보존하며 최신 기준은 git log -1과 현재 Git 상태를 함께 확인한다. 원격 main은 위 조회 시점의 commit을 참고한다.

단계 2 .tmp/stage2 CLI smoke 0CVDZz/, 단계 3 .tmp/stage3 CLI smoke zptFkI/, 단계 4 .tmp/stage4 CLI smoke OrhOfS/는 당시 로컬 검토 산출물이다. tracked fixture와 테스트 코드로 각 검증을 재생성할 수 있다. node_modules/dist는 설치·빌드로 재생성한다. 기존 로컬 자료를 정리할 때는 소유 절대 경로·worktree 포함 범위를 확인한다.

UI 초안 보존: .tmp/ui-preview의 예시/앱 데이터와 .tmp/ui-e2e의 검증 예시는 Git 제외 로컬 자료다. 사용자가 저장한 초안이 생길 수 있으므로 전체 .tmp 자동 삭제를 하지 않는다. 화면 확인을 위한 preview 서버를 유지하며 종료해도 파일은 남는다.
