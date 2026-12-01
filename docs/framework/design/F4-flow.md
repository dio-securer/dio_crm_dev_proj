# F4 흐름 편집기 설계 (초안, 2026-11-29)

dio 가 F4 를 시작하기로 골랐다. 이 글은 구현 전에 읽고 승인할 설계다. 코드는 아직 없다.
유형은 C(새 능력)다. 아래 "dio 가 정할 것"을 확인한 뒤에 만든다. "(확인 안 됨)"이라 적은 곳은 코드를 끝까지 따라가 보지 못한 곳이다.

## 지금 있는 것

- **계약:** admin `WORKFLOW` 계약이 이미 있다(`packages/contracts/src/admin/schemas.ts`). 켜기(`enabled`), 개체(`entity`), 시작 상태, 상태 목록, 전이 목록 `{from, to, actionKey, guard}` 이다. ADR 0006 대로 이것을 그대로 쓴다.
- **설정 파일:** `metadata/objects/<개체>/workflow.json` 자리가 이미 있다(`layout.ts`, `objectBundleSchema.workflow`).
- **검사:** `check-object.ts` 가 이미 검사한다. 상태 이름이 겹치는지, 시작 상태와 전이 양 끝이 상태 목록에 있는지, `actionKey` 가 그 개체의 동작인지, guard 조건이 바른지를 본다.
- **엔진 동작(F3-6):** `actions.json` 의 동작에는 권한, 기능 키, 조건, 사용자 입력(`inputs`), 단계(`create`, `update-self`)가 있다. 한 트랜잭션에서 돌고 변경 이력을 남긴다.
- **엔진 쪽 흐름:** 엔진 코드(`packages/engine/src`)에는 workflow 를 읽는 곳이 없다. 아직 어떤 개체에도 `workflow.json` 이 없다.
- **버전:** stage → publish → rollback 이 있다(F2-7). 이미 관리자만 할 수 있다. 특히 publish 와 rollback 은 `config.publish.scope` 가 있어야 하고, 회사 관리자(`config.publish` 만 가진 역할)는 403 을 받는다.
- **옛 리드 상태 흐름**(`backend/src/modules/customer/customer.rules.ts`, `customization/lead-commands.ts`):
  - 앞으로 가는 길: 신규 → 첫 방문 또는 접촉 제외. 첫 방문 → 키맨 미팅 또는 접촉 제외. 키맨 미팅 → 전환됨 또는 접촉 제외.
  - 뒤로 가기는 `LEAD.STATUS.REVERSE` 권한과 사유가 있어야 한다.
  - 접촉 제외는 사유가 있어야 한다.
  - 전환됨은 끝이다(되돌릴 수 없다).
  - 바뀔 때마다 `crm_lead_status_history` 에 남긴다.
- **결재:** admin `APPROVAL` 계약과 `approval-engine.ts` 가 있다. 엔진 개체와는 아직 이어지지 않았다.

## 흐름이란 무엇인가 (설정에서)

흐름은 **지도(workflow.json)** 와 **실행(actions.json)** 두 가지로 만든다. 새 설정 형식은 만들지 않는다.

1. **지도:** `workflow.json` 은 상태와, 어느 상태에서 어느 상태로 갈 수 있는지를 적는다. 전이마다 동작 하나(`actionKey`)와 조건(`guard`)이 붙는다.
2. **실행:** 전이에 붙은 동작이 실제로 상태를 바꾼다. 동작에는 `update-self` 단계(상태 ← 도착 상태)가 있다.
   - **필요한 입력:** 동작의 `inputs` 로 적는다(예: 사유, 필수).
   - **필수 필드:** guard 조건으로 적는다(예: "키맨 이름이 비어 있지 않음"은 `not isEmpty`).
   - **권한:** 동작의 `permission` 으로 적는다.
   - **자동으로 만들 기록:** `create` 단계로 적는다(전환이 이미 이렇게 되어 있다).
3. **F4 에서 하지 않는 것:** 결재 단계, 알림, 시간이 지나면 저절로 바뀌는 것. 결재는 `APPROVAL` 계약이 있으니 뒤 단계(F5 이후)에서 "결재 대기" 상태와 이어 붙인다.

설정에는 값만 둔다(G01). 조건은 지금 있는 조건 형식(eq, in, isEmpty 등, 깊이 5, 50개 제한)뿐이다. 회사 이름으로 갈라지는 코드는 없다(G06). 회사마다 다르면 overlay(WORKFLOW 는 이미 `OVERLAY_DOMAINS` 에 있다)로 표현한다.

## 엔진이 지키게 하는 법

1. 개체에 `workflow.json` 이 있고 `enabled: true` 이면, 기록을 고칠 때 **상태 필드를 직접 바꾸는 요청은 거절한다**(400 `STATE_CHANGE_NEEDS_ACTION`). 처음 만들 때는 시작 상태만 넣을 수 있다. 비워 두면 시작 상태로 채운다.
2. 동작을 실행할 때 그 동작이 어떤 전이에 붙어 있으면, 엔진이 순서대로 확인한다.
   - 지금 상태가 그 전이의 `from` 인가.
   - guard 가 맞는가.
   - `update-self` 가 상태를 그 전이의 `to` 로 바꾸는가.
   하나라도 아니면 400 으로 거절하고 아무것도 쓰지 않는다. 이 확인은 트랜잭션 안에서 잠근 뒤에 다시 한다(F3 의 두 번 전환 막기와 같은 방법).
3. **from 이 다르고 to 가 같은 전이:** 한 동작이 여러 전이에 붙을 수 있다. 예를 들어 "접촉 제외"는 세 상태 어디서나 갈 수 있다. 엔진은 지금 상태로 맞는 전이를 고른다.
4. **상태 이력:** 따로 표를 만들지 않는다. F3-5 변경 이력에 이미 바뀌기 전 값과 바뀐 값이 남는다(확인 안 됨: 사유 입력값이 이력에 같이 남는지).
5. **흐름이 꺼져 있을 때:** `enabled: false` 이면 지금처럼 움직인다. 이렇게 하면 예전과 어긋나지 않는다(ADR 0004).
6. **불러올 때 하는 검사:** 아래를 더한다(F4-1).
   - 전이에 붙은 동작에 상태를 도착 상태로 바꾸는 `update-self` 가 있는가.
   - 상태 목록이 상태 필드 코드 묶음의 코드와 같은가.
   - 시작 상태에서 갈 수 없는 상태는 경고만 한다.

## 관리자 편집기 (F4 범위)

- **어디에:** 관리자 설정 화면(`frontend/src/admin/`) 안에 "업무 흐름" 탭 하나를 둔다.
- **모양:** 그림 편집기가 아니라 **표 편집기**다.
  - 상태 목록: 상태 필드의 코드 묶음에서 고른다. 새 코드는 여기서 만들지 않는다.
  - 시작 상태: 하나를 고른다.
  - 전이 표: 한 줄이 "출발 상태 / 도착 상태 / 동작 / 조건"이다. 조건은 지금 목록 보기의 필터 입력을 다시 쓴다.
  - 참고용 그림: 읽기만 하는 상자-화살표 그림 하나.
- **동작:** F4 편집기는 지도만 고친다. 동작의 단계와 입력을 고치는 화면은 만들지 않는다. 동작은 설정 파일(PR)로 만든다. 편집기에서는 이미 있는 동작 가운데에서만 고른다.
- **저장:** 고친 내용은 WORKFLOW 를 바꾸는 stage 버전이 된다. 내보내기 전에 F4-1 검사를 돌려 틀리면 막는다.
  - stage 는 관리자만 할 수 있다. publish 와 rollback 은 `config.publish.scope` 가 있어야 한다. 화면 버튼도 같은 권한으로 숨기지만, 막는 곳은 서버다.
- **F6 화면 편집기와의 관계:** F6 계획 문서는 찾지 못했다(확인 안 됨). 그림 편집기는 F6 의 화면 편집 틀이 생긴 뒤에 생각한다.

## 본보기: 리드 상태 흐름 옮기기

`metadata/objects/lead/workflow.json`:

- 시작 상태: NEW
- 상태: NEW, FIRST_VISIT, KEYMAN_MEETING, CONTACT_EXCLUDED, CONVERTED
- 전이:

| 출발 → 도착 | 동작 | 붙는 것 |
| --- | --- | --- |
| NEW → FIRST_VISIT | `to_first_visit` | |
| FIRST_VISIT → KEYMAN_MEETING | `to_keyman_meeting` | |
| NEW, FIRST_VISIT, KEYMAN_MEETING → CONTACT_EXCLUDED | `exclude` | 입력 사유(필수), 사유를 `contact_exclude_reason` 에 넣는다 |
| KEYMAN_MEETING → CONVERTED | `convert` | 이미 있는 F3 동작 |
| 뒤로 가는 전이(예: FIRST_VISIT → NEW) | `revert_*` | 권한 `lead.status.revert`, 입력 사유(필수) |

- **다른 점 하나:** 지금 전환 동작의 조건은 "전환됨·접촉 제외가 아님"이다. 옛 규칙은 "키맨 미팅에서만"이다. 흐름을 켜면 옛 규칙과 같아진다. 이것은 바뀌는 동작이므로 dio 에게 알린다.
- **옛 API:** 옛 `/api/leads/:id/status` 와 `crm_lead` 표는 건드리지 않는다. 엔진 리드(`crm_obj_lead`)에만 적용한다.

## 작업 단위

| 단위 | 내용 | 테스트 |
| --- | --- | --- |
| F4-1 | 불러올 때 검사 추가: 전이 동작에 도착 상태로 바꾸는 단계가 있는지, 상태와 코드 묶음이 같은지(보호 파일) | 틀린 workflow 마다 오류 코드가 나오는 단위 테스트 |
| F4-2 | 엔진 강제: 직접 상태 바꾸기 거절, 동작 실행 시 전이·guard 확인, 잠금 후 다시 확인 | 엔진 단위 테스트, 두 요청이 같이 오는 테스트, 흐름 꺼짐 회귀 테스트 |
| F4-3 | 리드 흐름 설정(`workflow.json`, 동작 `to_*`/`exclude`/`revert_*`, 권한 `lead.status.revert`, 용어) | 설정 테스트, 옛 `canTransitionLead` 표와 맞춰 보는 테스트 |
| F4-4 | 백엔드: 흐름 읽기 API(지금 상태에서 할 수 있는 동작 목록), 버전 stage 에 WORKFLOW 붙이기 | HTTP 테스트: 관리자 아님 403, 회사 관리자 publish 403 |
| F4-5 | 관리자 표 편집기(탭, 전이 표, 읽기 전용 그림) | 화면 테스트, 한글 직접 쓰기 없음(G04), 300줄 제한(G03) |
| F4-6 | 실제 DB 실증 스크립트(`run-f4-check.mjs`): 리드 흐름 전체, 되돌리기 | PASS 결과 파일 |

## 바꿀 가능성이 있는 보호 파일

- `packages/contracts/src/metadata/check-object.ts` (F4-1). `schemas.ts` 는 결정 1에 따라 바뀔 수도 있다.
- `guard-raises.json`: F4-3 에서 역할에 `lead.status.revert` 를 줄 때 P6 D08 선언이 필요하다. 병합 뒤 지우는 PR 이 따로 필요하다.
- `docs/framework/adr/`: 흐름 강제 규칙을 ADR 0008 로 남길지 정한다.
- admin 계약 `WORKFLOW` 자체는 바꾸지 않는다.

## dio 가 정할 것

1. **상태가 어느 필드인지:** WORKFLOW 계약에는 상태 필드를 적는 자리가 없다.
   - (가) 엔진 설정에 `stateField` 를 더한다. 보호 파일이 바뀐다.
   - (나) 필드 이름이 `status` 이어야 한다고 정한다.
   - **추천은 (나)**: 계약을 바꾸지 않고, 필요할 때 (가)로 넓힌다.
2. **되돌리기를 어떻게 할지:**
   - (가) 되돌리는 전이마다 동작을 하나씩 두고, 권한과 사유를 붙인다.
   - (나) 엔진이 "뒤로 가기"를 따로 안다.
   - **추천은 (가)**: 새 개념이 없고, 옛 동작과 같다.
3. **편집기 모양:**
   - (가) 표 편집기와 읽기 전용 그림.
   - (나) 끌어다 놓는 그림 편집기.
   - **추천은 (가)**: 작고 안전하다. 그림 편집기는 F6 뒤로 미룬다.
4. **옛 리드 상태 API:**
   - (가) F4 에서 그대로 둔다.
   - (나) 엔진 동작으로 넘긴다.
   - **추천은 (가)**: 리드 화면을 엔진으로 옮길 때 같이 정리한다.

## 결정 (2026-11-29 12:33Z, dio 카드 "추천대로 승인")

1. 상태 필드는 이름이 `status` 인 필드로 정한다(계약 그대로).
2. 되돌리기는 되돌리는 전이마다 동작 하나, 권한 `lead.status.revert` 와 필수 사유.
3. 편집기는 표 편집기와 읽기 전용 그림.
4. 옛 리드 상태 API 는 F4 에서 그대로 둔다.

## 동작 파일 나누기 (2026-12-01)

리드 동작(전환 + 흐름 동작 여섯)을 한 `actions.json` 에 두면 300줄을 넘는다(G03, F04). 그래서 동작도 필드처럼 나눠 둘 수 있게 했다.

- `objects/<개체>/actions/01.json`, `02.json`, … 각 파일은 `actions.json` 과 같은 모양(`{ entity, actions }`)이다. 번호 순서대로 이어 붙여 읽는다.
- `actions.json` 하나만 두는 것도 그대로 된다. 둘을 함께 두거나 번호가 빠지거나 파일마다 `entity` 가 다르면 F02 다.
- 쓰기(`filesFromBundle`)는 한 파일에 들어가면 `actions.json`, 아니면 나눠 쓴다.
- 승인: dio 카드 "동작을 여러 파일로 나누기"(2026-12-01T00:09Z, `layout.ts`·`write.ts` 변경), 읽기 쪽 `files.ts` 변경은 2026-12-01T00:11Z "승인".

## 구현 메모 (F4-4, F4-5)

- 지금 할 수 있는 동작: `GET /api/engine/objects/:object/records/:id/actions` → `{ id, actions }`. 권한·기능·조건·흐름 전이를 모두 본다. 엔진 상세 화면은 이 목록의 버튼만 보인다.
- 흐름 편집기 서버: `GET /api/engine/metadata/workflows/:object?locale=` (상태 코드·동작·필드와 이름, `canPublish`), `POST .../workflows/:object` `{ workflow, note? }` 는 게시된 파일에서 그 개체의 `workflow.json` 만 바꿔 불러올 때 검사(F4-1)를 돌리고 통과하면 stage 한다(틀리면 422 와 검사 코드). 둘 다 `config.edit`. 게시·되돌리기는 기존 버전 경로(`config.publish.scope`).
- 화면: 관리자 목업 앱(`MockEntry`)은 엔진 API 가 아닌 목업 서버를 쓰므로, 표 편집기는 앱 경로 `/engine-admin/workflow/:object` 에 두었다(`frontend/src/admin/workflow/`). 조건 입력은 기존 `ConditionEditor` 를 다시 쓴다.
