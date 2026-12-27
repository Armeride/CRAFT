# 구현 단계와 인수 기준

[명세 v1.4](PROJECT_SPEC.md#18-단계별-개발-계획)의 초기 단계 0~9는 구현과 로컬 인수를 거쳤다. 단계 번호는 기능의 의존 순서를 나타낸다. 이후의 [작업 번호](tasks/README.md)와 구분한다. 작업 010~021A의 실제 지원 범위와 성능 한계는 [구현 상태](IMPLEMENTATION_STATUS.md)를 따른다.

## 후속 개선 순서

[CRAFT 에이전트 개선 계획](AGENT_ROADMAP.md)에 작업별 통과 기준과 비교 방법을 기록한다. [021A 작업 인계와 후속 요청](tasks/021a-handoff.md)에 이어 [021B 읽기 전용 병렬 조사와 독립 검토 평가](tasks/021b-independent-review.md)를 진행한다. 021B 평가가 끝나면 [독립 이전 시험](MIGRATION_TRIAL.md) 절차로 실제 자료를 검증한다.

| 작업 | 목표 | 관련 요구 |
|---|---|---|
| [019](tasks/019-search-ranking.md) | 별칭·관계·전문 검색 순위 비교 | FR-007, FR-010, FR-019 |
| [020](tasks/020-output-validation.md) | 산출물 검증 | FR-007, FR-010, FR-012, FR-018~020 |
| [021A](tasks/021a-handoff.md) | 실행기 간 인계와 후속 요청 복원 | FR-010~012, FR-015, FR-019 |
| [021B](tasks/021b-independent-review.md) | 읽기 전용 병렬 조사와 독립 검토 평가 | FR-010~012, FR-015, FR-019 |

각 작업의 변경 범위와 회귀 시험을 함께 기록한다. 실제 데이터 이관이나 공급자 비교는 별도 승인 범위에서 진행한다. 새 파일 계약·승인 절차 변경은 명세와 ADR, 기존 자료 호환성 검증을 동반한다.

## 초기 단계별 산출물

| 단계 | 검증한 기반 | 계약과 기록 |
|---|---|---|
| 0 | Windows 네이티브 환경, Node/npm 고정, 타입·빌드·시험 | [개발 안내](DEVELOPMENT.md), [ADR-005](adr/005-development-toolchain.md) |
| 1 | 스키마·파일 검증, 리비전 불변성, DB 없는 정확 조회 | [파일 형식](FILE_FORMAT_V1.md) |
| 2 | 별도 worktree에서 단계별 형식 변환·의미 보존과 복원 | [마이그레이션](MIGRATIONS.md) |
| 3 | Git 프로젝트 등록, task/run 격리·체크포인트·잠금·복구 | [작업 보존](WORKSPACES.md) |
| 4 | 재구축 색인·검색·참조 진단, 상태 계약 | [색인](INDEXING.md), [상태 모델](STATE_MODEL_V1.md) |
| 5 | ko/en UI, 수동 작성·검토·승인 통합과 자동 저장 | [작업 005](tasks/005-manual-workflow.md) |
| 6 | 실행기·내부 MCP, 질문·승인·취소와 실제 공급자 시험 | [작업 006](tasks/006-agent-runners.md) |
| 7 | 체크포인트에서 실행기 전환, 스킬·외부 MCP·첨부 | [작업 007](tasks/007-resume-skills-mcp.md) |
| 8 | 상태·시점·관점·게임 규칙 조회와 비교 | [작업 008](tasks/008-domain-queries.md) |

## 단계 9 — 전체 통합·장애·성능·배포 기준

[작업 009](tasks/009-release-acceptance.md)에 전체 회귀, 장애 주입, 1,000요소·10,000리비전 실측, 로컬 설치와 백업 복원 근거를 남겼다. 검토한 커밋과 diff가 바뀌면 재승인이 필요하다. 공통 조상과 양쪽 결과를 같은 형식으로 정규화할 수 없으면 원본과 작업을 보존하고 통합을 보류한다.

## 단계 10 — 선택 확장

의미 검색, Bun 호환, 원격 UI와 로컬 실행기 연결, 저장소 간 참조 등은 필요와 검증 결과에 따라 결정한다. 설정집 작업 010은 이 단계의 일괄 착수를 뜻하지 않는다.

## 인수 시험 실행 책임표

아래 표는 시나리오별 주 검증 단계를 나타낸다. [단계 9 회귀 근거](tasks/009-release-acceptance.md#at-회귀-근거)에서 실제 시험과 제한을 확인한다. AT 번호, 자동 테스트 개수, 개선 작업별 성능 목표는 각각 관리한다.

| AT | 주 완료 단계 | 검증 목표 |
|---|---|---|
| AT-01 | 4 | clone 후 DB 없는 재구축 |
| AT-02 | 7 | DB·provider 세션 없는 resume |
| AT-03 | 8 | 과거 시점에 미래 상태 혼입 금지 |
| AT-04 | 8 | 실제 진실과 믿음 분리 |
| AT-05 | 8 | 무지와 unrecorded 분리 |
| AT-06 | 8 | POV 본문·연결·제목 누설 방지 |
| AT-07 | 4 | draft 간접 의존 경로·직접 상태 보존 |
| AT-08 | 4 | 폐기안 비교의 비차단 |
| AT-09 | 4 | 승인 후속 경고·자동 교체 금지 |
| AT-10 | 4 | 형제 리비전 분기 |
| AT-11 | 6 | 파일·색인·MCP 완전 작업 격리 |
| AT-12 | 9 | 통합 의미 충돌 |
| AT-13 | 5 | 참조 변경 뒤 본문 검토 유지 |
| AT-14 | 2 | migration 실패 원본 불변 |
| AT-15 | 2 | migration no-op |
| AT-16 | 2 | 수동 의미 결정 대기 |
| AT-17 | 9 | 구 schema 작업의 신 schema 통합/보류 |
| AT-18 | 2 | 미래 schema 수정 차단 |
| AT-19 | 3 | dirty/index 원본 보존 |
| AT-20 | 6 | 취소 완료 확인·보존 후 정리 |
| AT-21 | 5 | BASE_CHANGED 재검증 |
| AT-22 | 5 | proposal 중복 방지 |
| AT-23 | 8 | 게임 mode/platform 선택 |
| AT-24 | 4 | 한국어 짧은 별칭 |
| AT-25 | 6 | 오프라인 fake UI~통합 |
| AT-26 | 4 | 재구축 중 파일 변경 generation |
| AT-27 | 7 | 보존 브랜치에서 worktree 재개 |
| AT-28 | 6 | 경로 탈출·허용 범위 밖 수정 차단 |
| AT-29 | 8 | 과거 장면 근거 수정/삭제 |
| AT-30 | 3 | 로컬/원격 보존 차이 |
| AT-31 | 1 | 확장 관계의 완전 Reference |
| AT-32 | 4 | 과거 인용과 적용 의존 폐쇄성 분리 |
| AT-33 | 4 | draft 핀 blocker 유지 |
| AT-34 | 8 | 활성 canon/plan·confirmed/working |
| AT-35 | 8 | 동일 시간·순서의 충돌 |
| AT-36 | 8 | 작중 시간·reader 공개 독립 |
| AT-37 | 6 | basis/working와 MCP snapshot |
| AT-38 | 7 | refs/tree의 task 재발견 |
| AT-39 | 2 | source 변경·semantic 동일 review mapping |
| AT-40 | 2 | 의미 동등성 미증명 재검토 |
| AT-41 | 9 | 동일 schema B/T/R 정규화 |
| AT-42 | 4 | 미채택 deprecated의 비전파 |
| AT-43 | 4 | blocking cycle release 차단 |
| AT-44 | 5 | approved만으로 사용자 review 우회 금지 |
| AT-45 | 9 | 변경 diff/commit 승인 재사용 금지 |
| AT-46 | 9 | 수동 수정 불변성·migration 예외 |
| AT-47 | 5 | 기존 Markdown 비파괴 import |
| AT-48 | 8 | scope 모호성·임의 선택 금지 |
| AT-49 | 7 | 외부 결과 불명·재전송 금지 |
| AT-50 | 1 | 안전 YAML 오류와 위치 |
| AT-51 | 5, 6~8 회귀 | 모든 앱 UI의 한국어·영어·접근성·오류 표시 |
| AT-52 | 5, 8 회귀 | locale 전환 중 입력/정본/digest·상태 의미 보존 |
| AT-53 | 5, 6~8 회귀 | catalog key/변수·복수형·긴 문구/레이아웃 검증 |
| AT-54 | 8 | 1장/5장 국경·소유권 상태와 근거 비교 |
| AT-55 | 8 | 플레이어/NPC actor별 trigger·조건 경계값 |
| AT-56 | 8 | 누락 입력·초기값의 unknown 처리 |
| AT-57 | 8 | 순서 충돌·중복 occurrence·유한 연쇄 |
| AT-58 | 8, 색인 기반 4 | 상태 입력·근거 재현/변경 영향·가정 캐시 격리 |
| AT-59 | 8 | 정본/계획/가정·confirmed/working·POV 분리 |
| AT-60 | 4, 전체 회귀 9 | 새 상태 모델 도입의 공개 v1·명시 버전 호환성 |
| AT-61 | 5, 9 회귀 | 시스템/명시 theme·선호 보존·가독성 |
| AT-62 | 5, 9 회귀 | 전체/분류 설정·언어별 로컬 font·허용/미지원 fallback |
| AT-63 | 5, 8/9 회귀 | 한 탐색 열·분류 dashboard·큰 목록 scroll·정확한 graph |
| AT-64 | 5, 9 회귀 | resize keyboard/pointer·정보 panel·작은 화면 |
| AT-65 | 5, 6/9 회귀 | 대화/문서 좌우 전환·직접 편집·미저장 보존 |
| AT-66 | 5 기반, 6/7/9 완성 | 요소별 요청/초안 비혼합·느린 초기 복원·실제 AI 경계 |
| AT-67 | 5, 외부 도입 시, 9 회귀 | registry/엔진 설정·복구·핀 보존 |
| AT-68 | 5, 외부 도입 시, 9 회귀 | 관계 중심/군집·finite 배치·zoom/pan/fit·exact 선택 |
