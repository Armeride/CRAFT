# CRAFT 개발 시작하기

CRAFT는 소설과 게임 기획을 위한 로컬 우선 웹 앱이다. 사용법은 [README](../README.md), 개발 규칙은 [AGENTS.md](../AGENTS.md)를 따른다.

## 먼저 확인할 것

1. Windows x64의 PowerShell에서 `git status --short --branch`, `git log -1 --oneline --decorate`, `git diff --stat`, `git diff --cached --stat`으로 작업 기준과 기존 변경을 확인한다. 사용자가 지정한 기준을 유지하고 미커밋 변경을 보존한다.
2. [구현 상태](IMPLEMENTATION_STATUS.md)에서 지원 범위와 한계를 확인한다. 에이전트 개선은 [공통 계획](AGENT_ROADMAP.md), [015B 조회 계약](tasks/015b-section-reads.md), [015C 구간 수정](tasks/015c-section-edits.md), [015D 근거 선별](tasks/015d-evidence-selection.md), [015E 검증과 재개](tasks/015e-validation-resume.md), [016A 장문 열람과 구간 선택](tasks/016a-passage-review.md), [016B 출처별 제안·결정·영향 검토](tasks/016b-proposal-review.md), [016C 선택·보류·재작업과 통합 후보 생성](tasks/016c-selective-integration.md), [016D 가져오기 원본 대응과 사전 검사](tasks/016d-import-preflight.md)와 [016E 계획](tasks/016e-review-recovery.md)을 읽는다. 계획 검토와 제품 구현, 실제 자료 이관은 별개 작업이다.
3. [요구사항과 불변 조건](REQUIREMENTS.md)에서 변경에 해당하는 FR을 찾고 [명세](PROJECT_SPEC.md), [인수 시험표](IMPLEMENTATION_PLAN.md), 관련 [ADR](adr/)과 테스트를 대조한다. [초기 설계 검토](REVIEW_NOTES.md)는 결정 배경을 찾을 때 쓴다.
4. [개발 환경](DEVELOPMENT.md)에 따라 설치하고 검증한다. 실제 공급자 호출은 사용자 동의 범위에서만 진행한다. 개발 저장소의 push와 PR은 [Git과 PR](../AGENTS.md#git과-pr) 규칙을 따른다.

## 변경 지점 찾기

| 작업 | 코드 | 확인할 계약 |
|---|---|---|
| 파일·검증·버전 변환 | `packages/schema`, `packages/project-fs`, `packages/migrations` | [파일 형식](FILE_FORMAT_V1.md), [변환](MIGRATIONS.md) |
| 시점·관점·상태·검색 | `packages/domain`, `packages/state-model`, `packages/indexer` | [상태 모델](STATE_MODEL_V1.md), [색인](INDEXING.md), [조회 예시](DOMAIN_WORKFLOW.md) |
| Git·체크포인트·초안·승인 | `packages/git-workspace`, `packages/workspace-runtime`, `packages/tasks` | [작업 보존](WORKSPACES.md), [수동 검토와 통합](MANUAL_WORKFLOW.md) |
| 실행기·MCP·일괄 처리 | `packages/agent-core`, `apps/server/agents.ts` | [실행과 중단](AGENT_WORKFLOW.md), [재개](RESUME_AND_TOOLS.md), [일괄 도구](tasks/014-agent-batches.md) |
| 로컬 서버와 웹 화면 | `apps/server`, `apps/web/src`, `tests/ui` | [화면](UI_PREVIEW.md), [설치와 복구](LOCAL_RELEASE.md) |

## 작업과 인계 원칙

- 사용자 프로젝트의 Git 파일이 정본이다. DB와 검색 색인은 재구축할 수 있어야 한다. `.tmp/ui-preview`에는 사용자 초안이 있을 수 있으므로 `.tmp`를 일괄 삭제하지 않는다. 새 clone에는 원격에 보존된 커밋만 있다.
- 요소의 고정 리비전, baseline 선택, Git 커밋, 파일 스키마 버전을 구별한다. 새 승인본이 생겨도 기존 참조를 바꾸지 않는다. 직접 상태와 의존성에 따른 차단, 세계 상태와 문서 상태를 분리한다.
- 작업 시작 기준인 `basis`와 작업 중인 `working`을 구별한다. 검색·MCP·실행기가 같은 작업과 관점을 지켜야 한다. worktree로 OS 수준의 접근 격리를 보장할 수 없다.
- 에이전트는 초안을 제안한다. 통합할 때는 사용자 검토와 실제 커밋·diff를 다시 확인한다. UI 문구는 한국어·영어로 제공하며 원문과 식별자는 보존한다.
- 요청받은 작업 단위까지 진행한다. 새로운 제품 결정은 명세와 ADR에, 구현·검증 결과와 한계는 [작업 기록](tasks/README.md)에 남긴다. [구현 상태](IMPLEMENTATION_STATUS.md)에는 다음 작업에 필요한 변경점과 미해결 사항만 요약한다.
