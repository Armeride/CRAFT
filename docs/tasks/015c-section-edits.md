# 015C 구간 수정 제안

2026-12-19 · [CRAFT 에이전트 개선 계획](../AGENT_ROADMAP.md) · 작업 기준 `8fc5847` · 구현 · 다음 작업 [015D](015d-evidence-selection.md)

작가가 기존 요소 하나에서 지정한 구간만 바꿔 새 미채택 리비전으로 제안한다. [015B 구간 조회](015b-section-reads.md)에서 읽은 범위, [015A](015a-brief-context.md)의 변경 범위와 사용자가 허용한 수정 범위는 각각 구분한다.

## 구현 순서와 인수 기준

1. 화면 연결 전에는 모의 작업으로 수정 허용 구간을 명시한다. 대상이 없거나 범위가 지정되지 않으면 부분 수정을 보류한다. 기존 전문 제안과 관점 제한은 유지한다.
2. `changes.propose`의 구간 수정 입력을 설계한다. 작업 잠금 안에서 현재 작업 지문, 고정 리비전, 초안과 각 구간의 지문을 검증한다. 겹치거나 허용 범위를 벗어난 편집, 잘린 입력, 위치가 달라진 구절, 앵커 변경은 거부한다.
3. 현재 초안에 수정안을 적용한다. 구간 밖의 바이트와 사용자가 이미 편집한 부분을 보존한다. 변경 구간 앞에 이모지가 있거나 줄바꿈이 CRLF인 자료도 시험한다.
4. 같은 요청을 재전송해도 제안은 한 건이어야 한다. 검증 실패와 중단 뒤 재개 시 원문·초안·채택 상태를 확인한다. 사용자가 직접 검토하고 통합하는 절차를 유지한다.

## 작가 실행에서의 사용 예

현재 초안이 `🌊민서의 초안`이고 사용자가 `민서`를 선택한 경우를 예로 든다. 위치는 원문에서 0부터 세는 유니코드 코드 포인트이며 끝 위치는 제외한다. 이모지 하나가 첫 번째 코드 포인트이고 CRLF는 두 개다.

1. 사용자 측에서 `GET /api/runs/:id/draft`로 초안과 출처를 확인한다. `POST /api/runs/:id/agents`의 기존 시작 인수에 `selection`을 추가한다. 아래 지문 자리에는 응답의 실제 `digest`를 사용한다.

   ```json
   {
     "selection": {
       "entityId": "ent_overview", "revisionId": "rev_overview_a",
       "draftDigest": "<현재 초안 지문>", "start": 1, "end": 3
     }
   }
   ```

2. 에이전트가 `context.build({"mode":"brief"})`에서 허용 범위를 확인한다. `context.read({"target":"draft","range":{"start":1,"end":3}})`로 해당 구간을 읽는다. 필터·커서 없이 지정한 초안 범위를 한 페이지에 모두 담은 경우에만 `rangeDigest`가 나온다. 페이지가 잘리면 범위를 나눠 다시 읽는다. 검색 결과와 요약, 원본 리비전 조회로는 이 조건을 충족할 수 없다.
3. 같은 작업 지문으로 읽은 범위 1~12개를 한 번에 `changes.propose`로 보낸다. `edits[].digest`에는 각 구간의 `rangeDigest`가 들어간다. 현재 초안의 좌표로 모든 위치를 지정한다.

   ```json
   {
     "requestId": "97bc9775-f488-4928-a616-96a0bf154e69",
     "expectedSnapshot": "<조회한 workingFingerprint>",
     "draftDigest": "<현재 초안 지문>",
     "edits": [
       { "start": 1, "end": 3, "digest": "<조회한 rangeDigest>", "replacement": "연우" }
     ]
   }
   ```

4. 성공하면 `🌊연우의 초안`이 현재 초안과 새 미채택 리비전에 저장된다. 부모 리비전의 제목·참조·확장·범위·태그를 유지한다. 기존 리비전과 baseline 선택은 그대로 둔다. 제안 검토와 통합은 기존 사용자 절차를 따른다.

## 권한과 실패 처리

범위와 읽기 기록을 분리한 이유는 [ADR-019](../adr/019-selected-draft-edits.md)에 기록했다.

- [실행 시작](../../packages/agent-core/src/service.ts)에서 선택을 작업, baseline, 고정 리비전, 현재 초안과 연결한다. [MCP 도구](../../packages/agent-core/src/knowledge.ts)에서 이 선택을 지정하거나 변경할 수 없다. 선택한 실행에서는 전문·메타데이터·첨부·묶음 제안을 차단한다. 선택이 없는 작가 실행은 기존 전문과 묶음 제안을 유지한다. 제한 관점은 읽기 전용이다.
- [작업 잠금](../../packages/tasks/src/service.ts) 안에서 [구간 검사](../../packages/tasks/src/section-edits.ts)를 수행한다. 실행에 고정한 원문과 메타데이터, 작업의 원본 연결 파일, 작업 및 초안 지문이 다르면 `BASE_CHANGED`로 거부한다. 같은 내용이 다른 위치에 반복돼도 대체할 위치를 추측하지 않는다. 범위 이탈은 `EDIT_SCOPE_FORBIDDEN`, 정확한 열람 근거가 없으면 `EDIT_READ_REQUIRED`다.
- 비어 있지 않은 범위만 지정한다. 빈 대체문은 삭제다. 겹친 구간, CRLF를 나누는 경계, 명시 앵커를 건드리거나 새로 만드는 편집, 변화 없는 본문을 거부한다. 하나라도 실패하면 후보 전체를 저장하지 않는다.
- [제안 저장](../../packages/tasks/src/manual.ts)은 같은 요청 ID와 동일한 입력을 재전송할 때 기존 결과를 반환한다. 같은 ID로 내용을 바꾸면 `REQUEST_ID_REUSED`다. 성공 뒤 달라진 초안을 다시 수정하려면 사용자가 새 초안의 위치와 지문을 확인해 새 실행을 시작한다. 이전 실행의 읽기 기록이나 체크포인트가 다음 실행에 수정 권한을 부여하지 않는다.

## 검증 범위

2026-12-19 Windows에서 `npm run check:fast`, `npm run check`(Vitest 34파일 255건), `npm run check:security`와 `git diff --check`를 통과했다. `npm run lint:prune`으로 제안 결과의 식별자 검사 후 불필요해진 ESLint 예외 8건을 제거했다.

추가로 최대 14만 자의 합성 초안 120개에서 1~12개 구간을 역순으로 제안했다. 구간 조회와 수정안 생성 함수를 직접 호출해 총 780곳의 삭제·교체 결과를 예상한 UTF-8 바이트와 대조했다. 이 비교는 메모리에서 수행했으며 Git 저장과 재개는 아래 통합 시험에서 확인했다.

[구간 단위 시험](../../packages/tasks/src/section-edits.test.ts)은 이모지·CRLF·동일 구절·앵커·사용자 수정 보존과 지문 불일치를 확인한다. [읽기 시험](../../packages/agent-core/src/section-read.test.ts)에서는 잘린 페이지와 필터 조회를 제외한다. [실행기 시험](../../packages/agent-core/src/service.test.ts)에서 재전송, 취소 뒤 체크포인트 재개와 채택 상태를 검사한다. [HTTP 시험](../../apps/server/agents.test.ts)은 선택 전달과 MCP 도구 제한을 검증한다.

모의 실행기의 선택 작업은 사용자 입력을 선택한 한 구간 전체의 대체문으로 사용한다. 해당 구간을 한 번에 읽을 수 없으면 중단한다. 실제 화면 선택과 부분 diff는 [016A](016a-passage-review.md)에서 연결했다.
