# 020 요청한 산출물과 근거 검증

2026-12-26 · [CRAFT 에이전트 개선 계획](../AGENT_ROADMAP.md) · [ADR-029](../adr/029-output-checks.md) · [사용법](../AGENT_WORKFLOW.md#요청한-산출물과-근거-확인)

사용자가 명시한 산출물과 완료 기준을 실제 제안 및 조회 기록과 대조한다. [019 검색 순위](019-search-ranking.md)와 [015E 열람 범위](015e-validation-resume.md)를 이용해 근거 선별, 실제 열람과 검증을 구분한다.

## 순서와 인수 기준

1. 장면·설정집·게임 규칙별로 산출물이 모두 있는 경우와 일부 빠진 경우를 재현한다. 누락된 항목과 확인할 수 없는 근거를 사용자에게 구분해 표시한다.
2. 계산 순서와 단위가 등록된 규칙만 검산한다. 미등록 수식은 미검증으로 남기고 원문과 적용 기준을 다시 확인할 수 있게 한다.
3. 잘못된 결과의 재시도 횟수를 제한하고 중단·재개 뒤에도 미해결 항목을 보존한다. 검증 성공으로 사용자 검토와 통합 승인을 대체하지 않는다.

## 구현과 검증 범위

- [작업 생성](../../apps/server/library.ts)의 선택 입력 `outputChecks`를 기준 커밋과 대조한다. [재개 문맥](../../packages/tasks/src/resume-context.ts)에서 [검사 결과](../../packages/tasks/src/output-checks.ts)를 구성하고 [화면](../../apps/web/src/OutputChecks.tsx)에 표시한다. 원문 지문 변경·연결 누락·전문 미열람을 구별한다.
- [실행기 시험](../../packages/agent-core/src/output-checks.test.ts)은 장면·설정집·게임 예제로 생성 전 누락과 제안 후 열람, 보류·근거 변경, 검산 일치·불일치·단위 오류·미등록 규칙, 두 번의 재개와 보완 한도를 확인한다. [브라우저 시험](../../tests/ui/continuation.spec.ts)은 빈 제목 차단과 누락 표시를 확인한다.
- 임의 문장으로 쓴 완료 기준의 의미 판정과 일반 수식 계산은 지원하지 않는다. 사용자 지정 보완은 이력당 1회이고 반복 실행과 자동 승인은 없다. 실제 공급자와 실제 프로젝트 이전은 별도 시험이다.

## 2026-12-26 로컬 결과

Windows x64에서 `npm run check:fast`, `npm run check`(42개 파일, 290건), `npm run check:security`가 통과했다. `npm run test:ui -- tests/ui/continuation.spec.ts`는 첫 실행에서 기존 초안 전환 시험이 시간 초과했고, 같은 설정으로 다시 실행해 3건 모두 통과했다. 검색창 DOM 참조를 화면 컴포넌트로 옮긴 뒤 `npm run lint:prune`으로 기존 예외 105건을 줄였다.

다음 작업은 [021A 작업 인계와 후속 요청](021a-handoff.md)이다.
