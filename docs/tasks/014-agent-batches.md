# 014 MCP 일괄 조회와 초안 제안

2026-12-14 · [AI 작업 로드맵](012-agent-metrics.md) · [작업 013](013-agent-snapshot-reuse.md)

## 사용 순서

1. 일반 작가 작업에서 `context.build`로 작업 기준과 `workingFingerprint`를 확인한다.
2. 고정 리비전이 여러 개라면 `entity.getMany`로 조회한다. 결과의 각 항목에서 `data` 또는 `code`를 확인한다.
3. `changes.proposeBatch`에 서로 연관된 초안을 묶어 보낸다. 같은 요청 안의 초안은 `temporaryId`로 연결한다. 조회한 기존 설정은 실제 고정 리비전으로 참조한다.
4. 성공 후 후속 쓰기가 있으면 `context.build`로 지문을 갱신한다. `project.validate`로 검토할 내용을 확인한다. 사용자 검토와 통합은 기존 흐름을 따른다.

## entity.getMany

```json
{
  "view": "working",
  "targets": [
    { "entityId": "ent_overview", "revisionId": "rev_overview_a" },
    { "entityId": "ent_port", "revisionId": "rev_port_a" }
  ]
}
```

한 요청에 1~32개를 보낸다. 같은 작업, 기준, 색인 세대에서 한 번에 조회하며 순서와 중복을 보존한다. `view`는 기본 working 또는 고정 basis다. 한 항목이 없으면 `REVISION_NOT_FOUND`, 성공 자료의 누적 JSON 본문이 2MiB 한도를 넘는 항목은 `SOURCE_SIZE_LIMIT`을 돌려준다. 초과 항목은 요청을 나누거나 단건 도구로 조회한다. 공통 응답의 snapshotToken과 조회 근거에는 같은 원본 지문이 사용되며 실제로 반환한 자료만 근거 대상에 기록한다. 조회 중 원본이 바뀌면 전체 요청을 거부한다.

## changes.proposeBatch

아래 예시의 UUID는 요청마다 새로 발급하고 64자리 0은 실제 작업 지문으로 바꾼다. 특정 원본에 연결하지 않은 작업을 가정한다.

```json
{
  "requestId": "8b960733-5123-4a31-a4fd-94e5659a46ce",
  "expectedSnapshot": "0000000000000000000000000000000000000000000000000000000000000000",
  "items": [
    {
      "temporaryId": "navigator",
      "title": "항해사",
      "body": "북항에서 항해를 배웠다.",
      "references": [{
        "reference_id": "ref_home",
        "relation": "related_to",
        "propagation": "none",
        "update_policy": "pinned",
        "target": { "temporaryId": "port" }
      }]
    },
    { "temporaryId": "port", "title": "북항", "body": "북쪽 교역로의 출발점이다." }
  ]
}
```

각 항목의 `temporaryId`는 소문자 영문자로 시작하고 소문자·숫자·밑줄·하이픈으로 구성한 256자 이내의 요청 내 고유 키다. 모든 ID를 먼저 할당하므로 뒤에 나오는 항목도 참조할 수 있다. 임시 키는 최상위 `references[].target`에서만 해석한다. 실제 리비전 파일에는 고정된 `entity_id`와 `revision_id`가 저장된다. 응답의 `items`는 요청 순서대로 임시 키와 실제 요소·리비전·제안 ID를 연결한다.

- 새 요소는 기본 document이며 프로젝트가 지원하는 kind, extensions, scope, tags를 지정할 수 있다. 원본이 연결된 작업은 모든 항목이 같은 원본을 개정한다. 종류를 바꾸거나 항목별로 다른 부모를 지정할 수 없다. 생략한 참조·확장·범위·태그는 부모에서 상속한다.
- 서버의 요청 크기 한도는 2MiB다. 항목당 PNG 8개까지 실행 시작 시점에 존재한 파일을 경로와 대체 텍스트로 지정한다. 014 당시의 고유 이미지 합계 한도는 64 MiB였다. [017](017-streaming-memory.md)부터는 한 요청에 고유 PNG 8장·합계 8 MiB까지 허용한다. 동일 이미지의 저장 경로는 한 번만 쓴다.
- 검증과 저장은 요청 단위다. 항목별로 독립된 제안을 생성하되 작업 잠금·쓰기 저널·체크포인트는 공유한다. 유효성 검사에서 거부되면 이전 성공 요청은 보존하고 이번 요청은 쓰지 않는다. 저장 중 중단은 기존 저널 복구 절차를 따른다.
- 항목을 특정할 수 있으면 오류에 0부터 시작하는 `itemIndex`를 포함한다. 중복 키는 `DUPLICATE_CHANGE`, 미정의 임시 참조는 `REVISION_NOT_FOUND`다. `BASE_CHANGED`에서는 현재 초안을 다시 확인한다. 같은 ID로 다른 제안을 보내면 `REQUEST_ID_REUSED`가 발생한다. 응답 유실 후 동일 내용으로 재시도하면 저장한 실제 ID를 돌려주며 새 체크포인트를 만들지 않는다.
- 제한 관점에는 두 도구를 등록하지 않는다. 제안에 승인이나 채택 필드를 넣을 수 없다. 제안별 검토는 [016B](016b-proposal-review.md), 선택·보류는 [016C](016c-selective-integration.md)에서 다룬다.

## 성능 실험

Windows, Node 24.21.0, npm 11.19.0에서 아래 명령을 한 번에 하나씩 실행한다. 인물 6명, 원본 PNG 6장, 인접 인물 간 고정 참조 5건을 생성한다. 합성 원문 가져오기, 작업 생성, 에이전트 도구 호출, 검토와 통합, 이미지 확인을 수행한다. 외부 모델은 호출하지 않는다.

```powershell
npm run build
npm run bench:sourcebook -- --entities 100 --revisions 3 --characters 6
npm run bench:sourcebook -- --entities 100 --revisions 3 --characters 6 --batch
```

두 방식 모두 초안 6건을 확인하고 통합 후 첫 PNG의 원본 해시를 대조한다. 에이전트 경과 시간은 실행 시작 응답부터 종료 상태 확인까지이며 0.5초 간격 상태 조회가 포함된다. 실제 모델이 선택하는 호출 횟수와 추론 시간은 별도 측정이 필요하다.

### 최종 빌드 측정

전체 테스트 종료 후 개별 방식과 일괄 방식을 한 번씩 순서대로 실행했다. 두 방식 모두 설정집 통합과 이미지 확인을 통과했다.

| 항목 | 개별 | 일괄 |
|---|---:|---:|
| MCP 호출 | 18회 | 6회 |
| 리비전 3개 조회 합계 | 2.567초 | 0.861초 |
| 초안 6개 제안 합계 | 35.322초 | 9.986초 |
| MCP 도구 시간 합계 | 52.728초 | 16.786초 |
| 에이전트 경과 시간 | 60.619초 | 24.862초 |
| 계측 단계 시간 합계 | 91.465초 | 53.001초 |
| 통합 diff | 76,504바이트 | 51,542바이트 |
| 최대 상주 메모리 | 801MiB | 1,355MiB |

에이전트 경과 시간은 59.0% 줄었다. 계측 단계 합계는 각 단계의 시간을 더한 값으로 준비와 정리까지 포함한 전체 실행 시간과 다르다. 최대 상주 메모리는 554MiB 늘었다. 이 측정만으로 메모리 증가 원인이나 최대 32개 요청의 성능을 일반화할 수 없다. 이미지가 많고 메모리 여유가 작으면 묶음을 나눈다. 후속 실험에서 원본 PNG 크기와 항목 수를 따로 바꿔 메모리 증가 구간을 측정한다.
