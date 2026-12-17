# GreatVoyage 전환을 위한 CRAFT 개선 로드맵

2026-12-17 확정 · [GreatVoyage 28f4d3a](https://github.com/Armeride/GreatVoyage/tree/28f4d3ae1ceec231663cc00add54c10842887293) · [CRAFT main 3c50b16](https://github.com/Armeride/CRAFT/tree/3c50b16ec9ad2c9bb6307b907203c2000e45f4c3) 및 로컬 `codex/agent-metrics` 작업 012~014

**다음 작업은 [015A](tasks/015a-brief-context.md)다.** 첫 목표는 에이전트가 항해 문서의 계산 순서를 설명하는 한 구절을 근거와 함께 고치고, 사용자가 나머지 내용이 보존됐는지 확인하는 것이다. 이 문서는 012의 후속 제안 순서를 갱신한다. 구현, 실데이터 이관, 공급자 시험 및 운영 전환은 각각 별도 작업이다.

## 실제 저장소에서 확인한 전환 조건

GitHub 트리와 Markdown 68개를 고정 커밋에서 읽었다. [참조 검사기](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/tools/refs.py#L22-L33)의 제외 경로, 코드 펜스, 제목 앵커와 상대 링크 규칙에 맞춰 독립 집계했다. 링크 발생 건수를 세었고 이미지와 외부 URL은 제외했다. 원격 코드를 실행하지 않았다.

| 관찰 | 결정 |
|---|---|
| 전체 파일 77개, Git blob 크기 합계 3,017,338바이트. Markdown은 1,683,166자이며 시스템 10개 폴더에 49개, 나머지 경로에 19개다. | 문서 수와 Git 파일 크기는 현행 한도 안에 있다. 전환 시 파일별 용도와 제외 사유를 기록한다. 파일 수만으로 실제 가져오기 성공을 단정하지 않는다. |
| 제목 앵커 459개, 중복 0개. 내부 링크 3,054건은 같은 문서의 절 1,038건, 다른 문서의 절 1,557건, 앵커 없는 문서 링크 459건이다. 누락 대상은 0건이다. | 파일·절·링크의 위치를 각각 보존한다. 원본 링크를 일괄적으로 승인 차단 의존성으로 승격하지 않는다. |
| [검사 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/tools/refs.py#L228-L257)에 따라 따로 집계한 경고 4건은 모두 [육상전 요구사항 표](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/ground_boarding_combat/01_battle_progression.md#L561-L568)의 과거 버전 표기다. 링크 문구 불일치는 0건이다. | 기존 경고를 이관 중 새로 깨진 참조와 구분한다. 과거 반영 기록을 현재 버전으로 자동 치환하지 않는다. |
| 시스템 폴더 사이 링크 550건 중 424건은 절을 지정한다. 항해 개요에서 직접 연결되는 다른 문서는 21개(112건), 반대로 항해 개요를 가리키는 다른 문서는 10개다. 링크를 계속 따라가면 자신을 포함해 46개에 도달한다. | 탐색은 선택 구간, 정의·적용식, 직접 참조와 역참조, 결정·검증 예시 순으로 진행한다. 방문한 리비전과 구간, 깊이, 결과 수, 바이트를 제한한다. |
| [항해 개요](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md)는 140,657자, [해상 전투](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/naval_combat/00_overview.md)는 139,714자다. 코드 펜스 밖에서 [팀 기록 한 행](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/team/backlog.md#L65)은 6,822자다. | 원문은 완전한 리비전으로 보존하고 읽기·수정은 구간 단위로 한다. 긴 행과 YAML은 경계와 이어 읽기 정보를 제공한다. 미완성 구간은 수정할 수 없다. |
| [담당 표와 소유 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/AGENTS.md#L44-L71)에 활성 8개, 대기 2개가 있다. 시스템 README, [아트 요청서](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/art/requests/AR-01_eleni_concept.md#L3-L15), [자문 기록](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/advisor/reviews/ADV-002_consistency-review.md#L14-L35)은 절마다 소유자가 다르다. | 015C부터 허용된 구간만 편집한다. 016E 팀 실증 전에 서버의 역할별 쓰기 제한을 검증한다. 대기 중인 전멸·재기와 NPC·세력은 명시적으로 착수하기 전까지 자료 조회만 허용한다. |

### 원본 분류와 접근 방식

| 범위 | Markdown 수 | 이관 후보에서의 처리 |
|---|---:|---|
| 시스템 10개 | 49 | 폴더가 기본 소유 단위다. 모험 퀘스트 17개처럼 중첩된 경로와 문서별 상대 경로를 유지한다. 시스템 README의 메인 반영 현황은 팀장만 변경한다. |
| 루트 메인 기획안 | 1 | 사용자 확정과 시스템 문서 반영을 분리해 추적한다. 팀장에게만 수정 제안을 허용한다. |
| 팀 기록·자문·아이디어 | 10 | 팀 5개, 자문 3개, 아이디어 2개를 출처로 보존한다. 채택·보류·미반영을 구별하고 자문과 팀장 처리의 편집 범위를 분리한다. |
| 루트 안내·에이전트 지침 및 스킬 | 8 | 루트 3개, 에이전트 역할 문서 3개, 스킬 2개를 운영 자료로 분리한다. 기본 기획 검색에서 제외하고 원본 경로와 제외 사유를 남긴다. |

이 분류는 해당 커밋의 이관 정책이다. CRAFT 공통 코드에 GreatVoyage의 경로나 팀 이름을 고정하지 않는다. Markdown 외 9개 파일은 별도 목록으로 남기고 프로젝트의 도구와 설정은 자동으로 실행·설치하지 않는다.

## 유지할 기반과 보완할 부분

- [012 계측](tasks/012-agent-metrics.md)은 실행 시간, 호출 수와 공급자 사용량을 기록한다. 시작 프롬프트·MCP 전송량, 재시도와 승인까지의 비용을 추가한다. [013](tasks/013-agent-snapshot-reuse.md)의 조회 전후 검사와 [014](tasks/014-agent-batches.md)의 일괄 처리·재시도 방식은 유지한다. 현재 일괄 처리의 단위는 완전한 리비전이다.
- [가져오기](../packages/tasks/src/import.ts)는 원본 경로·커밋·지문을 남기고 별도 작업 기준에 초안을 만든다. 경로 머리말 추가, LF 정규화, `<`와 참조 표기 이스케이프로 인해 초안의 위치와 원문 위치가 다르다. [기존 앵커 검사](../packages/project-fs/src/project.ts)는 코드 펜스 밖의 제목만 대상으로 삼는 GreatVoyage와 해석 범위가 다르다. 원본에서 먼저 링크를 추출한 뒤 변환 전후 위치를 연결한다. 전역 이스케이프 해제는 허용하지 않는다.
- [웹 통합 준비](../apps/web/src/ManualWorkspace.tsx)는 미처리 제안 전부를 보내고 [서버](../packages/tasks/src/integration.ts#L62-L76)도 완전한 집합을 요구한다. 016C는 서버의 후보 커밋 구성과 재개 방식까지 변경한다.
- 가져온 문서는 기본 `document`다. [게임 조회](../packages/domain/src/game.ts)가 사용하는 `game_design` 확장으로 구조화할 규칙은 016D에서 따로 선정한다. 원문 보존과 계산식 검증의 진행 상태를 구분한다.

## 확정 순서와 통과 기준

한 작업을 마칠 때마다 결과와 미달 항목을 기록하고 다음 작업은 별도 지시로 시작한다. 제품 계약을 바꾸는 작업은 해당 명세·ADR·호환 계획을 함께 검토한다.

12월 14일 검토안의 1A에서 계측과 첫 응답을 015A로 분리했다. 묶음 읽기는 1B의 검색 위치와 함께 015B에서 같은 구간 기준을 사용한다. 1C는 015C로 옮겨 허용 구간 검사를 앞당긴다. 015D에서 근거 선택 품질을 확인한 뒤 1D에 해당하는 015E에서 재개와 비용을 검증한다. 015B까지는 축약 응답을 실험 경로로만 사용한다.

| 작업 | 구현 범위 | 통과 기준 |
|---|---|---|
| 015A | 전송량 계측과 선택형 `context.build(mode=brief)` | 동일 본문 전송 0회. 대상 없는 첫 응답에 전체 목록·그래프 없음. 기존 호출자 호환 |
| 015B | 재생성 가능한 구간 색인, 다중 검색어와 위치, `context.read` | 두 글자 검색, 동일 문서의 여러 위치, 표 머리글·YAML 상위 키·명시 앵커를 복원한다. 초기 12구간·32KiB 안에서 누락 사유와 커서를 제공한다. |
| 015C | 기존 요소 하나의 작업 초안에 `changes.propose(edits)` 적용 | 작업 잠금 안에서 결속·허용 구간·초안·구간 지문을 검증한다. 겹침·재배치·앵커 변경을 거부한다. 요청 재전송 시 중복 0건, 구간 밖 바이트 차이 0건, 기존 사용자 수정 보존 |
| 015D | 장면·설정집·게임 규칙별 근거 선별과 출처 기록 | 필수 근거 누락·관점 누출 0건. 일반 관련 자료는 정답 10개 이하 평가 세트에서 Recall@10 90% 이상. 식별자·기호를 확장하고 가안과 결정을 분리한다. |
| 015E | 검증 요약과 상세 페이지, 근거별 읽기 범위, 재개 및 비용 비교 | 검증 자체를 생략하지 않는다. 실행기 교체·기준 변경 시 오래된 구간을 거부한다. 전체 검토에서 미열람 목록을 복원한다. 아래 A~E 결과표를 남긴다. |
| 016A | 장문 열람과 선택, 부분 diff와 원문 전환 | 제목 1~6단계, 목차, 표, 코드, 링크, 계산식 원문을 보존한다. 한·영 접근성, 긴 행 이동·선택, 사용자 편집 충돌을 검증한다. |
| 016B | 절별 출처, 결정·수치·영향과 역참조 | 링크를 인용·근거·적용 의존·변경 요청으로 구분한다. 값의 소유자, 결정 여부, 문서 반영 여부를 독립 표시한다. |
| 016C | 제안 선택·보류·재작업, 서버 통합 후보 분리 | 선택 항목의 의존성과 이미지까지 확인한다. 보류한 본문·메타데이터·첨부가 후보에 섞이지 않고 재개 후에도 남는다. 새 diff와 커밋에 묶인 사용자 승인만 허용한다. |
| 016D | 원본 경로·앵커 대응표, 역할 정책 적용, 이관 사전 검사 | 68개 파일 분류, 459개 앵커·3,054건 링크의 대응 또는 제외 사유 100% 기록. 무단 변경·잘못된 자동 연결·대상 누락 0건. 기존 Git 태그 인용과 외부 자료는 별도 보존한다. |
| 016E | 격리된 복사본에서 대표 문서 전환·복구 실증 | 아래 3개 사례와 역할별 거부 시험 통과. 중단 후 미처리 범위 복원, 색인 삭제 후 재구축, 원본 지문 불변, 기존 작업 흐름으로 복귀를 검증한다. |
| 017 | 스트리밍·저장·이미지 메모리 최적화 | 메시지마다 문서 전체를 다시 읽지 않는다. 014에서 최대 상주 메모리 801→1,355MiB가 관찰된 조건을 재현한다. 이미지 수·크기별 상한과 분할 정책을 정한 뒤 대량 작업을 연다. |
| 018 | 장기 결정과 근거 재사용 | [팀 기록](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/team/backlog.md#L179-L186)처럼 사용자 결정과 문서 미반영이 공존해도 둘 다 보존한다. 변경된 근거와 권한은 재확인한다. |
| 019 | 별칭·관계·전문 순위와 선택적 의미 검색 | 015D와 같은 정답표에서 정확도·지연·전송량을 비교한다. 순위 개선이 확인될 때만 추가 검색 계층을 채택한다. |
| 020 | 등록한 계산 규칙과 결과 검증 | 조리 사례와 [경험치 시뮬레이션](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/characters/03_exp_simulation.md#L116)의 예시를 검산한다. 미등록 수식은 미검증으로 남긴다. 재시도 상한과 승인 경계를 유지한다. |
| 021A | 역할 배정·인계·시스템 간 요청 관리 | [요구 접수와 메인 반영](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/README.md#L84-L104)을 분리한다. 담당은 타 시스템에 변경을 요청하고 검토 담당은 지적만 남긴다. 팀장 검토와 사용자 확정을 분리한다. |
| 021B | 읽기 전용 병렬 조사·독립 검토 | 단일 실행 대비 품질·비용·시간을 비교한다. 쓰기 충돌·승인 우회 0건. 자동 병합은 범위 밖이다. |

## 전환 판단에 쓸 실증 3건

첫 사례의 검색 정답표에는 `fe_cooking_supply`가 없는 소비식과 절식 규칙도 포함한다. `B_cook`, `s_cook`, `m_s`, `m_eff`, `slot_cook`으로 검색을 확장해야 찾을 수 있다. 결과를 맞혀도 필수 근거에 해당하는 구간을 조회하지 않았으면 실패로 기록한다.

1. **조리와 보급** — [기본값·효과·예시](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L477-L507), [실제 소비식과 절식](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L685-L704), [NVV-15](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1176), [YAML](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1356), [가안](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/navigation/00_overview.md#L1557), [캐릭터 표](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/characters/00_overview.md#L611)와 [소유자](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/characters/00_overview.md#L996-L1008), [조리사 자리](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/naval_combat/00_overview.md#L204), [ID 통일 기록](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/team/backlog.md#L22)을 구별한다. 주인공 기본값과 조리사 유효값을 분리하고 자리 보정 → 함대 효과 → 절식 순서만 설명한다. 검산값은 약 0.909, 0.5, 절식 후 0.25다. ID 통일을 계수 확정으로 해석하지 않는다. 항해의 지정 구절만 수정한다.
2. **세계와 경제** — [세계의 배치 자료](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/world/04_cross_system_data.md#L8-L22)와 [시장 효과 인계](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/world/04_cross_system_data.md#L345), [경제의 계산 규칙](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/economy/00_overview.md#L659)을 연결한다. 미기록 항구의 값을 임의 상속하지 않는다. 세계 담당자가 가격식을 직접 바꾸면 거부하고 경제 담당에게 요청을 남긴다.
3. **장기 퀘스트와 역할 분리** — [모험 퀘스트 평가](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/adventure_quests/homeric_epics/05_scope_review.md#L27-L59)의 중첩 경로를 해석하고, [자문과 팀장 처리](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/advisor/reviews/ADV-002_consistency-review.md#L14-L35)를 구별한다. [아이디어](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/ideas/README.md#L3-L4)는 채택 전까지 후보로 둔다. [아트](https://github.com/Armeride/GreatVoyage/blob/28f4d3ae1ceec231663cc00add54c10842887293/art/README.md#L38)는 asset_id를 보존하고 외부 이미지가 없으면 미확인으로 표시한다. Git 문서만 읽고 이미지 전환 완료로 처리하지 않는다.

## 전환 경계와 측정

- **015 실험**은 실제 원문을 저장소에 복제하지 않고 형태와 길이를 맞춘 합성 자료를 사용한다. A 조리 근거 찾기, B 한 구절 변경, C 대상 없는 탐색, D 다른 실행기로 재개, E 전체 문서 검토를 각각 검증한다. 시간, 요청·응답 UTF-8 바이트, 입력·출력·캐시 토큰, 재조회·재시도, 승인 전 재작업을 구분한다.
- **수치 목표**는 C에서 무관한 자료 10배 증가 시 첫 응답 증가 10% 이내, A+B에서 완료 작업당 입력 토큰 중앙값 70% 이상 감소다. 공급자 비교는 별도 승인 후 같은 모델·버전·스킬·기준으로 경로별 3회 이상 수행한다. 실패와 미보고는 따로 기록한다. 합성 자료의 바이트 절감으로 토큰 목표를 통과시키지 않는다.
- **전환 전**에는 GreatVoyage가 정본이다. 016E까지는 분리된 후보에서만 검증한다. 팀 운영 지침과 스킬, 자문, 연구, 아이디어는 기획 규칙과 따로 분류하며 자동 실행하지 않는다. 실자료를 쓰는 이관과 정본 변경은 승인된 범위에서만 진행한다.
- **대량 전환**은 016E와 017의 자원 검증을 통과한 뒤 사용자 결정으로 시작한다. 원본 커밋과 대응표를 보존하고 두 곳의 동시 편집을 피한다. 복원 실패, 참조 누락, 미승인 변경 또는 권한 위반이 생기면 후보 적용을 중단하고 기존 정본에서 계속한다.
