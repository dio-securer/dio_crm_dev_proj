# 메타모델

설정 구역(`metadata/`)에 무엇을 어떤 형식으로 두는지, 그리고 저장하기 전에 무엇을 검사하는지 한 장에 적었다. 결정의 이유는 [ADR 0006](adr/0006-metamodel.md) 에 있다.

## 한 줄 요약

개체마다 **데이터 정의**(어떤 필드가 있고 어떤 종류인지)를 두고, 화면·목록·동작 같은 **표시 설정**은 admin 계약의 형식을 그대로 쓴다.
둘을 한 묶음(`MetadataBundle`)으로 모아 서로 맞는지 검사한다. 지어낸 필드·문구 키·코드·개체 이름은 오류가 된다.

## 무엇이 어디에 있나

| admin 도메인 | 메타데이터 파일 | 주로 걸리는 검사 코드 |
| --- | --- | --- |
| (새것) 개체 정의 `ObjectDef` | `metadata/objects/<개체>/object.json` | R04, R08, R09, R12 |
| (새것) 필드 정의 `FieldDef` | `metadata/objects/<개체>/fields.json` (크면 `fields/01.json`…) | R04, R05, R06, R08, R09, R10 |
| `SCREEN` + `FIELD` | `metadata/objects/<개체>/screens/<화면>.json` (`{screen, fields}`) | R01, R02, R03, R04, R09, R10 |
| `LIST_VIEW` | `metadata/objects/<개체>/list-views.json` | R01, R02, R04, R08, R10 |
| `ACTION` | `metadata/objects/<개체>/actions.json` | R01, R02, R04, R07, R08 |
| `RULE` | `metadata/objects/<개체>/rules.json` | R01, R02, R04, R07, R08, R10 |
| `WORKFLOW` | `metadata/objects/<개체>/workflow.json` | R01, R02, R07 |
| (새것) 행 권한 `ObjectAccess` | `metadata/objects/<개체>/access.json` | R01, R02, R07, R09, R11 |
| `APPROVAL` 을 넓힌 `ObjectApproval` (F5) | `metadata/objects/<개체>/approval.json` | R01, R02, R07, R08, R10, B01–B05 |
| (새것) 권한 세트·프로필·조직도 (F2-7) | `metadata/security/permission-sets.json`, `profiles.json`, `org/<키>.json` | S01–S11 |
| `MENU` 을 넓힌 엔진 메뉴 (F12, `menu-schemas.ts`) | `metadata/menu.json` | R01, R04, R07, R08, R13 |
| `CODE` | `metadata/codes/<그룹>.json` | R04, R08 |
| `TERM` | `metadata/terms/<언어>/<앞부분>.json`, `metadata/terms/semantic.json` | R04, R08 |
| `FEATURE` | `metadata/features.json` | R07, R08 |
| (새것) 법인 설정 값 (F17-1) | `metadata/settings.json` | C15, R08 |
| `NOTIFICATION` (F5) | `metadata/notifications.json` | R04, R08, N01–N03 |
| (새것) 폐기 예정 기록 | `metadata/deprecations.json` | R09 |
| 덮어쓰기(SET, REMOVE_ITEM) | `metadata/overlays/<범위>/<범위 키>/<도메인>[.<개체>[.<화면>]].json` | M02, M03, 그리고 적용 뒤의 R 코드 |

파일 자리와 이름의 자세한 규칙은 [`metadata/README.md`](../../metadata/README.md) 에 있다.

개체 정의의 `titleField`(F11-2)는 기록 이름으로 보이는 글자 필드다. 참조 고르기(`GET /api/engine/objects/<개체>/lookup`)가 이 필드로 찾고, 상세·목록의 참조 값이 이 이름으로 보인다. 없으면 고르기는 거절(`NO_TITLE_FIELD`)되고 참조는 번호로 보인다. 모르는 필드는 R02, 글자 필드가 아니면 R12 다.

## 행 권한 (F2-2)

`access.json` 은 `{ entity, rules }` 다. 규칙은 `all`, `none`, `own`(ownerField), `members`(ownerField), `unit`(unitField), `subtree`(ownerField, F2-7) 이고, `none` 외에는 `permission` 을 붙일 수 있다.
규칙은 하나라도 맞으면 보인다(OR). 파일이 없으면 아무 행도 보이지 않는다(닫힌 기본값). 엔진의 `RuntimeModel.rowAccess(개체)` 가 이 규칙을 읽어 평가기에 넘긴다. 결정의 이유는 [ADR 0007](adr/0007-row-access-in-metadata.md) 에 있다.
ownerField·unitField 는 있는 필드여야 하고(R02) 글자나 참조 필드여야 한다(R11). `none` 은 혼자만 쓴다(R11). 덮어쓰기 대상은 아직 아니다.
기준보다 더 많은 행을 보이게 하는 변경은 `diffBundles` 의 D05_ACCESS_WIDENED 오류다(P6). 좁히는 변경은 통과한다.
이름을 바꾼 필드는 저장소가 열을 찾는 것과 같은 순서(키, 그다음 옛 이름. `field-names.ts` 의 `resolveByNames`)로 전의 필드 하나에 이어진다. 옛 이름들이 전의 필드 둘 이상을 가리키면 D06_ALIAS_MERGES_FIELDS 오류이고, 그 필드는 어느 것도 잇지 않는다(행 권한 규칙이 그 이름을 따라가면 D05).

F15-3: 규칙에 `readOnly: true` 를 두면 그 규칙으로만 보이는 행은 읽기·코멘트만 된다. 고치기·지우기·동작·파일 올리기·여러 줄 저장은 그 행을 "없는 기록"(404)으로 본다(쓰기 조건은 `readOnly` 가 아닌 규칙만으로 만든다, 엔진 `writeRules`). 상세 응답에는 `readOnly: true` 가 붙고 화면은 고치기·지우기 단추를 숨긴다. `all` 규칙에는 `where: { field, values }` 를 둘 수 있다: 그 선택형 필드의 값이 목록에 있는 행만 보인다. 필드는 코드 묶음이 있는 선택형이어야 하고 값은 그 묶음의 코드여야 한다(R11_ACCESS_WHERE). 규칙의 `permission` 은 토큰 권한 말고도 권한 세트의 `actions` 로 줄 수 있다. 넓히기 검사(D05)에서 읽기 전용 기준 규칙은 읽기 전용 규칙만 덮고, `where` 가 있는 기준 규칙은 같은 필드의 더 좁은 `where` 만 덮는다.

F15-4: `object.json` 의 `files` 에 세 값을 더 둘 수 있다. `mode: "latest"` 는 새 파일을 올리면 그 기록의 살아 있는 파일(종류가 있으면 같은 종류)을 "이전 버전"(`superseded_at`)으로 돌린다. 지우지 않고, 목록에는 최신만 보이며 이전 버전은 펼쳐 본다. `kinds` 는 코드 묶음 이름이고 올릴 때마다 그 묶음의 코드 하나를 고른다(계약: `contract_file_kind` 의 `SIGNED_CONTRACT`, `OTHER`). 목록 응답에 종류별 개수가 붙는다. `shareOffWhen: { field, values }` 는 그 선택형 필드 값이 목록에 있는 기록에서 휴대폰 "공유"를 막는다(가격표). 공유는 파일 기록에 `SHARE` 로 남는다. 묶음·필드·코드가 없으면 R11_FILES.

F15-6: 화면 문구는 `engine.` 으로 시작하는 용어에 더해 개체 자신의 `<개체>.text.` 용어도 화면 모델(`texts`)에 실린다. 거래처의 `account.text.erp.*` 가 있으면 거래처 상세에 "ERP 반품" 칸이 보인다(기능 `return_erp_rows` 가 켜진 법인만 서버가 전표를 준다).

## 권한 세트·프로필·조직도 (F2-7)

- `security/permission-sets.json` 은 `{ items }` 다. 세트마다 `key`, `name`, 개체 권한 `objects`(read/create/edit/delete), 필드 권한 `fields`(개체 → 필드 → read/edit, `*` 은 모든 필드) 가 있다.
- F15-1: 권한 세트가 한 파일(300줄·15000바이트)에 들어가지 않으면 `security/permission-sets/01.json, 02.json …` 으로 나눈다. 파일마다 `{ items }` 이고 번호 순서대로 이어 읽는다. 한 파일과 폴더를 함께 두거나 번호가 비면 F02 다. `filesFromBundle` 과 `pnpm crm new-object` 는 들어가는 쪽으로 쓴다.
- `security/profiles.json` 은 `{ items }` 다. 프로필은 `roles`(토큰의 역할) 를 가진 사용자에게 `permissionSets` 를 주고, `restrictions` 의 세트가 `true` 로 적은 동작은 무엇이 허용해도 막는다. 프로필이 하나라도 있으면 맞는 프로필이 없는 사용자는 아무것도 못 한다(닫힘이 기본).
- `security/org/<키>.json` 은 회사 하나의 조직도다(`key`, `companyId`, `units`, `members`). 조직에는 `headUserId`(권역장·본부장·지점장) 가 있고, 사용자는 한 조직에만 둔다.
- 조직장은 자기 조직 아래 전체에 속한 사람의 기록을 `subtree` 규칙으로만 본다. `members`·`unit` 규칙은 조직도로 넓어지지 않는다. 그래서 넓히기는 언제나 `access.json` 에 보이고 D05 가 잡는다.
- 게시(`MetadataVersions.publish`)는 권한을 넓히는 변경(D05, D07, D08)을 거절하고, 거절 답에 넓히기 하나하나를 `{ file, to }` 로 적어 준다(`wideningOf`). 게시 권한이 있는 관리자가 그 목록을 글자 그대로 `acknowledged` 로 다시 보내야만 게시된다. 일부만 보내거나, 맞는 넓히기가 없는 항목을 보내면 거절한다. 넓히기가 아닌 호환성 오류(D01, D02, D03, D06)는 확인으로 넘길 수 없다. 확인한 목록은 게시 기록(`crm_meta_event.acknowledged_json`)에 남는다. `{ file, to }` 는 `guard-raises.json` 의 P6 선언과 같은 값이다.
- 가상 국내영업 조직(회사 -1)이 `security/org/virtual_domestic_sales.json` 에 있다. 실제 회사 행은 건드리지 않는다.

## 법인별 기능 스위치 (F13-1, F16-2)

`features.json` 의 기능마다 `companyCodes`(이 법인들만 켬)나 `exceptCompanyCodes`(이 법인들만 빼고 켬)를 둘 수 있다. 메뉴의 `featureKey` 와 엔진 동작의 `featureKey` 가 이 값을 법인 코드로 읽는다(`featureOnFor`). 예: 계약의 "ERP 등록 요청"은 `contract_erp_request`(01 만), "승인 요청"은 `contract_internal_approval`(01 만 빼고). 법인을 모르는 요청(F13 전 토큰)은 켜진 기능을 그대로 쓴다.

## 법인 설정 값 (F17-1)

`settings.json` 은 `{ items }` 이고, 항목마다 `key`, 모든 법인에 쓰는 `value`, 몇몇 법인에만 다른 값을 주는 `companies: [{ companyCodes, value }]` 를 둔다. 법인은 법인 코드로 가리킨다(F13-1). 코드는 `settingFor(settings, key, 법인 코드)` 로 값만 읽고 법인으로 갈라지지 않는다(G06).
아는 키와 값의 종류는 계약(`company-settings.ts` 의 `SETTING_KINDS`)에 닫혀 있다: `target_actual_basis`(`erp_sales`·`order_amount`·`contract_amount`, 영업 목표의 실적 기준), `visit_idle_days`(1~3650, 미방문 거래처 기준 일수), `visit_activity_types`(코드 묶음 `activity_type` 의 코드 목록, 방문으로 세는 활동 유형), `visit_requires_out`(참 거짓, OUT 시각이 있어야 방문). 모르는 키, 종류가 맞지 않는 값, 묶음에 없는 코드, 한 항목에서 두 번 적은 법인은 C15_SETTING, 같은 키 두 번은 R08 이다.

## 엔진 동작 (F3-6)

`actions.json` 의 동작은 admin ACTION 항목 그대로이고, 엔진 동작이면 `inputs`(사용자가 넣는 칸)와 `steps`(단계)를 더 적는다. 설계는 [F3-conversion](design/F3-conversion.md) 에 있다.
F10-6: 입력 형은 `reference`·`text`·`enum` 이다. `enum` 입력은 코드 묶음 `codeGroup` 을 꼭 적고, 다른 형에는 적지 않는다. 어기거나 없는 묶음이면 R05_UNKNOWN_CODE_GROUP 이다. 실행할 때 그 묶음의 활성 코드만 받는다(BAD_ENUM).
F11-1: 입력 형에 `date`(YYYY-MM-DD)·`datetime`(ISO 시각)·`boolean` 이 더해졌다. 참조 입력의 `within: {input, field}` 는 고른 기록의 `field` 가 다른 참조 입력 `input` 의 값과 같아야 한다는 뜻이다(예: 고른 거래처 아래 연락처만). 실행할 때 어긋나면 NOT_IN_PARENT 다.

- 단계는 `create`(개체 `object` 에 기록 하나를 만듦, `onlyIfEmpty` 입력이 비어 있을 때만, `skipIf` 참 거짓 입력이 참이면 건너뜀)와 `update-self`(원래 기록을 고침) 두 가지다. 최대 10개, 한 트랜잭션.
- 값(`values`)은 필드마다 출처 하나: `{from:"self",field}`(원래 기록의 필드), `{from:"record"}`(원래 기록의 id), `{from:"step",step}`(앞 단계가 만든 기록의 id), `{from:"input",input,otherwise?}`(입력, 비면 `otherwise`), `{from:"value",value}`(고정값).
- 검사: 없는 입력(A01), 없거나 뒤에 있는 단계(A02), 참조 필드에 다른 개체의 id·글자 필드에 id(A03), 시스템 필드 채우기(A04), 참 거짓이 아닌 `skipIf` 입력(A05), 맞지 않는 참조 입력 `within`(A06). 없는 개체·필드는 R01·R02 다.
- 동작의 `permission` 은 admin 권한 목록에서 고른다. 전환은 `lead.convert` 다.
- 역할에 동작을 주는 것은 권한 세트의 `actions`(`{ "lead.convert": true }`)다. 목록에 없는 권한은 R07, 새로 주는 것은 `diffBundles` 의 D08(`lead.convert:run`)이다. 제한(restrictions)이 이긴다.

## 동작 파일 나누기 (F4-3)

동작이 많아 `actions.json` 이 300줄·15000바이트를 넘으면 `actions/01.json`, `actions/02.json`, … 로 나눈다. 파일마다 `{ entity, actions }` 이고 번호 순서대로 이어 읽는다. `actions.json` 과 `actions/` 를 함께 둘 수 없고 번호는 01 부터 빠짐없이 이어진다(F02).

## 업무 흐름 (F4)

`objects/<개체>/workflow.json` 은 admin WORKFLOW 항목 그대로다(`enabled`, `entity`, `startState`, `states`, `transitions`). 설계는 [F4-flow](design/F4-flow.md) 에 있다.

- 상태 필드는 이름이 `status` 인 선택형 필드다(결정 1). 상태 목록은 그 필드의 코드 그룹의 코드와 같아야 한다.
- 전이마다 동작 하나(`actionKey`)가 붙는다. 그 동작의 마지막 `update-self` 단계가 `status` 를 고정값 `to` 로 바꿔야 한다. 한 동작을 도착 상태가 같은 여러 전이에 붙일 수 있다.
- 흐름이 있으면 `status` 를 바꾸는 동작은 반드시 어느 전이에 붙어 있어야 한다.
- 검사: 도착 상태로 바꾸지 않는 전이 동작(W01), 상태 필드 없음(W02), 상태 목록과 코드가 다름(W03), 시작 상태에서 갈 수 없는 상태(W04, 경고), 전이 밖에서 상태를 바꾸는 동작(W05), 흐름이 켜진 개체에 시작 상태가 아닌 상태로 기록을 만드는 `create` 단계(W06). 상태 필드는 옛 이름(alias)으로 적어도 같은 필드로 본다. 이 검사는 `enabled` 와 상관없이 파일이 있으면 돈다.

## 결재 (F5)

`objects/<개체>/approval.json` 은 admin APPROVAL 을 `.extend` 로 넓힌 `ObjectApproval` 이다. 더한 것은 셋뿐이다: `entity`, 정책의 `actionKeys`(붙는 전이 동작), 결재자 종류 `ORG_HEAD`. 설계는 [F5-approval](design/F5-approval.md) 에 있다.

- 정책은 `actionKeys` 의 동작을 실행할 때 조건(`condition`)이 맞으면 고른다. 둘 이상 맞으면 `priority` 가 큰 것이 이긴다. 맞는 정책이 없으면 결재 없이 바로 실행한다. "언제나"는 `not isEmpty status` 처럼 적는다.
- F5 가 받는 값: 단계는 `SEQUENTIAL`, 단계마다 결재자 하나, 종류 `ORG_HEAD`, 키 `requester`(기안자 조직의 조직장) 또는 `next`(앞 단계 결재자 조직의 위 조직장), `dueBusinessDays` 0, `alternateMembershipId` 없음. 그 밖은 B03 이다(`ROLE`·`MEMBERSHIP` 포함).
- 검사: 켜진 흐름의 전이에 붙지 않은 동작(B01), 없는 결재선(B02), 받지 않는 값(B03), 한 동작에 붙은 두 정책의 같은 우선순위(B04), 첫 단계(가장 작은 `order`) 결재자가 `requester` 가 아니거나 둘째 단계부터 `next` 가 아님(B05). 없는 동작은 R07, 조건의 필드·비교는 R02·R10, 겹치는 정책 id·결재선 key·단계 id·order 는 R08 이다.
- 결재가 붙어 있던 (개체, 동작)에서 정책이 빠지거나 그 정책의 조건이나 결재선(키, 단계)이 바뀌면 `diffBundles` 의 D09_APPROVAL_REMOVED 오류다(넓히기). `wideningOf` 는 `{ file: "metadata/objects/<개체>/approval.json", to: { kind: "approval-removed", action, policy } }` 를 내준다. 결재를 새로 붙이는 것은 좁히기라 통과한다. 가드 P6 는 아직 D09 선언을 만들지 않는다(`scripts/guard` 변경이 필요하다).
- 덮어쓰기 대상이 아니다. 파일이 없으면 아무것도 바뀌지 않는다.

## 알림 (F5)

`notifications.json` 은 admin NOTIFICATION 그대로다. 사건과 받는 사람은 정해져 있다(`NOTIFICATION_EVENTS`): `APPROVAL_REQUESTED`·`APPROVAL_CANCELLED` 는 `APPROVER`, `APPROVAL_APPROVED`·`APPROVAL_REJECTED` 는 `REQUESTER`, `RECORD_STATE_CHANGED` 는 `RECORD_OWNER`.

- `templateKey` 는 용어 키다. 두 언어 번역이 있어야 한다(R04). 그래서 `templates` 는 비워 둔다.
- 검사: 모르는 사건(N01), 사건에 맞지 않는 받는 사람(N02), `EMAIL`·빈 채널·비어 있지 않은 `templates`(N03), 같은 사건 두 번(R08).
- 파일이 없으면 알림이 없다(닫힌 기본값).

## 필드 종류

`text`, `decimal`, `date`, `boolean`, `enum` 은 admin 확장 필드와 같다. `integer`, `datetime`, `reference` 셋을 더했다.
`maxLength` 는 `text` 에만, `precision`·`scale` 은 `decimal` 에만, `enumCodeGroup` 은 `enum` 에만(꼭 있어야 함), `referenceObject` 는 `reference` 에만(꼭 있어야 함) 쓴다.
F13-304: `enum` 필드는 `enumCodeGroup` 대신 `commonCode`(ERP 대분류, 예 `BC527`)를 적을 수 있다. 그러면 선택값은 로그인한 사람 법인의 공통코드 표 `crm_base_code` 에서 사용 중인 코드(ERP 코드 = 대분류+코드)다. 둘을 함께 적거나 `dependsOn` 과 함께 쓰면 R10_OPTION_NOT_ALLOWED. 대분류에 코드가 있는지는 실행 때 정해진다(설정 검사는 보지 않는다).
`decimal` 의 `scale` 은 `precision` 보다 클 수 없다. 적지 않으면 `precision` 18, `scale` 4 로 본다(`DECIMAL_DEFAULT`). 그래서 `precision: 3` 만 적으면 오류(R10_DECIMAL_SCALE)다.

F10-1: 글자 필드에는 입력 형식 `format`(email, phone, url, bizno, zip, user)을, 정수·소수 필드에는 범위 `min`·`max` 를 둘 수 있다. 다른 형에 두면 R10_OPTION_NOT_ALLOWED, `min` 이 `max` 보다 크면 R10_RANGE_ORDER 다. 엔진은 저장할 때 이 형식과 범위를 검사한다(BAD_FORMAT, OUT_OF_RANGE).

F10-2: 코드 묶음은 위 묶음 `parentGroup` 을 가질 수 있다. 그러면 모든 값에 위 묶음의 코드 `parent` 가 있어야 하고, 위아래 연결이 돌면 안 된다. 선택형 필드의 `dependsOn` 은 같은 개체의 다른 선택형 필드이고, 그 필드의 코드 묶음이 이 필드 코드 묶음의 `parentGroup` 이어야 한다. 어기면 C10_PARENT 다. 엔진은 저장할 때 아래 값의 `parent` 가 위 값과 다르면 PARENT_MISMATCH 로 거절한다. 한 파일에 들어가지 않는 코드 묶음은 `codes/<묶음>/01.json, 02.json …` 으로 나눈다(각 파일은 값 일부를 가진 같은 묶음).

REQ-6: 숫자 필드(integer, decimal)는 `formula` 를 가질 수 있다. 식은 `{ "field": "<같은 개체의 숫자 필드>" }`, `{ "value": 숫자 }`, `{ "op": "add|sub|mul|div", "args": [식, 식, …] }`, `{ "op": "round", "arg": 식, "scale": 자리수 }` 로 짠다. 엔진은 저장할 때마다 기록 전체로 값을 계산해 함께 저장하고, 누구도 직접 쓸 수 없다(READ_ONLY_FIELD). 빈 값을 읽거나 0 으로 나누면 결과는 빈 값이다. 숫자 필드가 아니거나, 필수이거나, 읽는 필드가 같은 개체의 살아 있는 숫자 필드가 아니거나, 계산 필드끼리 돌고 돌면 C11_FORMULA 다.

F16-3: 숫자 필드는 `rollup` 으로 하위 기록의 합계를 가질 수 있다. `{ "object": "<하위 개체>", "via": "<하위 개체에서 이 개체를 가리키는 참조 필드>", "op": "sum|count", "field": "<sum 일 때 하위 개체의 숫자 필드>" }`. 하위 기록을 만들고·고치고(참조를 옮기는 것 포함)·지울 때마다, 그리고 동작 단계가 하위 기록을 만들 때, 같은 트랜잭션에서 상위 행을 잠그고 그 회사의 하위 행 전체(행 권한과 상관없이)로 다시 계산해 저장한다. 상위의 계산 필드와 변경 기록도 함께 따라간다. 하위가 없으면 sum 은 0 이다. 누구도 직접 쓸 수 없다(READ_ONLY_FIELD). 숫자 필드가 아니거나, 필수이거나, `formula` 와 함께 있거나, 하위 개체·via 참조가 맞지 않거나, sum 의 field 가 하위 개체의 살아 있는 숫자 필드가 아니거나 다른 합계이거나, count 에 field 가 있으면 C12_ROLLUP 이다. 합계가 어떤 값과 같아야 하는 조건(예: 수금계획 합계 = 계약 금액)은 계산 필드(차액)와 ACTION 규칙(동작 끄기)으로 표현한다. 데이터 이관(F9) 실행기로 넣은 하위 행은 아직 합계를 다시 계산하지 않는다.

F15-2: 개체 정의(`object.json`)의 `comments: { enabled: true }` 는 상세 화면에 코멘트 칸을 둔다. 코멘트는 표 `crm_record_comment` 에 쌓이고(`GET|POST /api/engine/objects/<개체>/records/<id>/comments`, `DELETE …/comments/<cid>`), 고칠 수 없다. 기록을 읽을 수 있는 사람은 누구나 쓰고(읽기 전용으로 보는 사람, 결재 중인 기록 포함), 쓴 사람이나 그 기록을 쓸 수 있는 개체 delete 권한자가 숨긴다(행은 남음). 1~2000자(COMMENT_BODY), 꺼진 개체는 COMMENTS_OFF.

F16-4: 개체 정의(`object.json`)의 `lines` 는 상세 화면에서 하위 기록을 한 표로 고치고 한 번에 저장하게 한다. `{ "object": "<하위 개체>", "via": "<이 개체를 가리키는 하위 참조 필드>", "columns": [하위 필드…], "numberField": "<정수 필드, 줄 순서대로 1, 2, … 를 엔진이 넣음>", "split": { "amount": "<칸에 있는 하위 숫자 필드>", "of": "<이 개체의 숫자 필드>" } }`. 저장은 `PUT /api/engine/objects/<개체>/records/<id>/lines/<하위 개체>` 에 `{ rows: [{ id?, values }], removed: [id] }` 다. 한 트랜잭션에서 상위 행을 잠그고(결재 중이면 409), 지울 줄·고칠 줄·새 줄을 하나씩 보통 지우기·고치기·만들기와 같은 검사로 쓴다. via 는 상위로, 번호 필드는 줄 자리로 엔진이 정한다. 하나라도 거절되면 모두 되돌리고 오류에 줄 자리(`row`, 0부터; 지울 줄은 `removed`)를 붙인다. 다른 기록의 줄은 404 다. 하위 개체가 없거나, via 가 맞지 않거나, 같은 하위 개체를 두 번 두거나, 칸이 하위의 살아 있는 필드가 아니거나(via·번호 필드 포함), 번호 필드가 정수가 아니거나, split 이 맞지 않으면 C13_LINES 다.

F17-2: 개체 정의의 `uniqueKeys` 는 한 법인 안에서 두 기록이 같은 값을 가질 수 없는 필드 묶음이다(최대 3묶음, 묶음마다 1~5필드). 빈 값도 하나의 값으로 본다. 만들기·고치기(여러 줄 저장 포함) 트랜잭션 안에서 쓴 뒤 같은 값의 다른 행을 세어(행 권한과 상관없이) 있으면 409 DUPLICATE_RECORD 로 되돌리고, 묶음의 필드마다 `DUPLICATE` 오류를 붙인다. 묶음 안이나 묶음끼리 겹치거나, 감춘 필드면 C16_UNIQUE_KEY, 없는 필드는 R02 다. 영업 목표는 (기간 구분, 기간 시작일, 대상 구분, 조직, 사원) 하나에 한 건이다. 동시에 같은 값을 쓰는 두 트랜잭션은 막지 못한다(표에 유일 색인이 없다).

F17-2: 여러 줄 편집(`lines`)의 `copy` 는 상위 기록의 필드를 저장하는 모든 줄에 그대로 넣는다(영업 목표의 기간 구분·기간 시작일). 상위와 하위에 같은 종류로 있는 살아 있는 필드여야 하고, 칸·via·번호 필드와 겹치면 C13_LINES 다.

F17-2: 화면 오류 문구는 `<개체>.text.error.<코드>` 가 있으면 그것을, 없으면 `engine.error.<코드>` 를 쓴다(엔진 화면 `errorText`).

F10-4: 업무 흐름(workflow.json)의 `stateDetails` 는 상태마다 상세 화면 단계 막대 아래 보일 핵심 항목 `keyFields`(필드, 최대 8개)와 안내 문구 `guideKey`(용어 키, 선택)를 둔다. 상태가 `states` 에 없거나 두 번 나오거나, 필드가 개체에 없거나 두 번 나오면 W10_STATE_DETAIL 이다. 핵심 항목은 쓰이는 필드로 세어 숨길 수 없다.

F10-5: 한 파일에 들어가지 않는 화면은 `objects/<개체>/screens/<화면>/01.json, 02.json …` 으로 나눈다. 각 파일은 같은 화면의 화면 설정 전체 꼴이고, 읽을 때 번호 순서로 탭·구역·필드 배치를 이어 붙인다. 쓰는 쪽(화면 편집기, 필드 편집기, `filesFromBundle`)은 첫 파일에 탭과 구역을, 그 뒤에 필드 배치를 넣고, 한 파일에 들어가면 나누지 않는다. 한 파일과 조각 폴더를 함께 두거나 번호가 비면 F02 다.

## 검사 함수

| 함수 | 하는 일 |
| --- | --- |
| `validateBundle(bundle)` | 묶음 하나의 참조를 검사한다. 덮어쓰기를 범위별로 적용한 결과도 검사한다. |
| `diffBundles(base, head)` | 기준과 지금을 비교한다. 지우기·이름 바꾸기·종류 바꾸기를 잡는다(ADR 0004). |
| `bundleFromFiles(files)` / `filesFromBundle(bundle)` | 파일 목록과 묶음을 서로 바꾼다. 파일을 직접 읽지 않는다. |

모든 결과는 `{ code, severity, path, message }` 목록이고, 경로·코드·문구 순으로 정렬된다. 같은 입력이면 같은 순서다.
오류(`error`)가 하나라도 있으면 저장하지 않는 것이 원칙이다. 경고(`warning`)는 알려 주기만 한다.

## 닫힌 이름과 열린 이름

- 닫힘(없는 이름이면 오류): 개체, 필드(별칭·`x_` 확장 필드 포함), 화면의 구역·탭, 문구 키(필요한 모든 언어), 코드 그룹, 참조 개체,
  동작, 기능(`features.json`), 권한(admin `permissionCatalog`, 행 권한 규칙의 `permission` 포함), 업무 상태, 상위 메뉴.
- 열림(아직 검사하지 않음): 메뉴의 `routeKey`, 확장 필드 `enumValues`, 번호 등 이 묶음에 없는 도메인.
- 범위 연결: 국가(`HQ:KR`) 덮어쓰기는 그 템플릿(`HQ`) 덮어쓰기 위에 얹어 검사한다. 법인 덮어쓰기는 소속을 모르므로 기본 설정 위에만 얹는다.

## 검사 코드

이 표는 `renderIssueCodeTable()` 로 만든다. 코드와 다르면 `tests/metadata/docs.test.cjs` 가 실패한다. 손으로 고치지 않는다.

<!-- issue-codes:start -->
| 코드 | 심각도 | 검사 함수 | 문구 |
| --- | --- | --- | --- |
| `A01_ACTION_UNKNOWN_INPUT` | error | `validateBundle` | 동작의 입력 "{input}" 이(가) 없습니다. 동작의 inputs 에 먼저 적으세요. |
| `A02_ACTION_UNKNOWN_STEP` | error | `validateBundle` | 동작 단계 "{step}" 이(가) 없거나 이 단계보다 뒤에 있습니다. 앞 단계에서 만든 기록만 가리킬 수 있습니다. |
| `A03_ACTION_VALUE_TYPE` | error | `validateBundle` | 동작이 필드 "{field}" 에 넣는 값의 종류가 맞지 않습니다(필요: {expected}, 주는 것: {given}). |
| `A04_ACTION_SYSTEM_FIELD` | error | `validateBundle` | 동작은 시스템 필드 "{field}" 을(를) 채울 수 없습니다. |
| `A05_ACTION_SKIP_INPUT` | error | `validateBundle` | 단계의 skipIf "{input}" 은(는) 참 거짓(boolean) 입력이어야 합니다. |
| `A06_ACTION_WITHIN` | error | `validateBundle` | 참조 입력 "{input}" 의 within 이 맞지 않습니다: {reason}. |
| `B01_APPROVAL_NOT_TRANSITION` | error | `validateBundle` | 결재가 붙은 동작 "{action}" 이(가) 켜진 업무 흐름의 어느 전이에도 붙어 있지 않습니다. 결재는 전이 동작에만 붙입니다. |
| `B02_APPROVAL_UNKNOWN_ROUTE` | error | `validateBundle` | 결재 정책 "{policy}" 의 결재선 "{route}" 이(가) routes 에 없습니다. |
| `B03_APPROVAL_UNSUPPORTED` | error | `validateBundle` | 결재 설정의 "{field}" 값 "{value}" 은(는) 아직 쓸 수 없습니다. 단계는 SEQUENTIAL, 결재자는 ORG_HEAD 하나(requester 또는 next), 기한 0, 대결재자 없음만 됩니다. |
| `B04_APPROVAL_PRIORITY_TIE` | error | `validateBundle` | 동작 "{action}" 에 붙은 결재 정책 "{policy}" 와 "{other}" 의 우선순위가 같습니다. 어느 것이 이길지 정해지도록 priority 를 다르게 적으세요. |
| `B05_APPROVAL_FIRST_STEP` | error | `validateBundle` | 결재선 "{route}" 의 첫 단계 결재자는 requester(기안자 조직의 조직장)여야 하고, 둘째 단계부터는 next 여야 합니다. |
| `C10_PARENT` | error | `validateBundle` | 연결 선택 "{name}" 이(가) 맞지 않습니다: {detail}. |
| `C11_FORMULA` | error | `validateBundle` | 계산 필드 "{name}" 의 식이 맞지 않습니다: {detail}. |
| `C12_ROLLUP` | error | `validateBundle` | 하위 합계 필드 "{name}" 이(가) 맞지 않습니다: {detail}. |
| `C13_LINES` | error | `validateBundle` | 여러 줄 편집 "{name}" 이(가) 맞지 않습니다: {detail}. |
| `C14_REFERENCE_FILTER` | error | `validateBundle` | 필드 "{field}" 은(는) 참조 필드가 아니어서 고르기 조건(referenceFilter)을 둘 수 없습니다. |
| `C15_SETTING` | error | `validateBundle` | 법인 설정 "{key}" 의 값 {value} 이(가) 맞지 않습니다. 아는 설정 키(SETTING_KINDS)여야 하고, 값은 그 설정의 종류에 맞아야 하며, 한 법인을 두 번 적을 수 없습니다. |
| `C16_UNIQUE_KEY` | error | `validateBundle` | 겹치면 안 되는 필드 묶음(uniqueKeys) "{name}" 이(가) 맞지 않습니다. 개체의 살아 있는 필드여야 하고, 묶음 안과 묶음끼리 겹치면 안 됩니다. |
| `D01_REMOVED_WITHOUT_DEPRECATION` | error | `diffBundles` | {kind} "{key}" 이(가) 폐기 예정 표시 없이 사라졌습니다. |
| `D02_RENAMED_WITHOUT_ALIAS` | error | `diffBundles` | {kind} "{key}" 의 이름이 "{to}" 로 바뀐 것 같지만 옛 이름(alias)이 없습니다. |
| `D03_TYPE_CHANGED` | error | `diffBundles` | 필드 "{key}" 의 형식이 {from} 에서 {to} 로 바뀌었습니다. 허용된 넓힘이 아닙니다. |
| `D04_DEPRECATED_NEW_USE` | warning | `diffBundles` | 폐기 예정 필드 "{field}" 을(를) 새로 쓰기 시작했습니다. |
| `D05_ACCESS_WIDENED` | error | `diffBundles` | 개체 "{entity}" 의 행 권한 규칙 "{rule}" 이(가) 전보다 더 많은 행을 보이게 합니다. 권한을 넓히는 변경은 따로 승인받아야 합니다. |
| `D06_ALIAS_MERGES_FIELDS` | error | `diffBundles` | 필드 "{key}" 의 이름과 옛 이름(alias)이 전에 있던 서로 다른 필드 둘 이상을 가리킵니다. 한 필드는 전의 필드 하나만 이어받을 수 있습니다. |
| `D07_ORG_WIDENED` | error | `diffBundles` | 조직도에서 사용자 "{user}" 이(가) 전에는 못 보던 사람({gained})의 기록을 보게 됩니다. 권한을 넓히는 변경은 따로 승인받아야 합니다. |
| `D08_GRANT_WIDENED` | error | `diffBundles` | 역할 "{role}" 이(가) 전에는 못 하던 일({gained})을 할 수 있게 됩니다. 권한을 넓히는 변경은 따로 승인받아야 합니다. |
| `D09_APPROVAL_REMOVED` | error | `diffBundles` | 개체 "{entity}" 의 동작 "{action}" 에 붙어 있던 결재 정책 "{policy}" 이(가) 빠지거나 조건·결재선이 바뀌었습니다. 결재 없이 할 수 있게 되므로 따로 승인받아야 합니다. |
| `F01_UNKNOWN_FILE` | error | `bundleFromFiles` | 알 수 없는 파일입니다. 정해진 자리에 있는 파일만 읽습니다. |
| `F02_MISPLACED_FILE` | error | `bundleFromFiles` | 파일 자리와 내용이 맞지 않습니다: {detail} |
| `F03_INVALID_JSON` | error | `bundleFromFiles` | JSON 으로 읽을 수 없습니다. |
| `F04_TOO_LARGE` | error | `bundleFromFiles` | 파일이 너무 큽니다({lines}줄, {bytes}바이트). 300줄·15000바이트 안으로 나눕니다. |
| `M01_SCHEMA_INVALID` | error | `validateBundle` | 형식이 맞지 않습니다: {detail} |
| `M02_OVERLAY_INVALID` | error | `validateBundle` | 덮어쓰기(overlay)를 적용할 수 없습니다: {detail} |
| `M03_OVERLAY_TARGET_MISSING` | error | `validateBundle` | 덮어쓰기 대상 "{target}" 이(가) 기본 설정에 없습니다. |
| `N01_NOTIFICATION_UNKNOWN_EVENT` | error | `validateBundle` | 알림 사건 "{event}" 이(가) 없습니다. 쓸 수 있는 사건: {known}. |
| `N02_NOTIFICATION_RECIPIENT` | error | `validateBundle` | 알림 사건 "{event}" 의 받는 사람은 "{expected}" 이어야 합니다(지금: "{recipient}"). |
| `N03_NOTIFICATION_UNSUPPORTED` | error | `validateBundle` | 알림 설정을 쓸 수 없습니다: {detail} |
| `R01_UNKNOWN_ENTITY` | error | `validateBundle` | 개체 "{entity}" 이(가) 정의되어 있지 않습니다. |
| `R02_UNKNOWN_FIELD` | error | `validateBundle` | 개체 "{entity}" 에 필드 "{field}" 이(가) 없습니다. |
| `R03_UNKNOWN_SECTION` | error | `validateBundle` | 화면 "{screen}" 에 구역 "{section}" 이(가) 없습니다. |
| `R03_UNKNOWN_TAB` | error | `validateBundle` | 화면 "{screen}" 에 탭 "{tab}" 이(가) 없습니다. |
| `R04_MISSING_TRANSLATION` | error | `validateBundle` | 문구 키 "{labelKey}" 의 {locale} 번역이 없습니다. |
| `R05_UNKNOWN_CODE_GROUP` | error | `validateBundle` | 코드 그룹 "{group}" 이(가) 없습니다. |
| `R06_UNKNOWN_REFERENCE_OBJECT` | error | `validateBundle` | 참조 대상 개체 "{entity}" 이(가) 없습니다. |
| `R07_UNKNOWN_ACTION` | error | `validateBundle` | 동작 "{action}" 이(가) 개체 "{entity}" 에 없습니다. |
| `R07_UNKNOWN_FEATURE` | error | `validateBundle` | 기능 "{feature}" 이(가) 기능 목록에 없습니다. |
| `R07_UNKNOWN_MENU_PARENT` | error | `validateBundle` | 상위 메뉴 "{parent}" 이(가) 없습니다. |
| `R07_UNKNOWN_PERMISSION` | error | `validateBundle` | 권한 "{permission}" 이(가) 권한 목록에 없습니다. |
| `R07_UNKNOWN_STATE` | error | `validateBundle` | 상태 "{state}" 이(가) 업무 흐름의 상태 목록에 없습니다. |
| `R08_DUPLICATE_KEY` | error | `validateBundle` | 이름 "{key}" 이(가) 두 번 쓰였습니다({kind}). |
| `R09_ALIAS_USE` | warning | `validateBundle` | "{alias}" 는 옛 이름입니다. 새 이름 "{field}" 을(를) 쓰세요. |
| `R09_DEPRECATED_REQUIRED` | error | `validateBundle` | 폐기 예정 필드 "{field}" 을(를) 화면 "{screen}" 에서 필수로 둘 수 없습니다. |
| `R09_DEPRECATED_USE` | warning | `validateBundle` | 폐기 예정 필드 "{field}" 을(를) 쓰고 있습니다. "{replacedBy}" 로 바꾸세요. |
| `R09_REPLACED_BY_DEPRECATED` | error | `validateBundle` | "{key}" 을(를) 대신할 "{replacedBy}" 도 폐기 예정입니다. |
| `R09_REPLACED_BY_MISSING` | error | `validateBundle` | "{key}" 을(를) 대신할 "{replacedBy}" 이(가) 없습니다. |
| `R10_DECIMAL_SCALE` | error | `validateBundle` | 소수 필드 "{field}" 의 소수 자릿수({scale})가 전체 자릿수({precision})보다 큽니다. 적지 않은 값은 전체 18, 소수 4 로 봅니다. |
| `R10_ENUM_NEEDS_GROUP` | error | `validateBundle` | 선택형 필드 "{field}" 에 코드 그룹이 없습니다. |
| `R10_OPERATOR_TYPE` | error | `validateBundle` | 필드 "{field}"({type}) 은(는) 크기 비교("{op}")를 할 수 없습니다. |
| `R10_OPTION_NOT_ALLOWED` | error | `validateBundle` | 필드 "{field}"({type}) 에는 "{option}" 을(를) 쓸 수 없습니다. |
| `R10_RANGE_ORDER` | error | `validateBundle` | 필드 "{field}" 의 최솟값 {min} 이(가) 최댓값 {max} 보다 큽니다. |
| `R10_REFERENCE_NEEDS_OBJECT` | error | `validateBundle` | 참조 필드 "{field}" 에 참조 대상 개체가 없습니다. |
| `R10_REQUIRED_HIDDEN` | error | `validateBundle` | 필수 필드 "{field}" 이(가) 하나뿐인 입력 화면 "{screen}" 에 보이지 않습니다. |
| `R11_ACCESS_FIELD_TYPE` | error | `validateBundle` | 행 권한 규칙의 필드 "{field}"({type}) 에는 사용자·조직 ID 를 담을 수 없습니다. 글자(text)나 참조(reference) 필드를 쓰세요. |
| `R11_ACCESS_NONE_MIXED` | error | `validateBundle` | 행 권한 규칙 "none" 은 다른 규칙과 함께 둘 수 없습니다. 규칙은 하나라도 맞으면 보이므로 "none" 은 아무 뜻이 없습니다. |
| `R11_ACCESS_WHERE` | error | `validateBundle` | 행 권한 규칙의 값 조건(where)이 맞지 않습니다: 필드 "{field}" 은(는) 코드 묶음이 있는 선택형(enum) 필드여야 하고, 값 "{value}" 은(는) 그 묶음의 코드여야 하며 두 번 나오면 안 됩니다. |
| `R11_FILES` | error | `validateBundle` | 파일 설정(files)이 맞지 않습니다: "{field}" 의 값 "{value}" 을(를) 찾을 수 없습니다. kinds 는 있는 코드 묶음이어야 하고, shareOffWhen 은 코드 묶음이 있는 선택형(enum) 필드와 그 코드여야 합니다. |
| `R12_TITLE_FIELD_TYPE` | error | `validateBundle` | 제목 필드 "{field}" 는 글자 필드여야 합니다(지금: {type}). |
| `R13_MENU_CYCLE` | error | `validateBundle` | 메뉴 "{id}" 의 상위 메뉴가 돌고 돌아 자기 자신에게 돌아옵니다. |
| `R13_MENU_DEPTH` | error | `validateBundle` | 메뉴 "{id}" 가 너무 깊습니다. 메뉴는 {max}단계까지 둘 수 있습니다. |
| `R13_MENU_MOBILE_SLOT` | error | `validateBundle` | 아래 막대 {slot}번 칸을 메뉴 "{other}" 와 "{id}" 가 함께 씁니다. 칸마다 메뉴 하나만 둘 수 있습니다. |
| `R13_MENU_TARGET` | error | `validateBundle` | 메뉴 "{id}" 에 개체(object)와 주소(route)를 함께 둘 수 없습니다. 하나만 고르세요. |
| `S01_DUPLICATE_PERMISSION_SET` | error | `validateBundle` | 권한 세트 "{key}" 이(가) 두 번 정의되었습니다. |
| `S02_UNKNOWN_PERMISSION_SET` | error | `validateBundle` | 프로필 "{profile}" 이(가) 쓰는 권한 세트 "{key}" 이(가) 없습니다. |
| `S03_UNKNOWN_OBJECT` | error | `validateBundle` | 권한 세트 "{key}" 이(가) 없는 개체 "{entity}" 에 권한을 줍니다. |
| `S04_UNKNOWN_FIELD` | error | `validateBundle` | 권한 세트 "{key}" 이(가) 개체 "{entity}" 에 없는 필드 "{field}" 에 권한을 줍니다. |
| `S05_DUPLICATE_PROFILE` | error | `validateBundle` | 프로필 "{key}" 이(가) 두 번 정의되었습니다. |
| `S06_DUPLICATE_ORG_CHART` | error | `validateBundle` | 회사 {companyId} 의 조직도가 두 개 있습니다. 회사마다 조직도는 하나입니다. |
| `S07_DUPLICATE_UNIT` | error | `validateBundle` | 조직도 "{chart}" 에 조직 "{unit}" 이(가) 두 번 있습니다. |
| `S08_UNKNOWN_PARENT` | error | `validateBundle` | 조직도 "{chart}" 의 조직 "{unit}" 의 상위 조직 "{parent}" 이(가) 없습니다. |
| `S09_ORG_CYCLE` | error | `validateBundle` | 조직도 "{chart}" 의 조직 "{unit}" 이(가) 자기 아래 조직을 상위로 가리킵니다(순환). |
| `S10_UNKNOWN_UNIT` | error | `validateBundle` | 조직도 "{chart}" 의 사용자 "{user}" 이(가) 없는 조직 "{unit}" 에 배정되었습니다. |
| `S11_DUPLICATE_MEMBER` | error | `validateBundle` | 조직도 "{chart}" 에 사용자 "{user}" 이(가) 두 조직 이상에 배정되었습니다. 사용자는 한 조직에만 둡니다. |
| `W01_WORKFLOW_ACTION_STATE` | error | `validateBundle` | 업무 흐름 전이 {from} → {to} 의 동작 "{action}" 이(가) 상태(status)를 "{to}" 로 바꾸지 않습니다. 동작의 마지막 update-self 단계에 status 고정값 "{to}" 를 적으세요. |
| `W02_WORKFLOW_NO_STATE_FIELD` | error | `validateBundle` | 업무 흐름이 있는 개체 "{entity}" 에 상태 필드 status(선택형, 코드 그룹 있음)가 없습니다. |
| `W03_WORKFLOW_STATES_CODES` | error | `validateBundle` | 업무 흐름의 상태 목록이 상태 필드의 코드 그룹 "{group}" 과 다릅니다(흐름에만: {onlyFlow}, 코드에만: {onlyCodes}). |
| `W04_WORKFLOW_UNREACHABLE` | warning | `validateBundle` | 상태 "{state}" 은(는) 시작 상태에서 어떤 전이로도 갈 수 없습니다. |
| `W05_WORKFLOW_ACTION_OUTSIDE` | error | `validateBundle` | 동작 "{action}" 이(가) 상태(status)를 바꾸지만 업무 흐름의 어느 전이에도 붙어 있지 않습니다. 상태는 전이에 붙은 동작으로만 바꿉니다. |
| `W06_WORKFLOW_CREATE_STATE` | error | `validateBundle` | 동작 "{action}" 이(가) 업무 흐름이 켜진 개체 "{entity}" 의 기록을 만들면서 상태(status)를 시작 상태 "{state}" 가 아닌 값으로 넣습니다. 비워 두거나 "{state}" 를 넣으세요. |
| `W10_STATE_DETAIL` | error | `validateBundle` | 단계 "{state}" 의 핵심 항목 설정(stateDetails)이 맞지 않습니다: {detail}. |
<!-- issue-codes:end -->

## 하위 호환의 허용 표

종류 바꾸기는 `integer → decimal`, `date → datetime`, `text → enum`(F10-3) 만 허용한다(`SAFE_TYPE_WIDENINGS`). 앞의 둘은 저장된 값이 그대로 유효하고, 비교·정렬의 뜻이 바뀌지 않는다. `text → enum` 은 코드도 같은 글자 열에 담기므로 저장된 값이 깨지지 않는다. 코드가 아닌 값은 적힌 그대로 남아 보이고, 필드 편집기는 그런 값이 있는 동안 이 바꾸기를 받지 않는다(TYPE_CHANGE_DATA).
목록 보기·동작·메뉴는 admin 형식에 폐기 예정 칸이 없어서 `metadata/deprecations.json` 에 적어 둔 뒤에 지운다.

## 가드 연결 (F1-2)

- G12 `metadata-valid`: `pnpm guard`·`pnpm crm check` 가 `metadata/` 를 `bundleFromFiles` + `validateBundle` 로 검사한다. 오류(error)가 하나라도 있으면 실패, 경고(warning)는 실패로 세지 않는다. 검사기를 읽지 못하면 통과가 아니라 가드 오류(종료 코드 2)다.
- P6 `metadata-compat`: 보호 검사(`--protect`)가 기준 브랜치의 `metadata/` 와 `diffBundles` 로 비교한다. 행 권한 넓히기(D05)만 규칙 하나씩 `guard-raises.json` 에 예외로 선언할 수 있다(ADR 0007, `docs/framework/ci-gates.md`). 그 밖의 것(읽지 못함, D01~D03)은 예외로 선언할 수 없다.
- 리드 개체(`metadata/objects/lead/`)는 기존 lead-* 계약이 쓰는 열 ID 와 같은 필드만 가진다. `tests/metadata/lead.test.cjs` 가 양쪽을 맞춰 본다.

## 아직 없는 것

- 흐름 편집기(F4), 관리자 스크립트(F7), DB 저장, 화면 렌더러.
