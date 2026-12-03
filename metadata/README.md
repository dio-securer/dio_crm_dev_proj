# metadata — 설정 구역

화면, 객체, 필드, 목록, 권한처럼 "무엇을 보여 주고 무엇을 저장할지"를 값으로 적어 두는 곳입니다. 코드는 없습니다.

## 무엇이 들어가나

형식과 검사는 [docs/framework/metamodel.md](../docs/framework/metamodel.md) 에 있습니다. 지금 있는 개체는 리드(`objects/lead/`, F1-2), 리드에 붙는 활동(`objects/activity/`, F3-5), 전환에 쓰는 거래처·고객 담당자·영업기회(`objects/account/`, `contact/`, `opportunity/`, F3-6)입니다. 활동은 `lead` 참조 필드가 있어 리드 상세 화면에 관련 목록으로 보입니다. 필드는 기존 리드 목록 계약이 쓰는 열과 같습니다.
리드는 본보기 개체입니다(F1-3). 데이터 필드, 상세 화면(`screens/detail.json`), 입력 화면(`screens/create.json`), 목록 보기 두 개, 두 언어 문구를 모두 갖추고 있습니다.
리드에는 동작(`actions.json`)이 없습니다. 동작에는 기능(`features.json`)과 권한이 있어야 하는데, admin 권한 목록에 리드 권한이 아직 없기 때문입니다.

## 리드에 필드 하나 더하기

1. `objects/lead/fields.json` 의 `fields` 끝에 필드를 더합니다. 예: `{ "aliases": [], "key": "website", "labelKey": "lead.field.website", "required": false, "system": false, "type": "text" }`.
   선택형(`enum`)이면 `codes/<그룹>.json` 을 만들고 `enumCodeGroup` 에 그 그룹을 적습니다.
2. `terms/ko-KR/lead.json` 과 `terms/en-US/lead.json` 에 `lead.field.website` 문구를 둘 다 넣습니다. 하나라도 빠지면 G12 가 실패합니다.
3. 화면에 보이려면 `screens/detail.json`(와 필요하면 `screens/create.json`)의 `fields.fields` 에 `{ "key": "website", "sectionId": "info", ... }` 를 더합니다. `sectionId` 는 그 화면에 있는 구역이어야 합니다.
   필수(`required: true`) 필드는 입력 화면에 보여야 합니다.
4. 목록에 열로 보이려면 `list-views.json` 의 `columns` 에 키를 더합니다.
5. `pnpm crm check` 를 돌려 G12 가 PASS 인지 봅니다.

이미 있는 필드를 지우거나 이름·종류를 바꾸지 않습니다(P6). 먼저 `deprecated` 로 폐기 예정 표시를 하고, 새 이름이 필요하면 옛 이름을 `aliases` 에 남깁니다.


## 파일 자리 (F1-1 에서 정함)

관심사 하나에 작은 파일 하나입니다. 아래에 없는 자리의 파일은 `bundleFromFiles` 가 오류(F01, F02)로 냅니다. `README.md` 와 `.gitkeep` 은 어디에 있어도 읽지 않습니다.

| 파일 | 담는 것 |
| --- | --- |
| `objects/<개체>/object.json` | 개체 정의(`ObjectDef`) 중 필드 목록을 뺀 것. `key` 는 폴더 이름과 같아야 합니다. |
| `objects/<개체>/fields.json` | `{ "fields": [...] }` 데이터 필드 정의. 너무 크면 대신 `fields/01.json`, `fields/02.json`… 로 나눕니다(둘을 같이 두면 오류). |
| `objects/<개체>/screens/<화면 키>.json` | `{ "screen": SCREEN, "fields": FIELD }`. 파일 이름은 `screenKey` 와 같아야 합니다. 화면 키가 `create` 로 시작하면 입력 화면입니다. |
| `objects/<개체>/list-views.json` | admin `LIST_VIEW` |
| `objects/<개체>/actions.json` | admin `ACTION` |
| `objects/<개체>/rules.json` | admin `RULE` |
| `objects/<개체>/workflow.json` | admin `WORKFLOW` |
| `objects/<개체>/access.json` | 행 권한 규칙 `ObjectAccess` (없으면 아무 행도 보이지 않음) |
| `objects/<개체>/approval.json` | 결재 `ObjectApproval` (admin `APPROVAL` 을 넓힘, F5. 없으면 결재 없음) |
| `menu.json` | 엔진 메뉴 (F12, contracts `menu-schemas.ts`): 묶음·엔진 개체·주소, 아래 막대 칸, 쓰는 법인 |
| `features.json` | admin `FEATURE` |
| `notifications.json` | admin `NOTIFICATION` (앱 안 알림, F5. 없으면 알림 없음) |
| `codes/<그룹 키>.json` | admin `CODE` 의 그룹 하나. 파일 이름은 그룹 `key` 와 같아야 합니다. |
| `terms/<언어>/<앞부분>.json` | `{ "문구 키": "번역" }`. 언어는 admin `TERM` 의 언어(`ko-KR`, `en-US`)만 됩니다. 문구 키는 `<앞부분>.` 으로 시작해야 하고, 점이 없는 키는 `_root.json` 에 둡니다. |
| `terms/semantic.json` | `{ "terms": [...] }` admin `TERM` 의 의미 키 연결. |
| `deprecations.json` | `{ "items": [...] }` 목록 보기·동작·메뉴의 폐기 예정 기록. |
| `overlays/<범위>/<범위 키>/<도메인>[.<개체>[.<화면 키>]].json` | `{ "overrides": [...] }` admin 덮어쓰기 연산. 범위는 `TEMPLATE`, `COUNTRY`, `COMPANY`. 범위 키의 `:` 는 `~` 로 씁니다(`HQ:KR` → `HQ~KR`). |

예: 한 법인에서 메뉴 하나를 빼려면 `overlays/COMPANY/<법인 ID>/MENU.json` 에 `{ "overrides": [{ "op": "REMOVE_ITEM", "path": [{ "property": "nodes" }, { "itemKey": "<메뉴 id>" }] }] }` 를 둡니다.
화면에서 필드를 숨기려면 `FIELD.<개체>.<화면 키>.json` 에 `SET` 으로 `visible` 을 `false` 로 둡니다. 개체의 데이터 정의는 덮어쓸 수 없습니다.

모든 파일은 키를 정렬한 2칸 들여쓰기 JSON 이고 줄바꿈으로 끝납니다(`filesFromBundle` 이 쓰는 형식). 한 파일은 300줄·15000바이트를 넘을 수 없습니다(F04).

## 누가 고치나

- 새 화면이나 필드가 필요할 때 AI 작업자가 이곳의 설정 파일을 고칩니다.
- 사람은 결과 화면을 보고 승인합니다. 이 폴더의 파일을 직접 읽을 필요는 없습니다.

## 적용되는 규칙

| 규칙 | 내용 |
| --- | --- |
| G01 | `.json` `.yaml` `.yml` `.md` 파일만 둘 수 있습니다(빈 폴더 표시용 `.gitkeep` 은 허용). 코드 파일을 두면 `pnpm guard` 가 실패합니다. |
| G03 | 설정 파일도 한 파일 300줄을 넘을 수 없습니다. 넘으면 나눕니다. |
| G12 | 위 자리에 맞지 않는 파일, 형식이 틀린 값, 없는 필드·문구·코드를 가리키는 참조가 있으면 `pnpm guard` 가 실패합니다. |
| P6 | 기준 브랜치에 있던 필드 등을 폐기 예정 표시 없이 지우거나 이름·종류를 바꾸면 보호 검사가 실패합니다. |

규칙 전체 설명: [docs/framework/guard-rules.md](../docs/framework/guard-rules.md)
