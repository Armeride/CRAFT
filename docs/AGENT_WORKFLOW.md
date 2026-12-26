# AI 실행·검토·중단

2026-11-18 사용자 동의 후 설치 Codex/Claude의 실제 모델 시험을 통과했다. 최신 지원 범위와 후속 검증은 [구현 상태](IMPLEMENTATION_STATUS.md)를 따른다. 저장 모델·승인·원본 보존 원칙은 [ADR-016](adr/016-isolated-agent-runners-and-internal-mcp.md)에 기록했다.

## 화면에서 사용

1. `npm ci`, `npm run ui:preview` 후 요소를 열고 **AI 대화 열기**를 누른다. 요소/리비전/채택 기준이 고정된 별도 작업 공간을 만든다.
2. **실행기**에서 Codex, Claude 또는 **로컬 테스트 실행기**를 선택한다. 버전과 인증은 각각 표시한다. 설치 확인은 모델을 호출하지 않는다. 경로/모델의 접힌 설정에서 전체 native executable 경로를 확인·변경할 수 있다. 로그인은 공급자의 앱/CLI에서 수행한다.
3. 아래 입력에 지시를 적고 **AI 실행**을 누른다. **메모 저장**은 AI 호출 없이 요청만 보관한다. 실제 실행은 지시와 작업 문맥을 해당 서비스에 보내며 구독 사용량 또는 요금이 발생할 수 있다.
4. 실행기의 원문 응답, 도구 활동, 상태, 제공된 토큰 사용량을 볼 수 있다. 질문은 선택/직접 답변으로 전송하고 승인 요청은 이번 요청만 허용하거나 거절한다. 앱 UI의 언어/테마 변경은 입력을 유지한다.
5. MCP로 생성한 결과는 옆의 working 문서와 **미채택 새 초안**에 반영한다. 직접 편집 탭에서 새 리비전/속성·사용자 검토·baseline 채택과 실제 diff 승인 통합을 수행한다. [수동 흐름](MANUAL_WORKFLOW.md)을 따른다. AI의 완료 표시는 사용자 승인이나 정본 반영이 아니다.

로컬 테스트 실행기는 실제 모델 없이 질문→승인→지시를 본문에 덧붙인 새 초안을 만든다. 테스트용 원문 질문/응답은 모델 출력 fixture이며 앱의 ko/en 조작 문구와 구분한다. 전역 공급자 MCP나 프로젝트 훅을 앱이 자동 활성화하지 않는다. 기본 작업은 작가 문맥이며 시점·개체별 상태와 게임/장면 조회 도구를 사용할 수 있다. 공개 문장만 제공하는 확정 관점의 Claude 작업은 **시점과 상태**에서 시작한다. [관점별 사용 방법](DOMAIN_WORKFLOW.md#장면과-관점).

## 요청한 산출물과 근거 확인

1. **작업 초안 → 산출물 검사 설정 → 산출물 추가**에서 필요한 제안 제목을 각각 적는다. 제목은 최대 12개이고 중복할 수 없다. 필요한 경우 제목마다 현재 기준의 원문을 최대 8개까지 순서대로 고정한다. 설정을 비워 두면 검사를 생략한다.
2. **새 수동 작업**을 만들고 **AI 실행 → 산출물 검사**를 연다. 제안 제목을 펼쳐 리비전과 근거별로 미확인 사유를 살핀다. 포함한 제안에 같은 제목이 여럿이면 보류·재작업으로 대안을 정리한다. 제안의 부모나 참조로 연결한 원문을 AI가 끝까지 읽어야 열람이 확인된다.
3. 잔여 포인트를 검산하려면 비용 규칙, 자원 순으로 두 원문을 고른다. 예를 들어 자원 100에서 비용 15를 빼면 제안 본문에 `remaining_points = 85 points`라고 한 줄만 기재한다. [지원하는 규칙](adr/029-output-checks.md) 밖의 계산은 직접 검토한다.
4. 실행 후 미해결 항목이 있으면 요청을 적고 **입력한 요청으로 미해결 항목 보완**을 누른다. 외부 연결과 구간 선택을 해제해야 한다. 요청을 보존하면 도중에 멈춰도 해당 이력에서는 1회가 소진된다. 자동으로 다시 실행하지 않는다. 미해결 0건이어도 [실제 변경과 통합 대상](MANUAL_WORKFLOW.md)은 직접 검토한다.

## 작가 작업의 첫 조회

내부 MCP에서 `context.build({})`는 기존처럼 연결된 원문 또는 전체 목록과 현재 초안을 반환한다. 로컬 테스트 실행기도 이 방식을 쓴다. 작가 모드에서 작업 대상과 초안 상태만 먼저 확인하려면 `context.build({"mode":"brief"})`를 호출한다. 화면에서 별도로 설정할 필요는 없다. 인물·독자 관점에서는 축약 옵션을 사용할 수 없다.

- `source`가 있으면 고정 리비전과 본문 지문을 확인한다. `draft.state`는 초안 없음(`absent`), 빈 파일(`empty`), 내용 있음(`present`)을 구분한다. `bodyOmitted`는 본문을 보내지 않았다는 뜻이다.
- `draft.comparison`이 `changed`이면 `range`가 차이를 포함하는 범위를 가리킨다. 이 범위는 사용자가 선택한 수정 구간으로 간주하지 않는다. 고정 원문은 `entity.get`으로, 현재 초안 전문은 모드를 생략한 `context.build`로 읽는다.
- 대상이 없으면 `kindCounts`로 채택 기준별 구성을 확인하고 `knowledge.search`로 찾는다. `omitted`가 있으면 `omitted.next`의 도구와 인수로 이어 읽는다. `BASE_CHANGED`가 오면 커서와 이전 지문을 빼고 다시 조회한다.

[응답 예산과 전송량 측정](tasks/015a-brief-context.md)을 참고한다.

## 근거를 먼저 고르기

기본 `knowledge.search`는 검색 결과와 발췌문을 준다. 필수 자료와 일반 관련 자료를 구분하려면 `limit`을 빼고 `evidence`를 추가한다.

| 작업 | `knowledge.search` 인수 예시 |
|---|---|
| 작가가 장면 끝의 인물 상태 확인 | `{"text":"통로","evidence":{"kind":"scene","story":{"sequenceId":"seq_main","sceneId":"ent_scene","characterId":"ent_abcde","boundary":"after","mode":"working"}}}` |
| 설정집 원문과 별칭 확인 | `{"text":"등대","evidence":{"kind":"sourcebook","target":{"entityId":"ent_overview","revisionId":"rev_overview_a"}}}` |
| PC PvE 회피 규칙 확인 | `{"text":"회피","scope":{"platform":"pc","mode":"pve"},"evidence":{"kind":"game","target":{"entityId":"ent_dodge","revisionId":"rev_dodge_b"}}}` |
| 실행에 고정된 독자·인물 관점 | `{"text":"통로","evidence":{"kind":"scene"}}` |

`data.required`와 `data.related`에서 대상과 선택 이유를 확인한다. `data.omitted`에 누락이나 잘림이 있으면 해당 자료와 검색 조건을 확인한다. 작가는 같은 `view`에서 `target`과 `range: {start, end}`를 `context.read`에 전달한다. 작업 중인 기준에서는 `workingFingerprint`도 `expectedSnapshot`으로 보낸다. 제한 관점에서는 시점이나 조회 범위를 바꿀 수 없다. 익명 대상의 공개문은 `entity.get`으로 읽는다. [선별 기록](tasks/015d-evidence-selection.md)은 초안 수정에 필요한 구간 열람을 대신할 수 없다.

[019](tasks/019-search-ranking.md)에서 `related`에 원문과 직접 연결된 자료가 추가됐다. 검색어가 일치하는 역참조를 우선하며 `heading`은 소제목 행에서 일치한 경우다. 순위가 높더라도 `certainty`와 기준 리비전을 다시 확인한다.

## 필요한 구간만 읽기

작가 모드의 내부 MCP 도구 `context.read`로 원문·초안의 일부를 읽는다. `context.build`에서 받은 `workingFingerprint`를 `expectedSnapshot`으로 보내면 같은 작업 상태인지 확인할 수 있다.

| 원하는 내용 | `context.read` 인수 예시 |
|---|---|
| 연결한 원문에서 특정 앵커 아래의 두 글자 이름 | `{"target":"source","anchor":"passage_intro","terms":["민서"]}` |
| 현재 초안의 첫 20자 | `{"target":"draft","range":{"start":0,"end":20}}` |
| 작업 시작 시점의 특정 리비전 | `{"view":"basis","target":{"entityId":"ent_overview","revisionId":"rev_overview_a"}}` |
| 선택한 baseline에서 둘 중 한 단어가 나오는 위치 | `{"target":"baseline","terms":["부산","항구"]}` |

결과의 `sections`에는 실제 원문과 위치, 본문·구간 지문이 있다. `line`은 1부터, `start`와 검색어 위치는 문서 처음부터 0으로 센다. `end`는 포함하지 않는다. 위치 단위는 유니코드 코드 포인트다. 줄바꿈도 원문 그대로 센다. 범위가 문서 길이를 넘으면 거부하므로 길이를 모를 때는 범위를 생략하고 시작한다.

결과는 최대 12구간, 32 KiB다. `omitted`가 있으면 해당 페이지의 `omitted.next.arguments`를 그대로 사용한다. 검색어와 범위를 바꾸려면 커서를 빼고 새로 조회한다. `BASE_CHANGED`가 발생하면 첫 요약부터 다시 확인한다. [구간 조회 기록과 한계](tasks/015b-section-reads.md)를 참고한다.

## 검증과 미열람 구간 확인

작가 모드에서 다음과 같이 조회한다. 독자·인물 관점의 공개 표현은 원문 열람 내역과 분리한다.

| 목적 | 호출 | 확인할 내용 |
|---|---|---|
| 전체 검증의 요약 | `project.validate({"mode":"summary"})` | `data.summary`의 배포 가능 여부, 차단 진단과 의존성 차단 사유 수, 문맥 오류, 분석 지문 |
| 검증 내역 | `project.validate({"mode":"details"})` | `data.rows`에서 진단·요소 상태·업데이트·순환 요소·문맥 검사를 확인하고 `data.next.arguments`로 이어간다. 기존 `project.validate({})`는 전체를 반환한다. |
| 문서와 필수 근거의 남은 범위 | `context.coverage({})` | `summary`에서 건수를 보고 `rows`의 `read`, `unread`와 `required[].unread`를 확인한다. `next.arguments`로 이어간다. |

`unread`의 각 범위를 같은 `view`에서 `context.read`의 `range`로 요청한다. `target`은 해당 행의 값을, `expectedSnapshot`은 `summary.workingFingerprint`를 사용한다. 열람 범위나 작업이 달라져 `BASE_CHANGED`가 오면 첫 페이지부터 다시 조회한다. 빈 문서는 `summary.empty`로 별도 집계한다. 필수 근거의 `unread`가 `null`이면 지문을 확인할 수 없으므로 재선별한다. `summary.missing`이 남으면 누락 사유도 확인한다.

한 페이지에 담기 어려운 항목은 `fragment.entry`별로 `fragment.part` 순서에 따라 `fragment.json`을 마지막 조각까지 이어 붙인 뒤 JSON으로 해석한다. [검증·열람 계약과 측정 결과](tasks/015e-validation-resume.md)를 참고한다.

## 한 구간만 수정하도록 요청하기

1. **직접 편집**에서 저장된 초안의 구절을 선택하고 **선택 구간으로 요청**을 누른다. 프롬프트에 위치만 적으면 수정 범위가 제한되지 않는다.
2. AI 대화에서 고정 리비전, 시작과 끝 위치, 선택한 구절을 확인한다. 위치는 0부터 세며 끝 위치는 포함하지 않는다. 초안이 바뀌면 다시 선택한다. **구간 해제**는 제한을 없앤다.
3. 요청을 입력하고 실행기를 선택해 **AI 실행**을 누른다. 완료 후 **구간 비교**에서 변경 전후 구절, 실행 전 초안, 제안 원문과 작업본의 열람 범위를 확인한다. Esc로 닫으면 비교 버튼으로 돌아온다. [검토와 통합](MANUAL_WORKFLOW.md)은 별도 단계다.

실행 시작 시 사용자 측에서 `selection`에 고정 리비전과 초안 지문, 허용 범위를 지정한다. 이 실행에서는 `changes.propose`가 구간 수정만 받고 `changes.proposeBatch`는 제공하지 않는다. 로컬 테스트 실행기에 입력한 문구는 선택 영역의 대체문으로 쓰인다.

에이전트는 `context.build({"mode":"brief"})`의 `selection` 안에서 바꿀 범위를 정하고, `context.read`로 해당 초안 구간 전체를 읽어야 한다. 구간 지문이 없으면 범위를 나눠 다시 읽는다. 한 번에 최대 12곳을 바꾼 새 미채택 리비전을 검토할 수 있다. 현재 초안이 바뀌면 새 지문과 위치를 확인하고 다시 선택한다.

## 인물 초안 만들기

설정집을 가져올 때 **소설 인물과 장면 타입 사용**을 선택하면 가져온 프로젝트에 소설 확장 v1이 등록된다. **작업 초안**에서 새 작업을 만들고 인물 초안 생성을 요청할 수 있다.

`context.build`의 `projectExtensions`에 현재 프로젝트의 확장이 표시된다. 에이전트는 `changes.propose`에서 새 요소의 `kind`를 `narrative.character`로 지정하고 `extensions.narrative`에 `profile`과 `initial_state`를 제공한다. `initial_state`에는 정수인 `world_tick`과 `values` 객체가 필요하다. 관계는 실제 리비전의 고정 참조로 저장하며 [원본 PNG](RESUME_AND_TOOLS.md#png-첨부)를 같은 제안에 붙일 수 있다. 기존 요소를 개정할 때는 기존 타입을 유지한다.

## 중단과 재시도

**실행 중단**은 종료 확인 중 상태를 거쳐 결과·조회 근거·상호작용과 checkpoint를 보존한다. 실패·취소·연결 중단 후에는 **보존 지점에서 새 작업 공간 열기**로 새 run을 만든 뒤 지시를 전송한다. 원래 작업 공간은 유지한다. [다른 실행기로 재개](RESUME_AND_TOOLS.md)할 때는 보존한 자료로 새 공급자 세션을 구성한다.

앱 재시작 후 이전 승인을 다시 허용하지 않는다. 실행이 끝났는데 작업 공간 검증이 실패하면 `AGENT_RESULT_INVALID`다. 파일을 수동 삭제하거나 강제 정리하지 말고 안전한 checkpoint에서 새 공간을 열어 차이를 확인한다. 종료 미확인(`AGENT_TERMINATION_UNCONFIRMED`)은 성공/취소로 표시하지 않으며 기존 공간의 통합·정리를 차단한다. OS 프로세스를 별도로 확인해야 한다.

native executable을 직접 실행하며 `.cmd`/`.ps1`은 알려진 npm launcher의 실제 JS 파일만 Node로 실행한다. 임의 shell 문자열은 실행하지 않는다. Windows native만 검증하며 WSL은 지원하지 않는다. worktree가 OS 보안 sandbox라는 뜻은 아니다.

## 여러 자료를 읽고 함께 제안하기

작가 모드에서 에이전트에 “원문에서 인물 6명을 찾아 서로의 관계를 연결하고 초안으로 제안해 줘”처럼 요청할 수 있다. 에이전트가 도구를 선택하므로 작업 범위와 원하는 결과를 명시한다.

- **새 요소 여러 개**를 만들려면 특정 요소에 연결되지 않은 작업으로 시작한다. 특정 리비전에 연결된 작업은 그 리비전을 부모로 삼는 여러 대안을 만든다.
- `entity.getMany`는 한 시점의 리비전 최대 32건을 순서대로 읽는다. 없는 리비전은 해당 항목에만 오류가 표시된다.
- `changes.proposeBatch`는 최대 32개 초안을 함께 검증하고 체크포인트 하나에 보존한다. 항목마다 제안 ID가 생기며 화면의 작업 본문에는 마지막 초안이 보인다. [출처별 제안 검토](MANUAL_WORKFLOW.md#출처별-제안-검토)에서 앞선 제안도 열 수 있다. 검토와 기준 채택은 각각 진행한다. [통합할 제안](MANUAL_WORKFLOW.md#모델-없는-작성과-통합)에서 사용자가 보류·재작업으로 표시한 항목은 후보에서 제외된다.
- 그림은 단건·묶음 모두 한 요청에서 고유 PNG 최대 8장, 합계 8 MiB까지 첨부한다. 같은 그림은 한 번만 센다. [이미지 분할 방법](RESUME_AND_TOOLS.md#이미지가-많을-때)을 따른다.
- 검증 오류가 있으면 그 요청의 초안은 저장되지 않는다. 문제가 있는 항목을 고쳐 다시 요청한다. 응답이 끊겨 저장 여부가 불확실하면 같은 요청 ID와 내용으로 재시도한다.

인물·독자 관점에서는 기존에 허용된 도구만 사용할 수 있다. [일괄 도구 예제와 오류 처리](tasks/014-agent-batches.md)

## 실행 시간과 도구 사용 내역

AI 실행 카드에서 종료 상태와 실행 시간을 확인한다. 사용자의 답변이나 승인 대기 시간도 포함된다. 공급자가 사용량을 보고한 경우 입력·출력 토큰을 표시한다. 한쪽 수치가 없으면 `—`로 표시한다.

이벤트 목록을 열면 도구별 호출 횟수, 실패 횟수, 합계와 최대 시간, 최근 호출별 시간을 밀리초 단위로 볼 수 있다. 예를 들어 조회가 한 번씩 오래 걸리는지, 짧은 조회를 많이 반복하는지 구분할 수 있다. 중간에 실패한 도구를 재시도해 실행이 완료되더라도 실패 횟수는 남는다. 기존 실행은 저장된 항목만 표시한다. [측정 범위와 비교 방법](tasks/012-agent-metrics.md)

## 실제 공급자 시험

모델 없는 `npm run check`, `npm run test:ui`가 먼저다. 실제 모델 사용을 승인한 뒤 다음을 각각 실행한다.

```powershell
npm run build
node dist/tools/agent-smoke.js --provider codex --confirm-model-use
node dist/tools/agent-smoke.js --provider claude --confirm-model-use
```

선택적으로 `--model 이름`을 붙일 수 있다. 기본은 설치 실행기의 모델이다. 임시 `valid-minimal` 프로젝트만 사용하고 모델별 1개 짧은 draft proposal, MCP context/validation, 원본 불변을 검증한다. 120초 초과는 중단하며 질문/추가 권한은 자동 허용하지 않는다. 승인 대기가 생기면 출력된 controlUrl의 인증된 로컬 API에서 실행 기록을 확인하고 해당 requestId에 응답할 수 있다. 알 수 없는 요청을 자동 허용하거나 승인 우회 옵션을 켜지 않는다. 결과와 workspace 경로를 출력하고 보존한다. 실제 프로젝트 통합이나 push는 하지 않는다.

내부 API는 browser cookie/CSRF로, `/mcp/agent_UUID`는 해당 active 실행의 메모리 토큰으로 접근한다. 클라이언트가 프로젝트 root나 다른 run을 고를 수 없다. 토큰 원문은 argv/브라우저/Git에 쓰지 않는다. Claude argv의 MCP 설정에는 환경 변수 참조만 넣고 native 프로세스 환경에서 해석한다. 공급자 오류와 도구 거절은 비밀값을 가린 원문을 접힌 상세 보기에서 확인할 수 있다. 조회 receipt에는 snapshot/source/baseline·Git commit과 정확한 revision 근거를 보존한다. 세션/응답 원문에는 사용자가 보낸 자료가 포함되므로 작업 결과 파일로 취급한다.
