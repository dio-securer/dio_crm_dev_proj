# F6 화면 편집기 설계 (초안, 2026-12-01)

정의는 [F6-definition](F6-definition.md)이다. 이 설계는 정의의 추천안(배치만 편집, 내려받기로 저장소에 넣기, 목록 열은 다음에, 리드 본보기)을 바탕으로 쓴다. 정의 결정이 다르게 나면 고친다.

## 지금 있는 것

- 화면 설정 파일: `metadata/objects/<개체>/screens/<화면>.json` = `{ screen: SCREEN, fields: FIELD }`(`screenEntrySchema`). 리드는 `create`, `detail` 두 화면이다.
- 구역·탭 이름은 용어 키(`lead.section.info`)이고, 문구는 `metadata/terms/<언어>/<이름공간>.json` 에 있다. 두 언어(ko-KR, en-US)가 다 있어야 한다(R04).
- 불러올 때 검사(`check-object.ts`): 탭·구역·필드 이름 겹침, 없는 탭·구역(R03), 없는 문구(R04), 입력 화면에서 필수 필드 숨김(R10), 없는 필드 등.
- 엔진은 화면의 `readOnly` 를 쓰기 거절에 쓴다(`readOnlyFields`). 화면의 `visible` 은 그리기만 바꾸고, 읽기 권한은 `access.json` 의 필드 권한이 정한다.
- 버전 틀(`packages/engine/src/versions/`): stage 는 게시본 파일 전체를 복사해 새 버전으로 넣고, publish 는 그 파일 전체를 게시본으로 바꾼다. 올려 둔 뒤 다른 게시가 있어도 막지 않는다(아래 "늦은 게시").
- F4 흐름 편집기: `WorkflowAdmin.read/stage`, `/api/engine/metadata/workflows/:object`, 화면 `/engine-admin/workflow/:object`.

## 편집기가 바꾸는 것

| 바꿀 수 있음 | 바꿀 수 없음(서버가 거절) |
| --- | --- |
| 필드의 `sectionId`, `order`, `visible` | 필드의 `readOnly`, `required`, `labelKey`, `default`, `maxLength`, 필드 더하기·빼기, `extensionDefinitions` |
| 구역의 `tabId`, `order`, `columns`(1–3), 구역 더하기, 빈 구역 빼기 | 이미 있는 구역·탭의 이름 키 바꾸기 |
| 탭의 `order`, 탭 더하기, 빈 탭 빼기 | 화면 더하기·빼기, `screenKey`·`entity` |
| 새 구역·탭의 이름(두 언어) | 이미 있는 문구 고치기 |

- 서버는 받은 화면을 게시본 화면과 비교해 오른쪽 열이 하나라도 다르면 422 `SCREEN_EDIT_NOT_ALLOWED`(어느 경로가 왜)로 거절한다. 화면 버튼을 숨기는 것만으로 막지 않는다.
- 새 구역·탭의 id 는 서버가 아니라 편집기가 `section_2`, `tab_2` 처럼 겹치지 않게 만든다. 이름 키는 `<개체>.section.<id>`, `<개체>.tab.<id>` 로 정해져 있고, 이미 그 키의 문구가 있으면 거절한다(남의 문구를 덮지 않음).
- 새 이름 문구는 `metadata/terms/ko-KR/<개체>.json`, `metadata/terms/en-US/<개체>.json` 에 더한다. 빈 구역·탭을 빼도 그 문구는 지우지 않는다(다른 곳이 쓸 수 있음).

## 엔진 서버 (F6-1)

`packages/engine/src/versions/screen-admin.ts` 에 `ScreenAdmin`(F4 `WorkflowAdmin` 과 같은 모양).

- `read(object, screen, actor, locale)` → 편집 모델:
  - `screen`: 게시본의 화면 설정 그대로(SCREEN, FIELD).
  - `fields`: 그 개체 필드의 키, 형식, 이름(locale 로 번역), 시스템 필드인지, 이 화면에서 필수인지·읽기 전용인지(편집기가 자물쇠 표시를 하려고).
  - `labels`: 화면이 쓰는 탭·구역 이름 키의 번역.
  - `screens`: 그 개체의 화면 목록(화면 고르기용).
  - `publishedVersionId`: 지금 게시본 id(늦은 게시 막기에 씀).
  - `canPublish`: `config.publish.scope` 가 있는지.
- `stage(object, screen, body, actor)`: body = `{ screen, newLabels: { key, ko, en }[], baseVersionId, note? }`.
  1. `config.edit` 확인(403).
  2. 게시본이 `baseVersionId` 가 아니면 409 `STALE_BASE`(편집하는 동안 누가 게시함).
  3. 위 "바꿀 수 없음" 비교(422 `SCREEN_EDIT_NOT_ALLOWED`).
  4. 그 화면 파일과 문구 두 파일만 바꾼 파일 묶음으로 `loadRuntimeModel` 검사(422 `INVALID_METADATA`, details 에 검사 코드·경로).
  5. 통과하면 stage(버전 id 반환).
- 화면 파일 경로는 `metadata/objects/<개체>/screens/<화면>.json` 하나로 정한다(지금 저장소 배치). 화면 파일이 나뉘어 있거나 다른 곳이면 404 로 거절하고 보고서에 적는다.
- 내려받기: `GET .../screens/:object/:screen/versions/:id/files` → 그 버전에서 이 편집이 바꾼 파일(화면 하나, 문구 둘)의 경로와 내용. 저장소의 같은 경로에 그대로 넣으면 된다(결정 2).

### 늦은 게시 막기 (모든 올려 둔 버전)

지금은 v5 를 바탕으로 올려 둔 버전을, 그 사이 v6 이 게시된 뒤에 게시하면 v6 의 바뀐 것이 소리 없이 사라진다. 흐름 편집기(F4)도 같다.

- 버전에 `baseId`(올려 둘 때의 게시본 id)를 적는다. 표 `crm_meta_version` 에 `base_id INT NULL` 열을 `IF COL_LENGTH` 로 확인한 뒤 더한다.
- publish 때 `baseId` 가 있고 지금 게시본과 다르면 409 `STALE_BASE` 로 거절한다. 다시 편집해서 올려야 한다.
- `baseId` 가 없는 옛 버전과 저장소 설정 게시(실증 스크립트)는 지금처럼 된다.
- 흐름 편집기와 화면 편집기 모두 `baseId` 를 적는다. 엔진 `versions` 와 `backend/src/database/crm-meta-*` 를 고친다(보호 파일 아님).

## 배치 바꾸기 순수 함수 (F6-2)

`frontend/src/admin/screen/screen-model.ts`(새 폴더, F4 의 `admin/workflow` 옆). 끌기와 버튼이 같은 함수를 부른다.

- `moveField(draft, fieldKey, toSectionId, toIndex)`: 옮긴 뒤 원래 구역과 새 구역의 `order` 를 0 부터 다시 매긴다.
- `moveSection(draft, sectionId, toTabId, toIndex)`, `moveTab(draft, tabId, toIndex)`.
- `setColumns`, `setVisible`, `addSection(tabId, ko, en)`, `addTab(ko, en)`, `removeSection`(필드가 있으면 거절), `removeTab`(구역이 있으면 거절).
- `diffScreen(published, draft)`: 바뀐 필드·구역·탭 목록(바뀐 것 표시와 "올려 둘 것 없음"에 씀).
- 모두 새 객체를 돌려준다. 되돌리기(취소)·다시 하기는 이 값들의 쌓기로 한다(최대 50).
- 테스트: 구역 안 이동, 구역 사이 이동, 끝·처음으로, 빈 구역 빼기 거절, 순서 다시 매기기, `readOnly`·`required` 는 어떤 함수로도 안 바뀜.

## 편집기 화면 (F6-3, F6-4)

주소 `/engine-admin/screens/:object/:screen`. `frontend/src/admin/screen/` 에 둔다. 한글 문구는 `frontend/src/i18n/locales/*/common.json` 의 `screenEditor.*`.

- **위:** 개체 이름, 화면 고르기(create·detail), 바뀐 수, 취소·다시 하기, 올려 두기·게시·되돌리기, 메모 입력.
- **가운데 판:** 탭 줄(끌어 순서), 탭 안에 구역 상자(끌어 순서, 열 수 고르기, 빼기), 구역 안에 필드 칸(끌어 옮기기, 보이기 끄기·켜기). 숨긴 필드는 흐리게 남겨 둔다. 필수·읽기 전용 필드는 자물쇠 표시(바꿀 수 없다는 뜻, 옮기기는 됨).
- **오른쪽:** 미리 보기. `@dio-crm/engine-ui` 의 `placeScreen` 으로 고친 배치를 그리고, 값은 가짜 기록 하나(필드 이름을 값으로). 데이터는 읽지 않는다.
- **끌기:** 브라우저 기본 drag and drop. 놓을 자리를 선으로 보인다.
- **키보드·휴대폰:** 칸마다 "위로", "아래로", "구역 옮기기(고르기)" 버튼. 끌기와 같은 함수.
- **떠날 때:** 바뀐 것이 있으면 떠나기 전에 묻는다(`beforeunload` 와 라우터 경고).
- **올려 두기 결과:** 성공이면 버전 번호와 "설정 파일로 내려받기"·게시 버튼. 실패면 검사 메시지를 필드·구역 옆에 붙이고 위에 목록으로도 보인다. `STALE_BASE` 면 "다른 사람이 먼저 게시했습니다. 새로 불러와 다시 편집하세요."
- **게시:** 넓히기 확인이 필요하면(배치만 바꾸면 생기지 않음) 서버의 `INCOMPATIBLE` 을 그대로 보인다.
- **되돌리기:** 게시본 전체를 바로 전 게시본으로 돌린다(F2 그대로). 화면 하나만 돌리는 것이 아니라는 안내를 버튼 옆에 적는다.
- 메뉴 연결: 관리자 메뉴에 "화면 편집"(F4 흐름 편집기도 함께 메뉴에 넣는다). `App.tsx` 라우트 하나.

## 권한

- 읽기·올려 두기: `config.edit`. 게시·되돌리기: `config.publish.scope`. 모두 서버가 막고, 화면은 버튼을 숨기기만 한다(F2·F4 와 같음).
- 화면에서 필드를 숨기는 것은 보안이 아니다. 숨긴 필드도 API 로는 읽힌다(필드 권한은 `access.json`). 편집기에 이 안내를 적는다.

## 본보기: 리드

- 리드 `create`, `detail` 화면을 편집기로 연다.
- 실증(F6-5)에서 하는 일: 상세 화면에서 필드 하나를 다른 구역으로 옮기고, 새 구역 하나를 두 언어 이름으로 더해 올려 둔다 → 게시 → `/api/engine/objects/lead/ui` 모델의 배치가 바뀐 것 확인 → 읽기 전용을 바꾼 요청은 422 → 오래된 `baseVersionId` 는 409 → 되돌리기 → 옛 배치 확인. 끝나면 게시본은 시작 때 것이다(되돌리기로). 만든 버전 행은 남는다(버전 기록은 지우지 않음).

## 작업 단위

| 단위 | 내용 | 커밋 ID |
| --- | --- | --- |
| F6-1 | `ScreenAdmin` 읽기·올려 두기·내려받기, 바꿀 수 없는 것 비교, 늦은 게시 막기(`baseId`, 표 열, publish 409), 흐름 편집기도 `baseId` 적기, API 라우트, 테스트 | F6-1 |
| F6-2 | 배치 바꾸기 순수 함수와 테스트 | F6-2 |
| F6-3 | 편집기 화면(판, 끌기, 버튼, 미리 보기, 취소·다시 하기), 라우트, 두 언어 문구 | F6-3 |
| F6-4 | 올려 두기·게시·되돌리기·내려받기 연결, 검사 메시지 붙이기, 메뉴 두 항목 | F6-4 |
| F6-5 | `scripts/meta-db/run-f6-check.mjs`, 같은 흐름을 가짜 DB 로 도는 `engine-f6-flow.spec.ts`, 단계 보고서 F6.md | F6-5 |

## 바꿀 가능성이 있는 보호 파일

- 없을 것으로 본다. 새 라이브러리를 넣지 않는다(`package.json`, 잠금 파일 그대로). 화면 형식과 검사(`packages/contracts/src/metadata/`)도 그대로 쓴다.
- 만약 일하다 보호 파일을 바꿔야 하면 멈추고 묻는다.

## 가드 규칙 위험

- G03(300줄): 편집기 화면이 크다. 판, 구역 상자, 필드 칸, 미리 보기, 위 띠를 파일로 나눈다.
- G04(한글 문구): 모든 문구는 `i18n`. 새 구역 이름처럼 관리자가 쓰는 글은 설정 값이라 해당 없음.
- G05(색): `var(--토큰)` 만. 끌 때 놓을 자리 선도 토큰 색.
- G10(동결 폴더): `frontend/src/admin/` 아래 새 폴더 `screen/` 은 F4 의 `workflow/` 처럼 동결 목록 밖이다. 만들기 전에 `pnpm crm check` 로 확인한다. 막히면 `packages/engine-ui` 로 옮긴다.

## 확인 안 됨

- 실제 관리자 토큰에 `config.edit`, `config.publish.scope` 가 어떻게 들어 있는지. F4 실증은 스크립트가 만든 토큰으로 했다.
- 브라우저 끌기를 휴대폰·터치 화면에서. 터치는 버튼으로만 한다고 정했다.
- 리드 말고 다른 엔진 개체(거래처 등)는 엔진 화면이 아직 연결되지 않아 미리 보기로만 볼 수 있다.

## dio 가 정할 것

1. **늦은 게시 막기를 이번에 넣을까:** 추천은 "넣는다". 편집기가 둘(흐름, 화면)이 되면 서로의 게시를 덮을 일이 생긴다. 넣으면 저장소 설정을 게시하는 실증 스크립트는 지금처럼 되고, 편집기로 올려 둔 버전만 막힌다.
2. **새 구역·탭 더하기:** 추천은 "두 언어 이름을 적어 더할 수 있게"(문구 파일 두 개도 함께 올려 둠). 다른 길은 "있는 구역 안에서 옮기기만"이다. 더 작지만 새 묶음을 만들려면 PR 이 필요하다.
3. **메뉴 연결:** 추천은 관리자 메뉴에 "화면 편집"과 "흐름 편집"을 함께 넣는 것. F4 편집기는 아직 주소로만 열린다.

## 결정 (2026-12-01T08:55Z, dio 카드 "추천대로 승인")

1. 늦은 게시 막기를 넣는다(버전에 `baseId`, 다르면 게시 409 `STALE_BASE`). 흐름 편집기도 함께.
2. 새 구역·탭은 두 언어 이름을 적어 편집기에서 더할 수 있다.
3. 관리자 메뉴에 "화면 편집"과 "흐름 편집"을 넣는다.
