# F8 상세 설계 — 필드 편집기 (초안, 2026-12-01)

정의는 [F8-definition](F8-definition.md)(2026-12-01 dio 승인: 필드 편집기, 되돌려도 열은 남김, `pnpm crm add-field` 구현 포함). 이 글은 어떻게 만들지 정한다.

## 1. 지금 있는 것

- 필드는 `metadata/objects/<개체>/fields.json` 에 있다. 계약(`fieldDefSchema`, 보호 파일이라 고치지 않음)이 받는 것: `key`(소문자 snake, `x_` 로 시작 못 함), `type`, `labelKey`, `required`, `system`, `maxLength`(글자), `precision`·`scale`(소수), `enumCodeGroup`, `referenceObject`, `deprecated {since, replacedBy?}`, `aliases`. **도움말 칸은 계약에 없다.** 그래서 정의의 "도움말 바꾸기"는 이번에 하지 않는다(계약을 바꿔야 함).
- 선택형(enum)의 값은 `metadata/codes/<묶음>.json`(`code`, `labelKey`, `order`, `active`)에 있다. 이름은 용어 파일에 있다.
- 게시 때 엔진 표(`crm_obj_<개체>`)에 없는 열을 더한다(`crm-obj-schema.ts`). 지우거나 바꾸지 않는다. 형이 맞지 않으면 멈춘다(`CRM_OBJ_SCHEMA_DRIFT`).
- 게시는 이전 게시본과 비교 검사(ADR 0004, `diffBundles`)를 한다. 필드를 그냥 빼면 D01, 이름만 바꾸면 D02, 형을 바꾸면 D03 으로 거절된다. `deprecated` 를 붙이면 빼는 것이 허용되고, 그 필드를 새로 쓰면 D04 경고다.
- 권한 세트는 개체마다 `"*"`(모든 필드 읽기·쓰기)를 준다. 새 필드는 지금 권한 그대로 읽고 쓸 수 있다.
- 편집기 틀(F6·F7): 게시본 읽기, 바뀐 파일만 담은 버전 올려 두기, 불러올 때 검사, `STALE_BASE`, 게시·되돌리기·내려받기(`StagePanel`).

## 2. 무엇을 바꿀 수 있나

| 바꾸기 | 됨 | 안 됨 (이유) |
| --- | --- | --- |
| 새 필드 | 키, 형(`text`·`integer`·`decimal`·`date`·`datetime`·`boolean`·`enum`), 두 언어 이름, 필수, 글자 길이, 소수 자릿수, 선택값 | `reference`(참조 대상과 권한 검사가 따라와야 함, 다음에), 시스템 필드 |
| 이름 | 두 언어 이름 | 키 바꾸기(D02) |
| 필수 | 선택 → 필수는 **안 됨**, 필수 → 선택은 됨 | 선택 → 필수: 이미 비어 있는 기록이 고칠 때마다 거절됨. 필요하면 F7 규칙으로 |
| 글자 길이 | 늘리기, 없애기(4000 까지) | 줄이기(긴 값이 깨짐) |
| 소수 자릿수 | 그대로만 | 바꾸기(열 형이 달라져 게시가 멈춤) |
| 선택값 | 더하기, 이름 바꾸기, 순서 바꾸기, 쓰지 않음(`active: false`) | 지우기, 코드 바꾸기. 흐름(F4)이 쓰는 상태 필드의 선택값은 흐름 편집기에서만 |
| 감추기 | `deprecated {since: 오늘}` 를 붙이고 모든 화면·목록에서 뺌. 값과 열은 남는다 | 필수 필드, 시스템 필드, 아래 §4 의 "쓰는 곳"이 있는 필드 |
| 다시 보이기 | `deprecated` 를 떼면 됨(화면에는 다시 넣어야 함) | |

형 바꾸기와 키 바꾸기는 받지 않는다. 엔진 개체가 아닌 옛 화면(legacy)은 건드리지 않는다.

## 3. 감춘 필드 (결정 1)

계약의 `deprecated` 를 "감춤"으로 쓴다. 감추면:

- 편집기가 그 필드를 모든 화면(`screens/*.json`)과 목록(`list-views.json`의 열·정렬)에서 뺀다. 같은 버전에 담는다.
- 서버는 **새 값을 거절**한다: 만들기·고치기에서 감춘 필드에 값이 오면 400 `FIELD_RETIRED`(비우기는 됨. 구현 때 "같은 값이면 통과"를 "비우기는 됨"으로 바꿨다: 엔진의 쓰기 검사는 저장된 값을 보지 않고, 화면은 감춘 필드를 보내지 않는다). 동작이 복사하는 값은 §4 때문에 생기지 않는다.
- 읽기(상세·API)는 그대로 값을 돌려준다. UI 모델은 이미 `deprecated: true` 를 싣는다.

추천은 위와 같이 "새 값 거절"까지다. 화면에서만 빼는 안은 API 로 계속 쓸 수 있어 "감춤"의 뜻이 약하다.

## 4. 쓰는 곳 검사 (감추기 전에)

감추려는 필드를 쓰는 곳이 있으면 거절하고 그곳을 보여 준다.

- 행 권한(`access.json`의 `ownerField`·`unitField`), 흐름의 상태 필드와 전이 조건, 동작의 조건·복사, 결재 조건, F7 규칙의 조건·대상, 알림, 다른 필드의 `replacedBy`.
- 화면·목록은 거절 사유가 아니다. 편집기가 같이 뺀다.
- 메타모델이 이미 막는 것(R09: 감춘 필드를 화면에서 필수로)은 그대로 검사된다.

이 검사는 엔진의 `fieldUses(bundle, object, field)` 하나로 만들고, 편집기 화면도 그 결과(사유 목록)를 보여 준다.

## 5. 서버: `FieldAdmin` (엔진, `versions/field-admin.ts`)

- `read(object, actor, locale)`: 개체 이름, 필드 목록(키, 형, 두 언어 이름, 필수, 시스템, 길이, 자릿수, 선택값과 두 언어 이름·`active`, 감춤 여부, 쓰는 곳), 화면 목록과 각 화면의 구역(새 필드를 넣을 곳 고르기), 게시본 id, 게시 권한.
- `stage(object, { changes, baseVersionId, note }, actor)`: 편집기가 보낸 **바꾸기 목록**(아래)을 게시본 파일에 적용해 바뀐 파일만 담은 버전을 올린다. 적용 → 바꾸기 검사(§2, §4) → 불러올 때 검사(메타모델, F7 E01–E04) → 게시본과 비교 검사(`diffBundles`, 오류면 거절) 순서다. 하나라도 걸리면 422 `FIELD_EDIT_NOT_ALLOWED` 와 사유 목록, 버전은 생기지 않는다.
- `changedFiles(object, versionId, actor)`: F6·F7 과 같다.

바꾸기 목록(편집기와 CLI 가 같이 씀):

```json
[
  { "op": "add", "field": { "key": "inflow_source", "type": "enum", "required": false },
    "labels": { "ko-KR": "유입 경로", "en-US": "Inflow source" },
    "options": [ { "code": "REFERRAL", "labels": { "ko-KR": "소개", "en-US": "Referral" } } ],
    "place": [ { "screen": "create", "section": "info" }, { "screen": "detail", "section": "info" } ] },
  { "op": "label", "key": "phone", "labels": { "ko-KR": "대표 전화", "en-US": "Main phone" } },
  { "op": "optional", "key": "sido" },
  { "op": "length", "key": "address", "maxLength": 500 },
  { "op": "options", "key": "inflow_source", "options": [ ... 전체 목록, 코드·두 언어 이름·active ... ] },
  { "op": "hide", "key": "keyman_school" },
  { "op": "show", "key": "keyman_school" }
]
```

- 새 선택형 필드는 새 코드 묶음 `metadata/codes/<개체>_<필드>.json` 을 만든다. 이름 키: 필드 `<개체>.field.<필드>`, 선택값 `<개체>.<필드>.<코드>`.
- 바뀌는 파일: `fields.json`, 필요하면 코드 묶음, 두 언어 용어 파일, 넣거나 뺄 화면 파일, `list-views.json`.
- 다른 개체가 같이 쓰는 코드 묶음의 선택값을 바꾸면 사유 목록에 "같이 쓰는 필드"를 알린다(거절은 아님).
- 화면 파일이 300줄을 넘게 되면 메타모델 검사(F04)가 거절한다. 사유를 그대로 보여 준다(F6 의 알려진 한계).

API: `GET /api/engine/metadata/fields/:object?locale=`, `POST /api/engine/metadata/fields/:object`, `GET .../versions/:id/files`. 권한은 F6·F7 과 같다(`config.edit`, 게시는 `config.publish.scope`).

## 6. 엔진·서버 동작

- `FIELD_RETIRED`(400): 엔진 쓰기에서 감춘 필드에 다른 값이 오면. 두 언어 오류 문구.
- 게시 뒤 열 만들기는 이미 있다. 실증에서 새 열이 생기고 값이 써지고 읽히는지 본다.
- 되돌리기: 게시본은 전 버전으로 가고, 새로 만든 열과 값은 남는다(정의 결정). 되돌린 뒤 같은 키로 다시 더하면 **새 열**을 쓴다. 이름 지도(F2)는 게시본에서 빠진 이름을 은퇴시키고 다시 따르지 않기 때문이다(옛 값이 다른 필드로 새지 않게). 옛 값은 은퇴한 열에 남아 보이지 않는다. 값을 지키려면 되돌리기가 아니라 감추기·다시 보이기를 쓴다(필드가 게시본에 남아 열이 그대로다). 구현 때 확인해 고쳐 적었다.

## 7. 화면: 필드 편집기 (`frontend/src/admin/fields/`)

- 메뉴 "필드 편집"(관리자만), `/engine-admin/fields`(개체 목록), `/engine-admin/fields/:object`.
- 왼쪽: 필드 표(이름, 키, 형, 필수, 감춤, 쓰는 곳 수). 행을 고르면 오른쪽에 고치기 칸. 위에 "필드 더하기".
- 더하기 칸: 키(규칙 안내), 형, 두 언어 이름, 필수, 형에 맞는 칸(길이, 자릿수, 선택값 표), 넣을 화면과 구역.
- 감추기 단추는 쓰는 곳이 있으면 꺼지고 그 목록을 보인다.
- 바뀐 것 목록(바꾸기 목록을 사람 말로)과 `StagePanel`(올려 두기·게시·되돌리기·내려받기, `STALE_BASE` 안내).
- 문구는 i18n(G04), 색은 토큰(G05). 390px 에서 표가 세로로 쌓인다.

## 8. `pnpm crm add-field` (보호 파일 `scripts/crm/`)

```
pnpm crm add-field <개체> <필드> <종류> --label-ko <이름> --label-en <이름> [--required] [--max-length N] [--option CODE:ko:en ...] [--screen create:info ...]
```

- 엔진 빌드(`packages/engine/dist`)의 같은 바꾸기 함수와 검사를 써서 저장소 `metadata/` 파일을 고친다. 결과는 PR 로 간다(F6·F7 편집기처럼 버전을 올리지 않음).
- 빌드가 없으면 "먼저 `pnpm build`" 로 멈춘다(종료 코드 2). 검사에 걸리면 사유를 보이고 아무 파일도 쓰지 않는다(종료 코드 1).
- `new-object` 는 지금처럼 인자만 검사한다.

## 9. 본보기 필드 (결정 2)

리드에 선택형 필드 `inflow_source`(유입 경로: 소개, 전화 문의, 학회·전시, 웹, 기타)를 **`pnpm crm add-field` 로** 더해 저장소 설정에 넣는다. 입력·상세 화면 "기본 정보" 끝. 필수 아님. 같은 일을 편집기로 하는 것은 합성 검사와 실증에서 한다.

## 10. 작업 단위와 검사

| 단위 | 내용 | 검사 |
| --- | --- | --- |
| F8-1 엔진 | 바꾸기 적용·검사(`field-edit.ts`), `fieldUses`, `FieldAdmin`, `FIELD_RETIRED` | 바꾸기마다 허용·거절 사례표, 감춤 쓰기 거절, D01–D04 와 함께 |
| F8-2 서버 | API, 오류 매핑, 엔진 쓰기 거절 | 컨트롤러·쓰기 spec, 합성 쌍 |
| F8-3 화면 | 편집기, 메뉴, 문구 | 모델·화면 spec, 합성 브라우저 확인(한국어, 영어 390px) |
| F8-4 CLI | `add-field`, 본보기 필드 | CLI 테스트(가드 테스트와 별도), `pnpm crm check` |
| F8-5 실증 | `run-f8-check.mjs`: 필드 더해 게시 → 열 생김 → 값 쓰기·읽기 → 감추기 게시 → 새 값 거절·옛 값 읽힘 → 되돌리기 → 같은 키 다시 더하기(같은 열) → 저장소 설정으로 | dio PC, 실제 DB. F7–F3 다시 |

## 11. 정할 것

1. 감추기: 화면·목록에서 빼고 **서버가 새 값을 거절**(추천) / 화면·목록에서만 뺌.
2. 본보기: 리드 `inflow_source` 선택형 필드를 CLI 로 더함(추천) / 본보기 없이.
3. 선택 → 필수 바꾸기: 받지 않음(추천, 필요하면 F7 규칙) / 받되 비어 있는 기록 수를 보여 주고 확인받음.

## 결정 (2026-12-01 12:49Z, dio)

추천대로 승인: 감추면 서버가 새 값을 거절, 리드 `inflow_source` 본보기를 CLI 로 더함, 선택 → 필수는 받지 않음.

## 12. 알려질 한계(미리)

- 도움말 문구는 계약에 칸이 없어 다루지 않는다.
- 되돌려도 열과 값은 남는다. 지우는 일은 사람이 한다.
- 참조 필드, 형 바꾸기, 키 바꾸기, 새 개체 만들기는 다음 단계.
- 필드 권한은 지금처럼 PR 로 바꾼다.
