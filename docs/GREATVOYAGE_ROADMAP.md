# GreatVoyage 사례 분석과 이관 검증

[CRAFT 에이전트 개선 계획](AGENT_ROADMAP.md)의 참고 자료다. 2026-12-17 분석에 사용한 [GreatVoyage 28f4d3a](https://github.com/Armeride/GreatVoyage/tree/28f4d3ae1ceec231663cc00add54c10842887293)와 2026-12-19 로컬 `../GreatVoyage`의 HEAD가 일치한다. 아래 수치는 고정 커밋에만 적용한다. 추적되지 않은 로컬 파일과 외부 이미지는 집계에서 제외한다.

## 운영 방식에서 가져올 것

| 원본에서 해결하는 문제 | CRAFT에서 다루는 방법 |
|---|---|
| 담당 폴더·절별 소유권과 착수 대기로 다른 사람의 원고를 보호한다. | 사용자가 지정한 요소·리비전·구간과 작업의 읽기·쓰기 범위를 서버에서 확인한다. 원본 담당 표는 출처 정보로 보존한다. 별도 정책이 필요하면 이관 전에 허용 범위를 확인한다. |
| 팀장이 요구사항을 조율하고 메인 기획안 반영 여부를 관리한다. | 관련 요소에 대한 변경 요청과 영향은 검토 항목으로 남긴다. 한 사람도 여러 제안을 선택·보류하고 통합할 수 있다. |
| 세션 간 진행은 backlog에 남기고 라운드 브랜치·태그로 확정 시점을 찾는다. | 기존 기록과 태그는 과거 근거로 유지한다. 새 작업은 Git의 task·checkpoint·proposal·review와 baseline으로 재개한다. 태그나 커밋만 보고 사용자 승인을 만들지 않는다. |
| 제목 앵커와 상대 링크를 도구로 동기화한다. | 원문 위치와 고정 리비전의 대응표를 만든다. 인용인지 적용 의존인지 불명확하면 검토 대상으로 둔다. |
| 팀별 스킬·훅과 이미지 release로 운영한다. | 지침·도구는 실행하지 않고 분류한다. 외부 자산은 ID와 확보 여부를 기록하고 사용자가 선택한 지원 형식만 검증해 연결한다. |

## 고정 커밋의 규모와 구조

GitHub 트리와 Markdown 68개를 고정 커밋에서 읽었다. [참조 검사기](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/tools/refs.py#L22-L33)의 제외 경로, 코드 펜스, 제목 앵커와 상대 링크 규칙에 맞춰 독립 집계했다. 링크 발생 건수를 세었고 이미지와 외부 URL은 제외했다. 원격 코드를 실행하지 않았다.

| 관찰 | 이 사례의 검증 항목 |
|---|---|
| 전체 파일 77개, Git blob 크기 합계 3,017,338바이트. Markdown은 1,683,166자이며 시스템 10개 폴더에 49개, 나머지 경로에 19개다. | 문서 수와 Git 파일 크기는 현행 한도 안에 있다. 전환 시 파일별 용도와 제외 사유를 기록한다. 파일 수만으로 실제 가져오기 성공을 단정하지 않는다. |
| 제목 앵커 459개, 중복 0개. 내부 링크 3,054건은 같은 문서의 절 1,038건, 다른 문서의 절 1,557건, 앵커 없는 문서 링크 459건이다. 누락 대상은 0건이다. | 파일·절·링크의 위치를 각각 보존한다. 원본 링크를 일괄적으로 승인 차단 의존성으로 승격하지 않는다. |
| [검사 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/tools/refs.py#L228-L257)에 따라 따로 집계한 경고 4건은 모두 [육상전 요구사항 표](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/ground_boarding_combat/01_battle_progression.md#L561-L568)의 과거 버전 표기다. 링크 문구 불일치는 0건이다. | 기존 경고를 이관 중 새로 깨진 참조와 구분한다. 과거 반영 기록을 현재 버전으로 자동 치환하지 않는다. |
| 시스템 폴더 사이 링크 550건 중 424건은 절을 지정한다. 항해 개요에서 직접 연결되는 다른 문서는 21개(112건), 반대로 항해 개요를 가리키는 다른 문서는 10개다. 링크를 계속 따라가면 자신을 포함해 46개에 도달한다. | 탐색은 선택 구간, 정의·적용식, 직접 참조와 역참조, 결정·검증 예시 순으로 진행한다. 방문한 리비전과 구간, 깊이, 결과 수, 바이트를 제한한다. |
| [항해 개요](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md)는 140,657자, [해상 전투](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/naval_combat/00_overview.md)는 139,714자다. 코드 펜스 밖에서 [팀 기록 한 행](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/team/backlog.md#L65)은 6,822자다. | 원문은 완전한 리비전으로 보존하고 읽기·수정은 구간 단위로 한다. 긴 행과 YAML은 경계와 이어 읽기 정보를 제공한다. 미완성 구간은 수정할 수 없다. |
| [담당 표와 소유 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/AGENTS.md#L44-L71)에 활성 8개, 대기 2개가 있다. 시스템 README, [아트 요청서](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/art/requests/AR-01_eleni_concept.md#L3-L15), [자문 기록](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/advisor/reviews/ADV-002_consistency-review.md#L14-L35)은 절마다 소유자가 다르다. | 읽을 수 있는 자료를 수정 대상으로 자동 선택하지 않는다. 한 파일 안에서도 허용 구간 밖의 변경을 거부하는지 확인한다. |

### 원본 분류와 접근 방식

| 범위 | Markdown 수 | 이관 후보에서의 처리 |
|---|---:|---|
| 시스템 10개 | 49 | 원본에서는 폴더별로 작성자를 지정했다. 모험 퀘스트 17개처럼 중첩된 경로와 문서별 상대 경로를 유지한다. README의 반영 현황과 본문을 구별한다. |
| 루트 메인 기획안 | 1 | 사용자 확정과 시스템 문서 반영을 분리해 추적한다. 메인 문서 변경은 별도 선택으로 둔다. |
| 팀 기록·자문·아이디어 | 10 | 팀 5개, 자문 3개, 아이디어 2개를 출처로 보존한다. 채택·보류·미반영을 구별하고 자문 의견과 그에 대한 처리 결과를 별개 기록으로 다룬다. |
| 루트 안내·에이전트 지침 및 스킬 | 8 | 루트 3개, 에이전트 역할 문서 3개, 스킬 2개를 운영 자료로 분리한다. 기본 기획 검색에서 제외하고 원본 경로와 제외 사유를 남긴다. |

이 분류는 해당 커밋에만 적용한다. CRAFT 공통 코드에 GreatVoyage의 경로나 팀 이름을 고정하지 않는다. Markdown 외 9개 파일은 별도 목록으로 남기고 프로젝트의 도구와 설정은 자동으로 실행·설치하지 않는다.

## 가져오기 전 확인

- [가져오기](../packages/tasks/src/import.ts)는 원본 경로·커밋·지문을 남기고 별도 작업 기준에 초안을 만든다. 경로 머리말 추가, LF 정규화, `<`와 참조 표기 이스케이프로 인해 초안의 위치와 원문 위치가 다르다. [기존 앵커 검사](../packages/project-fs/src/project.ts)는 코드 펜스 밖의 제목만 대상으로 삼는 GreatVoyage와 해석 범위가 다르다. 원본에서 먼저 링크를 추출한 뒤 변환 전후 위치를 연결한다. 전역 이스케이프 해제는 허용하지 않는다.
- [016D 읽기 전용 검사](tasks/016d-import-preflight.md#검증과-한계)에서 같은 커밋과 제외 경로를 사용했다. CRAFT의 위치 계산으로 문서 68개, 명시 앵커 459개, 내부 링크 3,054건 전부를 찾았다. 외부 자료 83건은 별도로 분류했다. 링크 대상 확인만으로 게임 규칙의 의미나 적용 여부가 검증되지는 않는다.
- 가져온 문서는 기본 `document`다. [게임 조회](../packages/domain/src/game.ts)가 사용하는 `game_design` 확장으로 구조화할 규칙은 사용자가 따로 선정한다. 원문 보존과 계산식 검증의 진행 상태를 구분한다.

## 이관 후보에서 확인할 세 사례

첫 사례의 검색 정답표에는 `fe_cooking_supply`가 없는 소비식과 절식 규칙도 포함한다. `B_cook`, `s_cook`, `m_s`, `m_eff`, `slot_cook`으로 검색을 확장해야 찾을 수 있다. 결과를 맞혀도 필수 근거에 해당하는 구간을 조회하지 않았으면 실패로 기록한다.

1. **조리와 보급** — [기본값·효과·예시](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L477-L507), [실제 소비식과 절식](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L685-L704), [NVV-15](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1176), [YAML](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1356), [가안](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1557), [캐릭터 표](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/characters/00_overview.md#L611)와 [소유자](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/characters/00_overview.md#L996-L1008), [조리사 자리](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/naval_combat/00_overview.md#L204), [ID 통일 기록](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/team/backlog.md#L22)을 구별한다. 주인공 기본값과 조리사 유효값을 분리하고 자리 보정 → 함대 효과 → 절식 순서만 설명한다. 원본 예시에서 보급 담당 없이 주인공 조리 10이면 `1.0 / 1.1 ≈ 0.909`다. 보급 담당 조리 15와 주인공 조리 40이면 `0.7 / 1.4 = 0.5`로 하한에 닿고 이때 절식을 적용하면 `0.25`다. ID 통일을 계수 확정으로 해석하지 않는다. 항해의 지정 구절만 수정한다.
2. **세계와 경제** — [세계의 배치 자료](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/world/04_cross_system_data.md#L8-L22)와 [시장 효과 인계](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/world/04_cross_system_data.md#L345), [경제의 계산 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/economy/00_overview.md#L659)을 연결한다. 미기록 항구의 값을 임의 상속하지 않는다. 배치 자료만 선택한 작업에서 가격식 변경은 거부하고 별도 수정 요청으로 남긴다.
3. **장기 퀘스트와 검토 이력** — [모험 퀘스트 평가](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/adventure_quests/homeric_epics/05_scope_review.md#L27-L59)의 중첩 경로를 해석하고, [자문과 팀장 처리](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/advisor/reviews/ADV-002_consistency-review.md#L14-L35)를 구별한다. [아이디어](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/ideas/README.md#L3-L4)는 채택 전까지 후보로 둔다. [아트](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/art/README.md#L38)는 asset_id를 보존하고 외부 이미지가 없으면 미확인으로 표시한다. Git 문서만 읽고 이미지 전환 완료로 처리하지 않는다.

## 첫 시험 범위 제안

[021B 합성 평가](tasks/021b-independent-review.md)를 마쳤다. 실제 시험은 [이전 시험 기록 양식](templates/migration-trial.md)을 복사하고 아래 후보에 대한 사용자 결정을 기록한 뒤 시작한다.

- **GV-01 조리와 보급**. 분석 기준 커밋 `28f4d3ae1ceec231663cc00add54c10842887293`에서 `navigation/00_overview.md`, `characters/00_overview.md`, `naval_combat/00_overview.md`, `team/backlog.md` 네 문서를 선택하는 안이다. 마지막 문서는 검토 이력으로 구별한다. 작업 폴더의 미추적 파일은 이 커밋에 포함되지 않는다.
- **시험자에게 줄 질문**. “조리 담당자가 없을 때 보급품 소비량이 어떻게 바뀌는지 설명하고, 식량을 아끼는 경우와 위치별 규칙이 서로 맞는지 확인해 주세요. 확정한 내용과 아직 남아 있는 제안을 나누어 주세요.”
- **진행 담당자의 판정**. 위 첫 사례의 원문 구간과 처리 이력을 대조한다. 4개 문서 밖으로 나가는 참조는 선택 범위 밖으로 표시하고, 새 누락과 잘못된 연결을 구별한다. 전체 68개 문서의 집계 수치를 부분 시험에 적용하지 않는다. 미등록 계산의 근거와 수치 검산을 구분한다.
- **시작 전 결정**. 실제 시험에 제공할 자료와 실행기, 격리 복사본 위치 및 허용할 쓰기를 정한다. 원본과 분리된 복사본의 범위가 승인 내용과 일치하는지 먼저 확인한다. 시험자에게 채점표나 임의 우회 방법을 미리 전달하지 않는다.

## 이 프로젝트를 실제로 이관할 때

[독립 이전 시험](MIGRATION_TRIAL.md)과 [인계 양식](templates/migration-trial.md)을 사용한다. 한 단계에서 문제가 생기면 우회하거나 다른 사례로 넘어가지 않는다.

1. 사용자가 허용한 커밋과 범위를 별도 복사본에 고정한다. 위 커밋 전체라면 Markdown 68개, 앵커 459개와 링크 3,054건 전부에 대응 또는 제외 사유를 기록한다. 기준이 달라지면 수치를 다시 집계한다.
2. 세 사례에서 무단 변경·잘못된 자동 연결·설명 없는 누락이 0건인지 확인한다. 기존 경고, 외부 이미지 미확인, 과거 태그 인용을 따로 보고한다. 원본을 계속 정본으로 유지한다.
3. 대량 전환은 [016E 복원 시험](tasks/016e-review-recovery.md)과 [017 합성 측정](tasks/017-streaming-memory.md)을 참조해 실제 자료의 첨부량·분할 단위를 별도로 확인하고 사용자가 전환을 결정한 뒤 진행한다. 원본 커밋과 대응표를 보존하고 양쪽 동시 편집을 피한다. 복원 실패·참조 누락·미승인 변경이 생기면 후보 적용을 중단하고 원본에서 계속한다.
