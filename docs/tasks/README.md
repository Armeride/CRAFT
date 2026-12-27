# 개발 작업 기록

[현재 구현 상태](../IMPLEMENTATION_STATUS.md) · [개발 시작](../START_HERE.md) · [CRAFT 에이전트 개선 계획](../AGENT_ROADMAP.md)

[021B](021b-independent-review.md) 평가까지 마쳤다. 다음 단계는 [독립 이전 시험](../MIGRATION_TRIAL.md)의 시작 조건 확인이다.

| 작업 | 범위 |
|---|---|
| [005](005-manual-workflow.md) | 수동 작성·검토·통합과 복구 |
| [006](006-agent-runners.md) | 에이전트 실행기·내부 MCP와 실제 공급자 시험 |
| [007](007-resume-skills-mcp.md) | 체크포인트 재개·실행기 교체·스킬·외부 MCP·PNG |
| [008](008-domain-queries.md) | 소설·게임 조회와 상태 평가 |
| [009](009-release-acceptance.md) | 통합·장애·성능·로컬 배포, AT-01~68 근거 |
| [010](010-sourcebook-migration-review.md) | 설정집의 타입 지정 제안과 남은 일괄 검토 요구 |
| [011](011-sourcebook-performance.md) | 설정집 통합과 성능 개선, [측정 결과](011-measurements.md) |
| [012](012-agent-metrics.md) | 실행·도구 호출 시간과 토큰 사용량 |
| [013](013-agent-snapshot-reuse.md) | 조회 스냅샷 재사용과 외부 변경 검사 |
| [014](014-agent-batches.md) | MCP 일괄 조회·초안 제안과 재시도 |
| [015A](015a-brief-context.md) | 선택형 첫 응답 축약·전송량 계측과 합성 장문 비교 |
| [015B](015b-section-reads.md) | 작가 모드 구간 색인·검색·읽기와 구간별 열람 기록 |
| [015C](015c-section-edits.md) | 작가 실행의 허용 범위와 열람 근거를 확인하는 구간 수정 제안 |
| [015D](015d-evidence-selection.md) | 시점·관점·고정 리비전과 적용 조건에 따른 근거 선별, 출처·누락 기록과 합성 비교 |
| [015E](015e-validation-resume.md) | 전체 검증 요약과 상세 페이지, 열람 범위 복원과 A~E 전송량·지연 비교 |
| [016A](016a-passage-review.md) | 장문 목차·원문 이동, 초안 구간 지정과 실행별 제안·열람 범위 비교 |
| [016B](016b-proposal-review.md) | 출처별 대안과 본문·속성 비교, 진단·역참조 및 사용자 결정 이력 |
| [016C](016c-selective-integration.md) | 선택·보류·재작업 기록, 부분 통합과 중단 복구 |
| [016D](016d-import-preflight.md) | 원본과 초안의 위치 대응, 링크 사전 검사와 재개 후 출처 확인 |
| [016E](016e-review-recovery.md) | 소설·설정집·게임 기획의 선택 통합, 중단 복구와 원본 보존 실증 |
| [017](017-streaming-memory.md) | 진행 알림 분리, 저장 기록과 PNG 인코딩 최적화, 요청 한도와 분할 기준 |
| [018](018-decision-reuse.md) | 사용자 결정과 문서 반영 대조, 근거 재확인과 관점 제한 |
| [019](019-search-ranking.md) | 별칭·제목·소제목과 직접 연결·역참조 순위, 적용 범위 및 비용 비교 |
| [020](020-output-validation.md) | 지정한 제안과 고정 원문·열람 기록·잔여 포인트 대조 및 보완 한도 |
| [021A](021a-handoff.md) | 원문 구간별 후속 요청, 처리 상태와 보류·통합 결과의 실행기 간 인계 |
| [021B](021b-independent-review.md) | 단일·독립 검토의 읽기 예산, 근거 누락·상충·중단과 비용 비교 |

새 작업은 번호와 주제를 파일명에 넣고 요청·범위·결정·인수 기준·실행 결과·남은 한계를 기록한다. 작업 기록의 날짜별 계획보다 [구현 상태](../IMPLEMENTATION_STATUS.md)와 최신 개선 계획을 우선한다.
