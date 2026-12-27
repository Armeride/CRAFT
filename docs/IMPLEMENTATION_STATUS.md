# 구현 상태

2026-12-27 · `codex/agent-metrics`의 [021A](tasks/021a-handoff.md) 커밋 `ea88d8f`를 기준으로 [021B 읽기 전용 병렬 조사와 독립 검토 평가](tasks/021b-independent-review.md)를 진행했다. 현재 checkout은 `git log -1`과 `git status`로 확인한다.

**다음 단계는 [독립 이전 시험](MIGRATION_TRIAL.md)의 시작 조건 확인이다.** [에이전트 개선 계획](AGENT_ROADMAP.md)의 021B까지 평가를 마쳤다. 병렬 검토의 기본 도입은 보류했다. [GreatVoyage](GREATVOYAGE_ROADMAP.md)는 이전 후보이며 실제 이관과 정본 전환은 진행하지 않았다.

## 지원 범위

| 범위 | 현재 동작과 근거 |
|---|---|
| 단계 0~4 | [파일 계약](FILE_FORMAT_V1.md), [형식 변환](MIGRATIONS.md), [격리된 작업·체크포인트](WORKSPACES.md), [색인과 참조 분석](INDEXING.md). 공개 core·narrative·game_design은 v1이며 [state_model@1](STATE_MODEL_V1.md)은 별도 확장이다. core 2 시험은 fixture 전용이다. |
| [005 수동 작업](tasks/005-manual-workflow.md) | ko/en UI, 자동 저장·충돌 보존, 새 리비전·검토·baseline 선택, 실제 diff 승인과 통합 복구, 프로젝트 관리와 SSE |
| [006 실행기](tasks/006-agent-runners.md) · [007 재개](tasks/007-resume-skills-mcp.md) | Codex·Claude·모의 실행기, 내부 MCP, 체크포인트 기반 실행기 교체, 선택한 스킬·외부 MCP와 PNG 첨부 |
| [008 도메인 조회](tasks/008-domain-queries.md) | 상태 평가·비교, 장면 경계와 인물·독자 공개 범위, 게임 규칙·관찰 조회. 실제 게임 실행은 제외한다. |
| [009 통합과 배포](tasks/009-release-acceptance.md) | 3-way 통합·의미 충돌·보류, 장애 복구와 로컬 설치·백업. [AT-01~68 회귀 근거](tasks/009-release-acceptance.md#at-회귀-근거)와 [Windows 로컬 인수](tasks/009-release-acceptance.md#windows-로컬-인수)를 보존했다. |
| [010 설정집](tasks/010-sourcebook-migration-review.md) · [011 성능](tasks/011-measurements.md) | 종류와 고정 출처를 지정한 초안·원본 PNG 제안, 대규모 통합 실패 수정과 처리 시간 개선. 설정집 전체 검토는 남아 있다. |
| [012 계측](tasks/012-agent-metrics.md) | 실행 시간·도구 호출·실패·공급자 사용량을 기록하고 화면에 표시한다. 미보고는 0과 구분한다. |
| [013 스냅샷](tasks/013-agent-snapshot-reuse.md) | 고정 커밋과 검증된 조회 결과를 재사용하며 작업 파일의 외부 변경을 검사한다. |
| [014 일괄 처리](tasks/014-agent-batches.md) | 작가 모드에서 `entity.getMany`와 `changes.proposeBatch`로 최대 32개 항목을 처리한다. 개별 제안은 미채택 상태로 저장하며 편집기는 마지막 초안을 보여준다. |
| [015A 첫 응답](tasks/015a-brief-context.md) | 작가 모드에서 `context.build({mode:"brief"})`를 선택하면 원문·초안 전문 없이 지문과 상태를 확인한다. 기존 기본 호출은 유지한다. 실행 기록에 시작 지시와 MCP 전송량을 바이트로 남긴다. |
| [015B 구간 조회](tasks/015b-section-reads.md) | 작가 모드의 `context.read`에서 고정 리비전·현재 초안·선택한 baseline을 검색한다. 최대 12구간·32 KiB로 응답하고 반환한 위치와 지문을 기록한다. |
| [015C 구간 수정](tasks/015c-section-edits.md) | 시작 API로 범위를 지정한 작가 실행에서 완전히 읽은 초안의 1~12곳을 한 번에 수정해 미채택 리비전을 제안한다. 기존 사용자 수정과 범위 밖 바이트를 보존한다. |
| [015D 근거 선별](tasks/015d-evidence-selection.md) | `knowledge.search`에서 장면·설정집·게임별 필수 근거와 일반 관련 자료를 나눠 반환한다. 출처와 선택 이유는 열람 내역과 따로 기록한다. |
| [015E 검증과 재개](tasks/015e-validation-resume.md) | 작가는 전체 검증의 요약과 상세 페이지를 조회하고 `context.coverage`로 문서별 열람·미열람 구간을 확인한다. 체크포인트에서 같은 출처의 유효한 열람 기록을 복원한다. |
| [016A 장문 열람과 구간 선택](tasks/016a-passage-review.md) | 목차에서 제목으로 이동해 저장된 초안의 구간을 지정한다. 실행별 작업본 열람 범위, 실행 직전 초안과 제안 원문을 비교한다. |
| [016B 출처별 제안·결정·영향 검토](tasks/016b-proposal-review.md) | 고정 출처로 제안을 좁히고 개별 본문·속성·채택 가정 진단·역참조와 검토 결정을 확인한다. 현재 초안을 바꾸지 않고 해당 리비전에 검토 기록을 남긴다. |
| [016C 선택·보류·재작업과 통합 후보 생성](tasks/016c-selective-integration.md) | 제안별 처리 상태를 보존하고 대안·참조·적용 의존을 검사한다. 선택한 제안을 통합한 뒤 원래 작업에서 미처리 항목을 이어간다. |
| [016D 가져오기 원본 대응과 사전 검사](tasks/016d-import-preflight.md) | 제목·앵커·링크의 원본 위치와 초안 위치를 대조하고 누락·중복·외부 자료를 표시한다. 실제 쓰기 전에 커밋과 선택한 파일, 대상 상태를 다시 검사한다. |
| [016E 검토·복구 실증](tasks/016e-review-recovery.md) | 소설·설정집·게임 기획을 개별 Git 저장소에서 가져와 제안을 검토하고 선택 통합한다. 색인을 다시 만든 뒤 검색 결과와 원문·진단을 대조하고 기존 작업을 다시 연다. |
| [017 스트리밍·저장·이미지 메모리 최적화](tasks/017-streaming-memory.md) | 진행 알림이 실행 화면만 갱신한다. 같은 PNG의 인코딩을 재사용하고 제안 요청마다 고유 PNG 8장·합계 8 MiB까지 허용한다. |
| [018 장기 결정과 근거 재사용](tasks/018-decision-reuse.md) | 작성자용 재개 화면에서 사용자 검토·통합·실제 선택을 비교한다. 원래 근거를 확인하지 못하면 이유를 표시한다. |
| [019 검색 순위 개선](tasks/019-search-ranking.md) | 제목·별칭·소제목과 원문 관계를 반영한다. 추가 설정집 시험 두 건에서 관련 자료 3개와 5개가 각각 상위 10개에 들었다. 의미 검색은 미도입이다. |
| [020 요청한 산출물과 근거 검증](tasks/020-output-validation.md) | 새 수동 작업에서 선택한 제목·고정 원문·전문 열람과 잔여 포인트를 확인한다. 재개 후에도 미해결 항목과 명시적 보완 1회 사용 여부를 확인한다. |
| [021A 작업 인계와 후속 요청](tasks/021a-handoff.md) | 원문 구간에 고정한 사용자 요청과 처리 상태를 체크포인트에서 복원한다. 보류·재작업·통합 및 결과 미확인 실행을 구분한다. |
| [021B 읽기 전용 병렬 조사와 독립 검토 평가](tasks/021b-independent-review.md) | 합성 사례 3개의 오류 6건을 두 방식 모두 찾았다. 독립 조사는 사례당 1회 더 읽었다. [ADR-031](adr/031-independent-review.md)에 따라 단일 실행을 유지한다. |

## 검증 근거와 남은 한계

- [017 측정](tasks/017-streaming-memory.md#메모리와-저장-비용)에서 고유 PNG 6장을 일괄 제안한 실행의 최대 상주 메모리가 1,360 MiB에서 838 MiB로 줄었다. 실행 시간은 환경에 따라 편차가 컸다. 실제 모델과 대규모 원본의 성능은 별도로 확인해야 한다.
- [016E 검증](tasks/016e-review-recovery.md#검증과-한계)에서 낡은 승인 거부와 인물 관점의 공개 시점, 모드별 원문 보존, 보류한 이미지의 복구와 중복 반영 차단을 확인했다. 합성 자료와 모의 실행기를 사용했다.
- [016D 검증](tasks/016d-import-preflight.md#검증과-한계)에서 GreatVoyage 고정 커밋의 Markdown 68개와 명시 앵커 459개, 내부 링크 3,054건을 확인했다. 외부 자료는 열지 않았다. 작은 Git 저장소에서 선택 통합과 재개 후 원문 위치를 대조했다.
- [016C 검증](tasks/016c-selective-integration.md#검증과-한계)에서 공유 첨부와 전용 첨부를 구분하고, 중단 복구 뒤 새 실행에서 재작업 표시를 복원해 남은 제안을 통합했다.
- [016B 검증](tasks/016b-proposal-review.md#검증과-한계)에서 소설·게임의 미채택 대안과 수정 요청을 고정 리비전별로 확인했다. 과거 작업에 명시적 출처가 없으면 미확인으로 표시한다.
- [016A 검증](tasks/016a-passage-review.md#검증)에서 이모지와 CRLF를 포함한 선택, 편집 뒤 재선택, 비교 원문과 사용자 입력 보존을 확인했다. Chrome 회귀 시험 5건을 통과했다. 비교용 커밋이 없는 과거 실행은 구간 비교를 지원하지 않는다.
- [015E 합성 비교](tasks/015e-validation-resume.md#합성-비교)에서 문서 100개의 검증 응답은 전체 154,144바이트, 요약 1,981바이트였다. 실행기 교체 후 변경된 초안은 다시 읽고, 이전에 읽은 원문은 지문을 대조해 복원했다. 추가 호출로 지연이 늘 수 있다. 실제 공급자 토큰·승인 비용은 미검증이다.
- [015D 합성 비교](tasks/015d-evidence-selection.md#합성-비교)에서 필수 근거 13개를 선별하고 다시 읽어 지문을 확인했다. 일반 관련 자료 5개가 모두 상위 10개에 포함됐다. 독자·인물 관점의 비공개 자료 노출은 발견되지 않았다. 세 사례 모두 기존 검색보다 응답 바이트가 늘었다. 전체 작업 비용은 미검증이다.
- [015C 검증](tasks/015c-section-edits.md#검증-범위)에서 구간 밖 바이트 보존, 불완전한 조회와 범위 이탈 거부, 동일 요청 재전송, 취소 후 재개를 확인했다. Windows에서 `check:fast`, `check`(34파일 255건), `check:security`를 통과했다. 모의 실행기와 HTTP·MCP를 사용했다. 실제 모델과 브라우저 E2E는 실행하지 않았다.
- [015B 합성 문서 비교](tasks/015b-section-reads.md#합성-문서-비교)에서 14만 자 원문에 연결된 초안의 수정 구절을 찾는 데 첫 요약과 구간 응답을 합쳐 1,930바이트가 들었다. 기본 조회는 638,040바이트였다. Windows에서 `check:fast`, `check`(33파일 248건), `check:security`를 통과했다. 실제 모델과 브라우저 E2E는 실행하지 않았다.
- [015A 합성 문서 시험](tasks/015a-brief-context.md#합성-문서-비교)에서 14만 자 원문과 같은 초안의 MCP 결과는 638,037→948바이트였다. 대상 없는 작업의 문서·관계를 10배로 늘려도 축약 결과는 723→724바이트였다. Windows에서 `check:fast`, `check`(32파일 244건), `check:security`를 통과했다. 실제 모델의 입력 토큰과 작업 완료 비용은 미검증이다.
- 2026-12-19 Windows 네이티브 환경에서 문서와 테스트를 정리했다. 파일 심볼릭 링크 생성이 `EPERM`으로 거부돼 [회귀 시험](../packages/project-fs/src/files.test.ts)에서 같은 경로에 정션을 만들어 거부 코드와 경로를 확인했다. 제품 코드는 변경하지 않았다. `check:fast`, `check`(31파일 241건), `check:security`, `git diff --check`를 통과했다. 기준 커밋의 원격 CI 실행 기록은 없었다.
- 012~014의 Windows 기준은 Node 24.21.0, npm 11.19.0이다. 014의 `check:fast`, `check`(Vitest 31파일 241건), `check:security`가 통과했다. 012에서 Chrome 에이전트 시험 2건을 통과했다. 014에서 전체 Chrome E2E·원격 CI·실제 모델은 실행하지 않았다. [실제 공급자 시험](validation/phase6-provider-smoke-2026-11-18.json)은 2026-11-18 당시 결과다.
- 013의 1,000요소 일반 색인에서 exact p95 200ms와 증분 점검 1초 목표는 미달했다. 014의 모델 없는 6건 실험에서 에이전트 시간은 60.619초에서 24.862초로 줄고 최대 상주 메모리는 801 MiB에서 1,355 MiB로 늘었다. 후속 측정과 요청 한도는 [017](tasks/017-streaming-memory.md)에 정리했다. 실제 공급자 토큰 절감은 미검증이다.
- 관점 제한은 제공하는 도구와 자료에서 검증했다. OS 수준의 원본 접근 격리, 물리적 전원 차단이나 네트워크 볼륨의 내구성까지 보장하지 않는다. 실행기 교체 시 보존 자료로 새 세션을 만든다.
- 선택 통합의 단위는 제안이다. 같은 경로의 텍스트 경합이나 미지원 형식 변환은 보류한다. 부분 통합만 반영된 대상에는 편집 중 파일과 보류 자료가 없으므로 원래 작업 브랜치를 유지한다.
- 012 당시 품질 도구의 minimatch는 10.x에 수정판이 없어 11.0.10으로 고정했다. 상위 패키지 지원 시 override와 당시 미사용으로 보고된 OSV 예외 GHSA-g3hv-75wg-m249를 재검토한다. 검증 설정 변경은 [AGENTS.md](../AGENTS.md)의 보호 범위를 따른다.

실행은 [개발 안내](DEVELOPMENT.md), 작업별 결과는 [작업 목록](tasks/README.md)에서 확인한다. 초기 환경 실험과 UI 초안별 상세 로그는 [정리 전 기록](https://github.com/Armeride/CRAFT/blob/a397fdf31aa1aadfd66e423433ab226ec85f2e5a/docs/IMPLEMENTATION_STATUS.md)에 있다.
