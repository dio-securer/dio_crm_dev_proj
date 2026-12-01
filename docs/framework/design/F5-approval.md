# F5 결재·알림 설계 (초안, 2026-12-01)

dio 가 F5 정의를 승인했다(2026-12-01T02:15Z, 카드 "추천대로 승인"). 정의는 [F5-definition](F5-definition.md) 에 있다. 이 글은 구현 전에 읽고 승인할 상세 설계다. 코드는 아직 없다.
유형은 C(새 능력)다. 아래 "dio 가 정할 것"을 확인한 뒤에 만든다. 코드를 끝까지 따라가 보지 못한 곳에는 "(확인 안 됨)"이라고 적었다.

## 지금 있는 것

- **admin 계약**(`packages/contracts/src/admin/schemas.ts`):
  - `APPROVAL` 은 `policies[{id, priority, condition, routeKey}]` 와 `routes[{key, steps[{id, order, mode(SEQUENTIAL·ALL·ANY), approvers[{type(MEMBERSHIP·ROLE), key}], dueBusinessDays, alternateMembershipId?}]}]` 다.
  - `NOTIFICATION` 은 `events[{eventKey, recipientSelector, channels(IN_APP·EMAIL), templateKey}]` 와 `templates[{key, locale, text}]` 다.
  - 둘 다 개체 이름(`entity`)이 없고, 흐름 전이와 이어지는 자리도 없다.
- **admin 데모 엔진**(`admin/approval-engine.ts`, `notification-engine.ts`, `notification-runtime.ts`):
  - 메모리 저장소 위의 목업이다. 실제 DB 와 엔진 개체에는 이어지지 않는다.
  - 그래도 쓸 만한 방식이 있다. 정책은 조건이 맞는 것 중 `priority` 가 큰 것이 이긴다. 요청할 때 정의를 그대로 복사해 둔다(`definitionSnapshot`). 기안자는 자기 요청을 결재할 수 없다. 알림을 보낼 때 받는 사람의 권한을 다시 본다(`notificationRecipientAllowed`).
- **권한 목록:** `approval.read`, `approval.decide`, `notification.read` 가 이미 있다. F5 는 이것들을 쓰지 않는다(아래 "권한").
- **옛 결재:** 활동 결재선 화면(`backend/src/modules/activity/approval-route.controller.ts`, `crm_approval_route`)과 활동보고·직출 결재(`customization/domain-approvals.ts`)가 있다. 이 화면은 지점·본부 결재자를 표에 손으로 적는다. 동결 구역이라 건드리지 않는다.
- **옛 알림 표:** `crm_notification`(`001_phase1_foundation.sql`)이 있다. 사용자 번호(bigint), 한 언어로 다 만든 제목·본문, `read_at` 을 가진다. 옛 결재가 여기에 쓰고, `/api/notifications` 가 최근 100건을 읽는다.
- **엔진 흐름(F4):**
  - 상태는 전이에 붙은 동작으로만 바뀐다(`packages/engine/src/records/workflow.ts`).
  - 동작은 한 트랜잭션에서 기록을 `getForUpdate`(UPDLOCK)로 잠근 뒤 조건과 전이를 다시 보고 단계를 돌린다(`backend/src/modules/engine-api/engine-actions.ts`).
  - 수정도 잠근 뒤 확인한다(`engine-writes.ts`).
- **변경 이력:** `crm_record_change` 는 처음 쓸 때 `IF OBJECT_ID ... CREATE TABLE` 로 만들어진다. `changed_by` 는 실행한 사람(`scope.actor`)이다(`backend/src/database/crm-record-changes.ts`).
- **조직도(F3-2):**
  - 엔진은 ERP 에서 가져와 승인된 마지막 스냅숏을 쓰고, 없으면 `metadata/security/org/` 조직도를 쓴다(`org-chart-snapshots.ts`, `secureActor`).
  - 조직장은 `crm_org_head` 에서 와서 `OrgUnit.headUserId` 가 된다.
  - DB 에서는 조직장도 자기가 맡은 조직의 사람(`crm_user.organization_id`)이다(`seed-virtual-erp-org.mjs`). 메타데이터 조직도에서는 조직장이 `members` 에 없다.
- **역할:** 토큰의 역할은 `crm_user_role` 에서 온다(`auth.service.ts`). 가상 조직(회사 -1) 사용자에게는 역할 행이 없다. 실증 스크립트는 역할을 코드에서 직접 준다(`run-f3-check.mjs`).
- **리드:** 흐름이 켜져 있다. `exclude`(권한 `lead.status.change`, 사유 필수)와 `revert_to_*` 셋(권한 `lead.status.revert`, 사유 필수)이 있다. `lead.status.revert` 는 `lead_manager` 권한 세트에만 있다. 행 권한은 `own`, `members`, `subtree`(ownerField `owner_name`)다.

## 결재란 무엇인가 (설정에서)

결재는 **전이 동작에 붙는 정책**이다. 동작과 흐름은 그대로 두고, "이 동작은 이 결재선을 거쳐야 한다"를 따로 적는다.

### `metadata/objects/<개체>/approval.json`

```json
{
  "entity": "lead",
  "policies": [
    {
      "id": "lead_exclude_revert",
      "priority": 10,
      "actionKeys": ["exclude", "revert_to_new", "revert_to_first_visit", "revert_to_keyman_meeting"],
      "condition": { "op": "not", "arg": { "op": "isEmpty", "field": "status" } },
      "routeKey": "unit_head"
    }
  ],
  "routes": [
    {
      "key": "unit_head",
      "steps": [
        { "id": "head", "order": 1, "mode": "SEQUENTIAL", "approvers": [ { "type": "ORG_HEAD", "key": "requester" } ], "dueBusinessDays": 0 }
      ]
    }
  ]
}
```

- **형식:** admin `APPROVAL` 을 `.extend` 로 넓힌 `objectApprovalSchema` 다(`packages/contracts/src/metadata/schemas.ts`). F3 의 `engineActionSchema` 가 admin ACTION 을 넓힌 것과 같은 방법이다. admin `payloadSchemas.APPROVAL` 자체는 바꾸지 않는다.
- **그대로 쓰지 못하는 이유:** admin APPROVAL 에는 세 가지가 없다. 그래서 세 가지만 더한다.
  1. `entity`: 어느 개체의 결재인지.
  2. 정책의 `actionKeys`: 어느 전이 동작에 붙는지. admin 은 문서 한 종류만 다루는 데모라 이 자리가 없다.
  3. 결재자 종류 `ORG_HEAD`: 정의 결정 2 의 "기안자 조직의 조직장"이다. 이것을 `ROLE` 로 흉내 내면, 같은 역할(예: 모든 지점장)을 가진 사람 누구나 결재자가 되어 버린다.
- **정책 고르기:**
  - 동작을 실행할 때 그 동작이 `actionKeys` 에 든 정책 가운데 조건이 맞는 것을 고른다.
  - 조건은 잠근 기록의 값으로 본다. 둘 이상 맞으면 `priority` 가 큰 것이 이긴다(admin 과 같다).
  - 맞는 정책이 없으면 결재 없이 지금처럼 바로 실행한다.
  - 조건 형식은 지금 있는 것(깊이 5, 50개)뿐이다. "언제나"는 `not isEmpty status` 처럼 적는다.
- **F5 에서 받는 것(그 밖은 불러올 때 오류):**
  - `mode` 는 `SEQUENTIAL` 만, 단계마다 결재자 하나만.
  - 결재자 종류는 `ORG_HEAD` 만(dio 결정 4). 키 `requester` 는 기안자 조직의 조직장이다. 키 `next` 는 앞 단계 결재자 조직의 위 조직장이다(두 단계 결재용. 리드는 쓰지 않는다).
  - `dueBusinessDays` 는 0 만(시간 자동화는 범위 밖). `alternateMembershipId` 는 둘 수 없다.
  - `MEMBERSHIP` 은 받지 않는다. 엔진에는 소속(membership)이라는 개념이 없다.
- **흐름과의 관계:** `actionKeys` 의 동작은 그 개체의 켜진 흐름의 어느 전이에 붙어 있어야 한다. 정의서가 "전이에 결재선 붙이기"라고 했기 때문이다. 상태를 바꾸지 않는 동작이나 흐름 밖의 동작에는 결재를 붙이지 않는다.
- **덮어쓰기(overlay):** APPROVAL 은 `OVERLAY_DOMAINS` 에 넣지 않는다. 회사마다 다른 결재는 나중에 정한다. 코드는 회사 이름으로 갈라지지 않는다(G06).

### 불러올 때 하는 검사 (F5-1)

새 파일 `check-approval.ts` 에서 한다. `check-object.ts` 는 이미 14371바이트라 넣지 않는다.

| 코드 | 뜻 |
| --- | --- |
| `R01` | `entity` 가 파일 자리의 개체와 다르거나 없다(지금 코드를 다시 쓴다) |
| `R07_UNKNOWN_ACTION` | `actionKeys` 에 그 개체의 엔진 동작이 아닌 것이 있다 |
| `R02`, `R10_OPERATOR_TYPE` | 정책 조건에 없는 필드가 있거나 비교가 맞지 않는다(`checkCondition` 을 다시 쓴다) |
| `R08_DUPLICATE_KEY` | 정책 id, 결재선 key, 단계 id·order 가 겹친다 |
| `B01_APPROVAL_NOT_TRANSITION` | 동작이 켜진 흐름의 전이에 붙어 있지 않다 |
| `B02_APPROVAL_UNKNOWN_ROUTE` | 정책의 `routeKey` 가 `routes` 에 없다 |
| `B03_APPROVAL_UNSUPPORTED` | F5 가 받지 않는 값이다(mode, 결재자 수·종류·키, 기한, 대결재자). 메시지에 어느 칸인지 적는다 |
| `B04_APPROVAL_PRIORITY_TIE` | 한 동작에 붙은 정책 둘의 `priority` 가 같다(어느 것이 이길지 모른다) |
| `B05_APPROVAL_FIRST_STEP` | 첫 단계의 결재자 키가 `requester` 가 아니다(`next` 는 앞 단계가 있어야 뜻이 있다) |

### `metadata/notifications.json`

admin `NOTIFICATION` 을 **그대로** 쓴다.

```json
{
  "events": [
    { "eventKey": "APPROVAL_REQUESTED", "recipientSelector": "APPROVER", "channels": ["IN_APP"], "templateKey": "engine.notification.approval_requested" },
    { "eventKey": "APPROVAL_APPROVED", "recipientSelector": "REQUESTER", "channels": ["IN_APP"], "templateKey": "engine.notification.approval_approved" },
    { "eventKey": "APPROVAL_REJECTED", "recipientSelector": "REQUESTER", "channels": ["IN_APP"], "templateKey": "engine.notification.approval_rejected" },
    { "eventKey": "APPROVAL_CANCELLED", "recipientSelector": "APPROVER", "channels": ["IN_APP"], "templateKey": "engine.notification.approval_cancelled" },
    { "eventKey": "RECORD_STATE_CHANGED", "recipientSelector": "RECORD_OWNER", "channels": ["IN_APP"], "templateKey": "engine.notification.record_state_changed" }
  ],
  "templates": []
}
```

- **문구:** `templateKey` 는 용어(TERM) 키다. 글은 `metadata/terms/<언어>/engine.json` 에 두고, 두 언어 번역이 있는지는 R04 가 본다. 그래서 F5 에서 `templates` 는 비워 둔다. 문구가 두 곳에 나뉘지 않게 하려는 것이다.
- **문구 안의 자리:** `{actor}`(한 사람 이름), `{object}`(개체 이름), `{action}`(동작 이름), `{state}`(도착 상태 이름). 기록 필드 값은 넣지 않는다. 받는 사람이 그 필드를 못 볼 수 있기 때문이다.
- **글로 만드는 때:** 저장할 때가 아니라 읽을 때, 읽는 사람의 언어로 만든다.
- **파일이 없으면** 알림이 없다(닫힌 기본값).
- **검사:**

| 코드 | 뜻 |
| --- | --- |
| `N01_NOTIFICATION_UNKNOWN_EVENT` | 사건 이름이 위 다섯 가지가 아니다 |
| `N02_NOTIFICATION_RECIPIENT` | 받는 사람이 그 사건에 맞지 않는다. REQUESTED·CANCELLED 는 APPROVER, APPROVED·REJECTED 는 REQUESTER, RECORD_STATE_CHANGED 는 RECORD_OWNER |
| `N03_NOTIFICATION_UNSUPPORTED` | `EMAIL` 이 있거나 채널이 비어 있거나 `templates` 가 비어 있지 않다 |
| `R08` | 같은 사건이 두 번 있다 |
| `R04` | 문구 번역이 없다 |

### 넓히기 검사 (dio 결정 3)

- **D09_APPROVAL_REMOVED:** 기준에서 결재가 붙어 있던 (개체, 동작)이 지금은 결재가 없거나 그 정책의 조건이 바뀌면 `diffBundles` 의 오류가 된다. 결재를 빼면 더 많은 사람이 승인 없이 할 수 있게 되므로 D05·D07·D08 과 같이 넓히기로 본다.
  - `wideningOf` 가 `{ file, to }` 를 내준다. 게시할 때 확인(`acknowledged`)이 있어야 하고, PR 에서는 `guard-raises.json` 의 P6 선언이 있어야 한다.
  - 결재를 새로 붙이는 것은 좁히기라 그냥 통과한다.

## 엔진이 지키게 하는 법

### 결재 대기란: 새 상태가 아니라 잠금

- 결재가 붙은 동작을 실행하면 **기록은 바뀌지 않는다.** 대신 결재 요청 행이 하나 생긴다.
- 기록은 원래 상태(예: FIRST_VISIT)에 그대로 있다.
- 흐름에 "결재 대기" 상태를 넣지 않는 이유는 세 가지다.
  - 상태 코드 묶음과 흐름 지도를 고쳐야 한다(W03).
  - 반려하면 원래 상태로 돌아가는 전이를 따로 만들어야 한다.
  - 정의 결정 "반려하면 원래 상태로 남는다"는 아예 바꾸지 않는 것이 가장 쉽고 안전하다.
- 열린(PENDING) 요청이 있는 기록은 **잠긴다.**
  - 수정(`PATCH`), 모든 엔진 동작(결재가 없는 동작도), 두 번째 결재 요청은 409 `APPROVAL_PENDING` 이다.
  - 확인은 트랜잭션 안에서 기록을 `getForUpdate` 로 잠근 뒤에 한다. 기록에 쓰는 모든 길(`updateRecord`, `runEngineAction`)이 먼저 그 행을 잠그므로, 요청 만들기와 수정이 엇갈리지 않는다.
  - 다른 기록이 이 기록을 참조하는 것(예: 활동의 `lead_ref`)은 막지 않는다.
- 지금 할 수 있는 동작 목록(`GET .../actions`)은 잠긴 기록에 `actions: []` 와 `pending` 정보를 준다.

### 결재 요청 (동작 실행 길 안에서)

1. 트랜잭션 전: 지금과 같다. 기록 고치기 권한, 동작 권한·기능 스위치, 입력 검사, 복사하는 필드 읽기, 참조 입력 확인. 결재자를 찾을 조직도(`charts.approved`)도 미리 읽는다.
2. 트랜잭션 안: 기록을 잠그고 아래를 순서대로 본다.
   - 열린 요청이 있으면 409 `APPROVAL_PENDING`.
   - 동작 조건(409 `ACTION_CONDITION`), 전이·guard(400 `TRANSITION_NOT_ALLOWED`).
   - 결재 정책을 고른다. 없으면 지금처럼 단계를 돌린다(끝).
   - 있으면 단계 값을 **쓰지 않고 검사만** 한다(`stepValues`, 참조 입력 확인). 사유가 빠진 것 같은 오류를 요청할 때 바로 알리려는 것이다.
   - 결재자를 찾는다(아래). 못 찾으면 409 `APPROVER_NOT_FOUND` 이고 아무것도 쓰지 않는다.
   - 요청 행과 단계 행을 쓰고, 첫 결재자에게 알림을 쓴다. 같은 트랜잭션이다.
3. 답은 `{ id, values, created: {}, approval: { requestId, status: "PENDING", approver } }` 다. `values` 는 바뀌지 않은 기록이다.

### 결재자 찾기 (기안자 조직의 조직장)

- **조직도:** 행 권한과 같은 것을 쓴다. ERP 에서 가져와 승인된 마지막 스냅숏이고, 없으면 메타데이터 조직도다. 사용자 id 는 대소문자를 가리지 않는다(F3-2).
- **`requester`:**
  1. 기안자가 속한 조직(`members`)의 `headUserId` 다.
  2. 기안자가 조직도에 없으면 거절한다.
  3. 그 조직에 조직장이 없으면 거절한다(정의 결정 2). 위로 올라가지 않는다.
  4. 조직장이 기안자 자신이면 바로 위 조직의 조직장으로 간다(dio 결정 1 (가)). 위 조직이 없거나 그 조직에 조직장이 없으면 거절한다.
  5. 메타데이터 조직도처럼 조직장이 `members` 에 없을 때는, 기안자가 장인 조직을 기안자의 조직으로 본다.
- **`next`:** 앞 단계 결재자 조직의 위 조직장이다. 같은 사람이 두 번 나오거나 기안자가 나오면 거절한다.
- **자기 결재 금지:** 위 규칙으로 기안자는 결재자가 되지 않는다. 결재할 때도 "결재하는 사람 ≠ 기안자"를 다시 본다(403 `SELF_APPROVAL`).
- **언제 정하나:** 결재자는 요청할 때 정해 단계 행에 적는다. 그 뒤에 조직도가 바뀌어도 그 요청의 결재자는 바뀌지 않는다. 조직장이 바뀌면 기안자가 회수하고 다시 요청한다.
- 결재자를 찾는 일은 엔진 순수 함수다(`packages/engine/src/approvals/approvers.ts`). DB 를 보지 않는다.

### 승인

1. 트랜잭션 전:
   - 요청을 읽는다. 부르는 사람이 지금 단계의 결재자가 아니면 403 `NOT_APPROVER` 다. 요청 자체를 볼 수 없으면 404 `APPROVAL_NOT_FOUND` 다.
   - 결재자가 그 기록을 읽을 수 있는지 연다(`open(결재자, 개체, 'read')`). 결재자 권한은 그 사람의 로그인 토큰에서 온다.
   - 마지막 단계라면 **기안자**를 다시 만든다. 사용자 id 는 요청 행에서, 역할은 요청할 때 저장해 둔 것에서 가져온다. 권한 세트·조직도는 지금 게시된 것을 쓴다.
   - 그 기안자로 동작 준비(권한, 기능, 저장해 둔 입력, 필드, 참조)를 다시 한다.
2. 트랜잭션 안: **기록 먼저, 그다음 요청** 순으로 잠근다(모든 결재 길이 같은 순서라 서로 막히지 않는다). 그리고 다시 본다.
   - 요청이 아직 PENDING 이고, 이 단계가 지금 단계이고, 결재자가 부르는 사람인가. 아니면 409 `APPROVAL_NOT_PENDING`.
   - 잠근 기록이 결재자의 행 권한 안에 있는가.
   - 마지막 단계라면: 동작 조건, 지금 상태가 요청한 때의 `from` 이고 전이 guard 가 맞는가, 기안자의 행 권한 안인가. 그다음 단계를 **지금 있는 실행 코드 그대로** 돌리고(`transitionLanded` 까지), 요청을 APPROVED 로 닫는다.
   - 마지막이 아니면 이 단계를 APPROVED 로, 다음 단계를 PENDING 으로 바꾸고 다음 결재자에게 알린다.
   - 하나라도 틀리면 409 와 원래 코드(`ACTION_CONDITION`, `TRANSITION_NOT_ALLOWED`, `ACTION_DENIED`)를 돌려주고 모두 되돌린다. 요청은 PENDING 으로 남는다. 결재자는 반려할 수 있고 기안자는 회수할 수 있다.
3. 게시된 설정이 트랜잭션 중에 바뀌면 지금처럼 503 `PUBLISHED_METADATA_CHANGED` 다.
4. **변경 이력:** 전이는 기안자 이름으로 남는다(`changed_by` = 기안자). 누가 승인했는지는 결재 기록에 남고, 기록 상세 결재 패널에 보인다. 기안자가 한 일을 결재자가 허락한 것으로 보기 때문이다. 바꾸려면 dio 가 말해 달라.

### 반려와 회수

- **반려:** 지금 단계의 결재자만 한다. 사유가 필수다(공백 제외 1–500자, 없으면 400 `INVALID_DECISION_INPUT`). 기록·요청 순으로 잠그고 다시 본 뒤 단계와 요청을 REJECTED 로 닫는다. 기록은 그대로이고 잠금이 풀린다. 기안자에게 알린다.
- **회수:** 기안자만, PENDING 일 때만 한다. 사유는 적어도 되고 안 적어도 된다. 요청은 CANCELLED, 열린 단계도 CANCELLED 가 된다. 잠금이 풀리고 결재자에게 알린다.
  - 기안자가 그 사이 기록을 볼 권한을 잃었어도 회수할 수 있다. 이때 기록 행은 권한 조건 없이 잠그기만 하고 값은 돌려주지 않는다.
- **다시 요청:** 반려·회수 뒤에는 새 요청을 만들 수 있다. 지난 요청은 기록으로 남는다.
- 두 번 승인하거나, 승인과 회수가 함께 오면 나중 것이 409 `APPROVAL_NOT_PENDING` 이다.

### 흐름·결재가 꺼져 있을 때

- 흐름이 꺼진 개체(`enabled:false`)는 전이가 없다. B01 때문에 결재가 붙은 동작도 없다. 지금처럼 움직인다.
- `approval.json` 이 없으면 아무것도 바뀌지 않는다(ADR 0004).

## 저장 표

엔진 표는 지금처럼 처음 쓸 때 `IF OBJECT_ID(...) IS NULL CREATE TABLE` 로 만들고, 같은 트랜잭션에서 쓴다(`crm_record_change` 와 같은 방법). 마이그레이션 SQL 파일은 만들지 않는다. 코드는 `backend/src/database/crm-approvals.ts`, `crm-engine-notifications.ts`(G07 허용 계층)에 둔다.

| 표 | 열(요지) |
| --- | --- |
| `crm_approval_request` | `id` PK, `company_id`, `object_key`, `record_table`, `record_id`, `action_key`, `from_state`, `to_state`, `inputs_json`(사유 등 저장해 둔 입력), `policy_id`, `route_json`(결재선과 정해진 결재자), `requester`, `requester_roles_json`, `version_id`(요청한 때의 게시 버전), `status`(PENDING·APPROVED·REJECTED·CANCELLED), `current_step`, `requested_at`, `closed_at`, `closed_by`. 색인은 (`company_id`, `record_table`, `record_id`, `status`), (`company_id`, `requester`, `status`). |
| `crm_approval_step` | `id` PK, `company_id`, `request_id`, `step_no`, `step_key`, `approver`, `status`(WAITING·PENDING·APPROVED·REJECTED·CANCELLED), `decided_at`, `comment`. 색인은 (`company_id`, `approver`, `status`). |
| `crm_engine_notification` | `id` PK, `company_id`, `recipient`, `event_key`, `object_key`, `record_table`, `record_id`, `request_id`(없을 수 있음), `actor`, `params_json`, `created_at`, `read_at`. 색인은 (`company_id`, `recipient`, `read_at`, `id`). |

- 사용자 id 는 크게 쓴 public id 로 저장한다. 비교할 때 대소문자를 가리지 않는다.
- 기록은 이력처럼 물리 표 이름(`record_table`)으로 묶는다. 잠금 확인은 `record_table` + `record_id` 로 한다.
- 열린 요청이 하나뿐이라는 것은 기록 행 잠금으로 지킨다. SQL Server 의 조건부 유일 색인은 덧붙일지 구현할 때 정한다. SQLite 가짜가 그것을 받는지는 확인 안 됨.
- **옛 `crm_notification` 을 쓰지 않는 이유:**
  - 한 언어로 다 만든 글을 저장한다.
  - 사용자 번호(bigint)로 묶여 있다.
  - 기록 참조가 없어 읽을 때 행 권한으로 거를 수 없다.
  - 옛 알림 화면은 그대로 둔다. 그래서 한동안 알림 목록이 두 개다(옛 화면, 엔진 화면).
- 알림 지우기(보관 기간)는 F5 에 없다. 표가 계속 커진다. 나중에 정한다.
- 가짜 DB(`backend/test/support/sqlite-db.ts`)는 모르는 SQL 을 거절한다. 새 SQL 은 가짜가 아는 모양(UPDLOCK 힌트, OUTPUT, IDENTITY)으로 쓰고, 모자라면 가짜의 바꿔 쓰기를 늘린다.
- 기록 트랜잭션 `RecordTx`(`crm-obj-store.ts`)에 `approvals`, `notifications` 두 부분을 더한다. 같은 연결과 같은 트랜잭션에서 돈다.

## 권한: 누가 보고 누가 정하나

| 무엇 | 누가 |
| --- | --- |
| 결재 요청 | 그 동작을 바로 실행할 수 있는 사람(기록 고치기, 동작 권한, 기능, 행 권한). 지금과 같은 검사다 |
| 승인·반려 | 지금 단계에 적힌 결재자 한 사람. 요청할 때 정해졌고, 결재할 때 그 기록을 읽을 수 있어야 한다 |
| 회수 | 기안자 |
| 기록의 결재 패널(지난 결재 목록) | 그 기록을 읽을 수 있는 사람 |
| 내 결재함 | 결재할 것: 내가 지금 결재자인 요청. 내가 올린 것: 내가 기안한 요청. 지금 읽을 수 없는 기록의 항목은 숨긴다 |
| 알림 | 받는 사람 본인. 읽을 때 지금 그 기록을 읽을 수 있을 때만 보인다 |

- `approval.decide` 권한을 따로 요구하지 않는다. 결재자는 dio 가 승인한 조직도가 정하기 때문이다. 이 권한을 요구하면 권한 세트를 고쳐야 하고 D08 선언도 생긴다.
- 기안자의 역할은 요청할 때 토큰에서 저장한다. 결재 중에 역할이 바뀌어도 반영되지 않는다(알려진 한계).
  - DB 에서 역할을 다시 읽지 않는 이유: 가상 조직 사용자는 `crm_user_role` 행이 없다. 실제 DB 에 `crm_role` 행이 있는지도 확인 안 됨.
  - 권한 세트와 조직도는 결재할 때 게시된 것을 다시 쓰므로, 권한을 좁히면 바로 반영된다.
- 관리자가 남의 요청을 회수하거나 결재자를 바꾸는 일은 F5 에 없다.

## 알림

| 사건 | 언제 | 받는 사람 |
| --- | --- | --- |
| `APPROVAL_REQUESTED` | 요청할 때, 그리고 단계가 넘어갈 때 | 그 단계 결재자 |
| `APPROVAL_APPROVED` | 마지막 승인 | 기안자 |
| `APPROVAL_REJECTED` | 반려 | 기안자 |
| `APPROVAL_CANCELLED` | 회수 | 그때 단계 결재자 |
| `RECORD_STATE_CHANGED` | 전이가 일어났을 때(바로 실행 또는 마지막 승인) | 기록 담당자 |

- **기록 담당자:** 그 개체 `access.json` 의 첫 `own` 규칙의 `ownerField` 값이다. `own` 규칙이 없으면 이 알림이 없다. 리드는 `owner_name` 이다. 그 값이 늘 사용자 public id 인지는 확인 안 됨(ADR 0007 한계와 같다).
- **보내지 않는 경우:** 일을 한 사람 자신에게는 보내지 않는다. 한 사건에서 같은 사람에게는 한 번만 보낸다. 담당자가 기안자라서 이미 APPROVED 를 받으면, 같은 일로 STATE_CHANGED 는 보내지 않는다.
- 알림은 사건과 같은 트랜잭션에서 쓴다. 사건이 되돌려지면 알림도 남지 않는다.
- **행 권한으로 거르기:** 쓸 때는 받는 사람 목록만 정한다. 읽을 때 읽는 사람의 지금 권한(토큰, 게시된 권한 세트, 승인된 조직도)으로 그 기록을 볼 수 있을 때만 보인다. 안 읽은 수도 같은 기준으로 센다. 권한을 잃은 사람은 기록 이름조차 보지 못한다.
- 상태 이름(`{state}`)은 읽는 사람이 상태 필드를 읽을 수 있을 때만 채운다.
- **읽음:** `read_at` 으로 표시한다. 하나씩 읽음, 모두 읽음이 있다. 남의 알림을 읽음으로 바꾸려 하면 404 다.
- 이메일은 없다. `EMAIL` 은 불러올 때 오류다(N03).

## API

모두 로그인한 사용자만 쓴다(`AuthGuard`). 오류는 지금처럼 `EngineApiError` → `toHttp` 로 바꾼다. 새 컨트롤러 파일에 둔다(`engine-approvals.controller.ts`, `engine-notifications.controller.ts`).

| 경로 | 하는 일 |
| --- | --- |
| `POST /api/engine/objects/:object/records/:id/actions/:action` | 지금 경로 그대로다. 결재가 붙은 동작이면 답에 `approval` 이 있고 기록은 그대로다 |
| `GET /api/engine/objects/:object/records/:id/actions` | `{ id, actions, approvalActions, pending }`. `approvalActions` 는 지금 실행하면 결재로 가는 동작이다. `pending` 은 열린 요청(결재자, 내가 결재자인지, 내가 기안자인지) 또는 null |
| `GET /api/engine/objects/:object/records/:id/approvals` | 그 기록의 결재 목록(새것부터). 기록을 읽을 수 있어야 한다 |
| `GET /api/engine/approvals?box=todo\|mine&status=&limit=&offset=` | 내 결재함 |
| `GET /api/engine/approvals/:requestId` | 요청 하나(단계, 사유, 의견) |
| `POST /api/engine/approvals/:requestId/approve` `{ comment? }` | 승인 |
| `POST /api/engine/approvals/:requestId/reject` `{ reason }` | 반려 |
| `POST /api/engine/approvals/:requestId/cancel` `{ reason? }` | 회수 |
| `GET /api/engine/notifications?unread=&limit=&offset=` | 내 알림(새것부터, 한 번에 최대 50) |
| `GET /api/engine/notifications/count` | 안 읽은 수(최대 99+) |
| `POST /api/engine/notifications/:id/read`, `POST /api/engine/notifications/read-all` | 읽음 표시 |
| `GET /api/engine/inbox/ui?locale=` | 결재함·알림 화면의 문구(`engine.approval.*`, `engine.notification.*`) |

새 오류 코드:
- 409: `APPROVAL_PENDING`, `APPROVER_NOT_FOUND`, `APPROVAL_NOT_PENDING`
- 403: `NOT_APPROVER`, `SELF_APPROVAL`
- 404: `APPROVAL_NOT_FOUND`, `NOTIFICATION_NOT_FOUND`
- 400: `INVALID_DECISION_INPUT`

문구는 `engine.error.<코드>` 로 두 언어에 둔다.

## 화면

새 화면 부품은 `packages/engine-ui/src/` 에 둔다. 문구는 메타데이터 용어(`metadata/terms/*/engine.json`)에서 온다(G04). 색은 토큰만 쓴다(G05). 앱 쪽 연결은 `frontend/src/app/` 에 둔다(동결 구역 밖).

1. **기록 상세 결재 패널**(`ApprovalPanel.tsx`, 상세 화면의 동작 버튼 아래):
   - 열린 요청이 있으면 "결재 대기 · 결재자 ○○ · 요청 ○○(시각)"과 사유를 보인다.
   - 결재자에게는 승인(의견 칸)·반려(사유 필수) 버튼이, 기안자에게는 회수 버튼이 보인다.
   - 아래에 지난 결재 목록(결과, 결재자, 시각, 의견)이 있다.
   - 결재로 가는 동작 버튼에는 "결재 요청" 표시가 붙고, 확인 문구가 "결재를 요청합니다"로 바뀐다.
   - 잠긴 동안에는 고치기 버튼을 숨긴다. 막는 곳은 서버다.
2. **내 결재함**(`ApprovalInbox.tsx`, 경로 `/engine/approvals`):
   - 탭이 둘이다. "결재할 것"과 "내가 올린 것".
   - 열은 개체, 기록(누르면 상세로), 동작, 기안자, 요청 시각, 상태다.
3. **알림 목록**(`NotificationList.tsx`, 경로 `/engine/notifications`):
   - 안 읽은 것은 굵게 보인다. 누르면 읽음으로 바뀌고 기록 상세로 간다. "모두 읽음" 버튼이 있다.
   - 앱 머리띠에 안 읽은 수를 띄운다. 어디에 붙일지(앱 껍데기 파일)는 확인 안 됨. 메뉴(`menu.json`)에 두 항목을 더한다.
- 사람 이름: 결재자·기안자 이름은 `crm_user.user_name` 을 public id 로 읽어 답에 넣는다(`backend/src/database/crm-people.ts`, 읽기만). 이름이 없으면 id 를 보인다.

## 본보기: 리드

- `metadata/objects/lead/approval.json`: 위 예시 그대로다. 제외와 되돌리기 셋에 "기안자 조직의 조직장" 한 단계를 붙인다(정의 결정 1, 2). 앞으로 가기와 전환은 그대로 바로 실행한다.
- `metadata/notifications.json`: 위 다섯 사건, 앱 안 알림만(결정 3).
- 용어: `engine.approval.*`, `engine.notification.*`, `engine.error.*` 를 두 언어로 둔다.
- 메뉴 두 항목(결재함, 알림).
- dio 결정 2 를 (가)로 고르면 `lead_sales` 권한 세트에 `lead.status.revert` 를 준다. D08 선언(changeId `F5-3`)이 필요하고, 병합 뒤 선언을 지우는 PR 을 따로 올린다.
- 가상 조직으로 보면:
  - 강남 영업 사원이 제외를 요청하면 강남 지점장이 결재한다.
  - 강남 지점장이 기안하면 위 조직(수도권 1본부)의 조직장이 결재한다(결정 1 (가)).
  - 국내영업 맨 위 조직장이 기안하면 위 조직이 없어서 거절된다.

## 바뀌는 동작 (dio 에게 알림)

- 리드의 제외와 되돌리기는 더 이상 바로 일어나지 않는다. 버튼을 누르면 결재 요청이 되고, 승인되어야 상태가 바뀐다.
- 지점장이 하던 되돌리기도 이제 위 조직장의 승인이 있어야 한다(결정 1 (가)).
- 결재 중인 리드는 고칠 수도 없고, 다른 동작(앞으로 가기, 전환)도 할 수 없다.
- 동작 API 의 답에 `approval` 이 생긴다. 결재로 가는 동작이면 `values` 가 바뀌지 않는다.
- 상태 이력의 "누가"는 기안자다. 승인한 사람은 결재 패널에 보인다.
- 옛 `/api/leads/:id/status` 와 옛 리드 화면은 그대로다. 엔진 리드(`crm_obj_lead`)에만 적용한다.
- F4 의 테스트(`engine-f4-flow.spec.ts`, `engine-lead-workflow.spec.ts` 등)와 `run-f4-check.mjs` 는 바로 제외·되돌리기를 전제로 한다.
  - F4 테스트는 결재 설정을 뺀 파일 묶음(`leadApprovalOff`, `leadWorkflowOff` 와 같은 방식)으로 그대로 돌린다.
  - `run-f4-check.mjs` 의 제외·되돌리기 단계는 "요청 → 지점장 승인" 경로로 바꾼다. 검사 단계를 줄이지 않는다.

## 작업 단위

정의서의 안과 다른 점: F5-2 를 "엔진 순수 부분과 표", F5-3 을 "결재 실행"으로 나눴다. 결재자 찾기는 순수 함수라 F5-2 에 넣었다.

| 단위 | 내용 | 테스트 |
| --- | --- | --- |
| F5-1 | 설정 형식과 검사(보호 파일). `objectApprovalSchema`, 알림 파일 자리(`layout.ts` 의 `approval.json`, `notifications.json`, `write.ts` 한 줄), `check-approval.ts`(B01–B05, N01–N03), 검사 코드 문구, D09·`wideningOf`, `metamodel.md` 표와 설명 | `tests/metadata/approval.test.cjs`(틀린 파일마다 코드), `notification.test.cjs`, `approval-diff.test.cjs`(빼기는 D09, 붙이기는 통과), `docs.test.cjs` 표 |
| F5-2 | 엔진 순수 부분(`packages/engine/src/approvals/`): 정책 고르기, 결재자 찾기, 요청·단계 상태 규칙, 알림 받는 사람·문구 자리. 저장 표 코드(`crm-approvals.ts`, `crm-engine-notifications.ts`), `RecordTx` 에 붙이기, 가짜 DB 확장 | 엔진 단위 테스트: 조직장, 조직장 없음 거절, 조직도에 없는 기안자 거절, 자기 결재 → 위 조직장, 맨 위 거절, 대소문자, `next`, 우선순위. 표 테스트(가짜 DB): 쓰고 읽기, 회사 경계 |
| F5-3 | 결재 실행: 동작 실행 길 나누기(준비·실행), 요청·잠금·승인·반려·회수, 결재 API, 동작 목록 API 의 `approvalActions`/`pending`, 리드 `approval.json`, (결정 2) 권한 세트·D08 선언, ADR 0008 | `engine-approval.spec.ts`: 요청 뒤 수정·다른 동작·두 번째 요청 409. 승인하면 전이와 이력(기안자). 반려하면 상태 그대로·잠금 풀림·다시 요청 됨. 회수. 결재자 아님 403, 기안자 승인 403, 두 번 승인 409. 승인 직전 조건 깨짐 → 409, 아무것도 안 씀. 결재 없는 동작은 바로. 흐름 꺼짐 회귀. 게시 바뀜 503. HTTP 테스트. F4 테스트는 결재 끈 묶음으로 |
| F5-4 | 앱 안 알림: 사건마다 쓰기, 읽을 때 행 권한으로 거르기, 읽음·모두 읽음·안 읽은 수, 알림 API, 문구 용어 | `engine-notification.spec.ts`: 사건별 받는 사람, 자기 자신 빼기, 지점 밖 사람에게 숨김, 권한을 잃으면 숨김, 남의 알림 404, 수 |
| F5-5 | 화면: 결재 패널, 결재함, 알림 목록, 머리띠 수, 메뉴, 두 언어 문구 | 부품 테스트(`ApprovalPanel.test.tsx` 등: 결재자/기안자/남에게 보이는 버튼, 반려 사유 필수), 경로 테스트, G03·G04·G05 |
| F5-6 | 실제 DB 실증 `scripts/meta-db/run-f5-check.mjs` 와 같은 흐름을 가짜 DB 로 도는 `engine-f5-flow.spec.ts`, `run-f4-check.mjs` 고치기, 단계 보고서 `F5.md` | PASS 결과 파일 |

`run-f5-check.mjs`(회사 -1, 가상 조직, 승인된 조직도)가 확인할 것:
- 영업 사원의 제외 요청과 그동안 리드 잠김(수정 409, 다른 동작 409).
- 지점 밖 사람은 결재함에서도, 알림에서도 그 요청을 못 봄.
- 지점장 반려 → 상태 그대로 → 다시 요청 → 지점장 승인 → CONTACT_EXCLUDED, 이력의 "누가"는 영업 사원.
- 지점장이 되돌리기를 기안하면 본부 조직장이 결재(결정 1).
- 영업 사원 승인 시도 403.
- 알림 다섯 가지와 읽음.
- 만든 기록·요청·알림·이력만 지움.

## 바꿀 가능성이 있는 보호 파일

- `packages/contracts/src/metadata/`: `schemas.ts`, `layout.ts`, `files.ts`(필요하면), `write.ts`, 새 `check-approval.ts`, `validate.ts`, `issues.ts`, `messages.ts`(문구가 많으면 `messages-approval.ts` 로 나눔), `diff.ts`, `widening.ts`. F5-1. 설계 승인 때 함께 승인받는다.
- `guard-raises.json`: 결정 2 (가)일 때 D08 선언, 병합 뒤 지우는 PR.
- `docs/framework/adr/`: ADR 0008 "결재는 상태가 아니라 잠금과 요청 표, 마지막 승인에서 기안자 권한으로 전이"(추천).
- `docs/framework/glossary.md`: 결재, 기안자, 결재자, 결재함, 회수 용어(F4 처럼 넣지 않을 수도 있다).
- admin 계약 `APPROVAL`, `NOTIFICATION`(`packages/contracts/src/admin/`)은 바꾸지 않는다. 보호 목록 밖이지만 바꾸면 알린다.
- `scripts/guard/` 는 바꾸지 않는다. D09 는 `wideningOf` 로 들어가므로 지금 P6 선언 형식(`{ file, to }`)을 그대로 쓸 수 있다고 본다(확인 안 됨: P6 가 새 넓히기 코드를 따로 고치지 않고 받는지).

## 가드 규칙 위험

- **G03 (300줄·15000바이트):**
  - `check-object.ts` 14371바이트, `engine-records.ts` 13368바이트다. 둘에는 부르는 줄 한두 개만 더한다.
  - 결재 검사는 `check-approval.ts` 로, 결재 API 는 새 클래스·컨트롤러 파일로 간다.
  - `engine-actions.ts`(9021바이트)는 준비와 실행 파일로 나눈 뒤 결재 길을 더한다.
  - `messages.ts`(9609바이트)는 한국어 문구가 많아 늘어나면 나눈다.
- **G04:** 엔진·화면 부품에 한글을 쓰지 않는다. 문구는 메타데이터 용어에 둔다. 테스트 기대값도 키로 쓴다.
- **G06:** 회사·국가로 갈라지는 곳이 없다. 회사별 결재는 나중에 overlay 로 한다.
- **G07:** SQL 은 `backend/src/database/` 에만 둔다. 엔진 순수 함수는 IO 가 없다.
- **G10:** `modules/activity`(옛 결재선), `customization/*lead-*` 에는 새 파일을 만들지 않는다.
- **G12:** 리드 `approval.json`·`notifications.json` 은 F5-1 검사가 들어간 뒤에 넣는다. 순서가 바뀌면 F01(모르는 파일)이다.
- **P6:** 결재를 붙이는 것은 좁히기라 선언이 필요 없다. 결정 2 의 D08 만 선언한다.

## 확인 안 됨

- 리드 `owner_name` 이 늘 사용자 public id 인지.
- 토큰 `publicId` 와 조직도 사용자 id 의 대소문자가 언제나 같은지. 비교는 대소문자를 가리지 않게 한다.
- `crm_org_head` 의 조직장이 비활성 사용자일 때 조직도에 남는지. 남으면 그 사람에게 결재가 간다.
- SQLite 가짜가 새 SQL(조건부 색인 등)을 받는지.
- 실제 DB 에서 두 결재 요청이 동시에 올 때의 잠금(F4 와 같이 합성으로만 확인).
- 읽을 때 알림마다 행 권한을 보는 비용(한 쪽 50건 기준). 많아지면 나중에 고친다.
- 앱 머리띠에 안 읽은 수를 붙일 파일 자리.
- P6 가 D09 선언을 `scripts/guard` 변경 없이 받는지.

## dio 가 정할 것

1. **조직장 자신이 기안하면:**
   - (가) 바로 위 조직의 조직장이 결재한다. 위가 없으면 거절한다.
   - (나) 요청을 거절한다(조직장은 제외·되돌리기를 할 수 없게 된다).
   - **추천은 (가)**: 자기 결재 금지를 지키면서 지점장도 일을 할 수 있다.
2. **영업 사원도 되돌리기를 요청할 수 있게 할까:**
   - (가) 예. `lead_sales` 에 `lead.status.revert` 를 준다. 지점장 결재가 지키므로 바로 되돌리지는 못한다. D08 선언이 필요하다.
   - (나) 아니오. 지금처럼 관리자만 요청한다.
   - **추천은 (가)**: 결정 1 의 "되돌리기에 지점장 결재"는 영업 사원이 요청하고 지점장이 승인하는 모양이다.
3. **결재를 빼는 설정 변경을 막을까:**
   - (가) 예. D09 를 넓히기로 보고, 게시 확인과 P6 선언을 요구한다.
   - (나) 아니오. 보통 설정 변경처럼 통과시킨다.
   - **추천은 (가)**: 결재는 통제 장치라, 빼는 것은 권한을 넓히는 것과 같다.
4. **결재자 종류 ROLE 을 F5 에 넣을까:**
   - (가) F5 는 조직장(ORG_HEAD)만. ROLE 은 불러올 때 검사(B03)에서 거절한다.
   - (나) ROLE 도 만든다.
   - **추천은 (가)**: 리드는 ROLE 을 쓰지 않는다. ROLE 을 넣으려면 역할로 사람을 찾는 DB 조회가 필요한데, 가상 조직에는 역할 행이 없다. 결재함·알림도 복잡해진다. 정의서 범위에서 줄이는 것이라 dio 의 확인이 필요하다.

## 결정 (2026-12-01T02:30Z, dio 카드 "추천대로 승인")

1. 조직장이 기안하면 바로 위 조직의 조직장이 결재한다. 위가 없으면 거절.
2. 영업 사원도 되돌리기를 요청할 수 있다(`lead_sales` 에 `lead.status.revert`, D08 선언 changeId F5-3, 병합 뒤 지움).
3. 결재를 빼거나 조건을 바꾸는 설정 변경은 D09 넓히기로 본다.
4. 결재자 종류는 ORG_HEAD 만. ROLE 은 B03 으로 거절.
5. 이 설계에 적힌 보호 파일 변경(`packages/contracts/src/metadata/` 의 schemas·layout·files·write·check-approval·validate·issues·messages·diff·widening, `guard-raises.json`, ADR 0008)을 함께 승인한다.
