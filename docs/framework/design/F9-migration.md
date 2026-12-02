# F9 상세 설계 — 옛 리드 데이터 옮기기 (초안, 2026-12-01)

정의는 [F9-definition](F9-definition.md)(2026-12-01 22:55Z dio 승인: 리드 옮기기 도구, 복사는 회사 -1 까지, 필드 셋 더함). 이 글은 어떻게 만들지 정한다. 코드는 아직 없다.

## 1. 지금 있는 것 (확인한 것)

- 옛 표 `dbo.crm_lead`(002, 016 에서 `hira_source_version`·`hira_source_hash` 더함). 열쇠는 `lead_id`(숫자)와 `public_id`(GUID). 지운 기록은 `deleted_yn = 1`.
- 엔진 표 `dbo.crm_obj_lead`: `id`, `company_id`, `created_at/by`, `updated_at/by` 와 필드 열. 쓰기는 `SqlObjectRecords.transact`(같은 거래 안에서 쓰기와 변경 기록 `crm_record_change`).
- 엔진 쓰기 검사(`validateRecord`)는 형·선택값·길이·필수를 본다. 흐름이 켜진 리드는 만들 때 상태가 시작 상태(`NEW`)가 아니면 `STATE_CHANGE_NEEDS_ACTION` 으로 거절한다. 옛 리드는 이미 여러 상태에 있으므로 옮기기는 이 한 가지만 다르게 다룬다(§4).
- 리드 규칙(F7)은 둘 다 화면용(`DISPLAY`)이라 쓰기를 막지 않는다.
- 상태 코드는 옛 쪽과 엔진이 같다(`NEW`, `FIRST_VISIT`, `KEYMAN_MEETING`, `CONTACT_EXCLUDED`, `CONVERTED`).
- 행 권한(F2)의 담당자 필드 `owner_name` 에는 이름이 아니라 사용자의 `public_id`(엔진 `actor.userId`)가 들어간다. 정의의 "사용자 ID 를 이름으로"는 "`crm_user.public_id` 로"가 맞다(고침).
- `metadata/` 의 파일은 계약(`bundleFromFiles`, 보호 파일)이 아는 곳에만 둘 수 있다. `metadata/migrations/` 는 F01(모르는 파일)로 거절된다. 그래서 정의의 "열 짝을 `metadata/` 설정 파일에" 는 그대로는 안 된다(결정 1).

## 2. 열 짝

| 옛 열 | 엔진 필드 | 바꾸기 |
| --- | --- | --- |
| `hospital_name`, `phone`, `address`, `sido`, `sigungu`, `business_no`, `keyman_type`, `keyman_mobile`, `keyman_email`, `main_system`, `sub_system` | 같은 이름 | 그대로(앞뒤 공백 없앰, 빈 글자는 비움) |
| `status` | `status` | 그대로. 흐름 상태에 없으면 못 옮김 |
| `keyman_name` | `keyman_surname` | 그대로(한국어 이름이 이미 "키맨 성명") |
| `school`, `cohort`, `major` | `keyman_school`, `keyman_class_year`, `keyman_major` | 그대로 |
| `contact_exclude_reason` | `exclusion_reason` | 그대로 |
| `hira_sync_exclude_yn` | `hira_sync_exclude_yn` | 0/1 → 참/거짓 |
| `owner_user_id` | `owner_name` | `crm_user.public_id`. 사용자가 없거나 지워졌으면 비우고 알림 |
| `lead_source` | **새** `lead_source`(선택형: `HIRA`, `CRM`) | 그대로. 다른 값이면 못 옮김 |
| `eupmyeondong` | **새** `eupmyeondong`(글자, 80) | 그대로 |
| `open_date` | **새** `open_date`(날짜) | 그대로 |
| `latitude`, `longitude`, `provider_no`, `encrypted_provider_no`, `hira_source_*` | 옮기지 않음 | 정의대로 뺌(식별 정보, HIRA 연결 정보) |
| `converted_at`, `converted_by` | 옮기지 않음 | 엔진의 `converted_*` 참조는 엔진 거래처를 가리키는데 거래처는 아직 옮기지 않았다(결정 4) |
| `created_*`, `updated_*`, `row_version`, `lead_id`, `public_id`, `company_id`, `deleted_yn` | 옮기지 않음(짝 표에 남김) | 엔진 표의 `created_at` 은 옮긴 시각이 된다 |

새 필드 셋은 F8 의 `pnpm crm add-field` 로 더한다(설정 변경). **화면에는 넣지 않는다**: 리드 상세 화면이 279줄이라 둘만 넣어도 297줄이 되고, 그러면 관리자가 필드 편집기·화면 편집기로 상세 화면에 무엇을 더할 여유가 없어진다(F04 300줄 한도, 편집기 테스트가 실제로 걸림). 값은 엔진 API 로 읽고 쓸 수 있고, 화면에 보이는 것은 상세 화면을 나누는 일과 함께 다음에 한다.

## 3. 짝 표 `dbo.crm_migration_link`

옛 행과 엔진 기록의 짝을 적는다. 다시 돌려도 같은 결과가 되는 근거다. 처음 쓸 때 만든다(다른 `crm_*` 엔진 표와 같은 방식, 지우지 않음).

`company_id`, `object_key`(`lead`), `source_table`(`crm_lead`), `source_id`(옛 `public_id`), `record_id`(엔진 `id`), `source_hash`(옮긴 값의 SHA-256), `source_created_at`, `source_updated_at`, `migrated_at`, `run_id`. 열쇠: (`company_id`, `object_key`, `source_table`, `source_id`) 하나에 짝 하나.

한 행마다:

| 짝 | 엔진 기록 | 결과 |
| --- | --- | --- |
| 없음 | — | **새로**: 엔진 기록을 만들고 짝을 적는다 |
| 있음, 값 해시 같음 | — | **같음**: 아무것도 안 함 |
| 있음, 해시 다름 | 옮긴 뒤 엔진에서 고치지 않음(`updated_at ≤ migrated_at`) | **고침**: 바뀐 필드만 고치고(변경 기록 남음) 짝을 새로 적는다 |
| 있음, 해시 다름 | 옮긴 뒤 엔진에서 사람이 고침 | **충돌**: 건너뛰고 보고(결정 3) |
| 있음 | 엔진 기록이 없어짐 | **충돌**: 건너뛰고 보고 |
| 옛 행이 지워짐(`deleted_yn = 1`) | | **건너뜀**(짝이 있으면 보고만, 엔진 기록은 지우지 않음) |

## 4. 엔진: `packages/engine/src/migration/` (DB 를 모르는 순수 함수)

- `LeadMigrationMap`: §2 의 표를 값으로 담은 상수(결정 1). 다른 개체도 같은 형식(`{ source, field, convert }`)으로 더한다.
- `mapRow(map, row, people) → { values, notes }`: 옛 행 하나를 엔진 값으로. `notes` 는 알림(담당자 없음 등).
- `checkImport(model, objectKey, values) → { ok, errors }`: 쓰기 검사(`validateRecord`, 만들기와 같은 필수 검사)를 그대로 돌리되, 흐름의 "시작 상태만" 검사 대신 "흐름 상태 중 하나" 를 본다. 이 함수만 상태를 직접 넣을 수 있고, 서버의 옮기기 실행기만 부른다(엔진 API 에는 열지 않음).
- `hashOf(values)`, 보고 형식 `MigrationReport`(수, 행마다 결과·이유, 이유별 묶음).
- 못 옮기는 이유: `UNKNOWN_CODE`(선택값·상태에 없음), `TOO_LONG`, `REQUIRED`(예: 병원명이 빈 칸), `BAD_VALUE`(형), `CONFLICT_EDITED`, `CONFLICT_MISSING`. 알림: `OWNER_UNKNOWN`, `CONVERTED_LINK_DROPPED`.

## 5. 서버: 옮기기 실행기

- 옛 표 읽기는 인프라 계층(G07)에 `backend/src/database/legacy-leads.ts`: 회사 하나의 옛 행을 `lead_id` 순으로 묶음(500행)씩 읽는다. 사용자 `public_id` 도 같이.
- 짝 표 `backend/src/database/crm-migration-links.ts`.
- `backend/src/modules/engine-api/engine-migration.ts`: 묶음마다 한 거래에서 짝 읽기 → `mapRow` → `checkImport` → 새로/고침/같음/충돌 → `RecordTx.insert/update` 와 짝 쓰기. 게시본이 바뀌면(`assertStillPublished`) 멈춘다. 쓴 사람은 `migration:<run_id>`.
- **해 보기가 기본**: 쓰지 않고 같은 판단만 해서 보고한다. 실제 복사는 `apply` 를 줄 때만.
- 진짜 회사 막기: 이 단계에서는 `apply` 가 회사 -1 이 아니면 거절한다(`MIGRATION_COMPANY_NOT_ALLOWED`). 진짜 회사 복사는 dio 가 해 보기 보고를 보고 승인한 뒤 따로 이 막기를 푼다(결정 2, 정의 결정 그대로).
- HTTP API 는 만들지 않는다. 운영 스크립트가 서버 빌드(`dist`)를 불러 쓴다(F3–F8 검사 스크립트와 같은 방식).

## 6. 명령

- `node scripts/meta-db/migrate-legacy-leads.mjs --company <번호> [--apply]`: 연결 설정은 환경 변수만(비밀번호를 찍지 않음). 보고는 `.guard/migration/lead-<회사>-<시각>.json` 과 `.md`(수, 이유별 묶음, 처음 몇 행의 예; 값은 병원명만 보이고 전화·전자우편은 가림). 종료 코드: 0 끝남, 1 못 옮긴 행 있음, 2 설정·연결 문제.
- `pnpm crm` 에는 넣지 않는다(보호 파일, 그리고 DB 를 쓰는 일이라 가드 명령과 섞지 않음).

## 7. 검사

- 합성: 엔진 `migration.test.cjs`(열 짝, 모든 이유, 해시, 상태 검사), 서버 `engine-migration.spec.ts`(메모리 저장소: 해 보기는 아무것도 안 씀, 복사, 다시 복사하면 모두 "같음", 옛 값 바꾸면 "고침", 엔진에서 고친 뒤면 "충돌", 회사 -1 이 아니면 `apply` 거절), 합성 쌍 `engine-f9-flow.spec.ts`.
- 실증 `run-f9-check.mjs`(회사 -1): 옛 표에 합성 리드 몇 개(정상, 상태 여러 개, 모르는 코드, 지운 행, 없는 담당자)를 넣고 → 해 보기 수 확인 → 복사 → 엔진 API 로 읽어 값·담당자·행 권한 확인 → 다시 복사하면 모두 "같음" → 옛 값 하나 바꾸고 다시 복사하면 "고침"(변경 기록 남음) → 엔진에서 고친 뒤 다시 복사하면 "충돌" → 옛 표 행 수·값 그대로 → 정리(만든 옛 행, 엔진 기록, 짝, 변경 기록).
- 그 뒤 진짜 회사의 **해 보기만** 돌려 보고를 dio 에게 보인다(쓰지 않음). 이것도 dio 의 PC 에서 이 스레드 승인 뒤.

## 8. 작업 단위

| 단위 | 내용 |
| --- | --- |
| F9-1 필드 | `add-field` 로 `lead_source`·`eupmyeondong`·`open_date`, 테스트 기대 고침 |
| F9-2 엔진 | `migration/`(열 짝, `mapRow`, `checkImport`, 해시, 보고) |
| F9-3 서버 | 옛 표 읽기, 짝 표, 실행기, 회사 막기 |
| F9-4 명령·실증 | `migrate-legacy-leads.mjs`, `run-f9-check.mjs`, 합성 쌍, 단계 보고서 |

## 9. 정할 것

1. 열 짝을 둘 곳: **엔진 코드의 상수(추천)**. 옛 표 모양은 이 저장소의 옛 코드가 정한 것이지 회사 설정이 아니고, 한 번 쓰고 마는 다리다. 다른 길은 계약(보호 파일 `packages/contracts/src/metadata/`)을 고쳐 `metadata/migrations/` 를 받는 것인데, 보호 파일 변경이 따르고 얻는 것이 적다.
2. 진짜 회사 복사: 이 단계는 회사 -1 만(정의 결정 그대로). 막기를 푸는 것은 다음 PR 에서 dio 승인으로.
3. 옮긴 뒤 엔진에서 사람이 고친 기록과 옛 값이 다를 때: **건너뛰고 보고(추천)**. 덮으면 엔진에서 한 일이 사라진다.
4. 변환된 리드(`CONVERTED`)의 엔진 `converted_*` 참조: **비워 두고 알림(추천)**. 거래처를 옮기는 단계에서 짝 표로 이어 준다.
5. 못 옮기는 값이 있는 행: **행 전체를 건너뛰고 이유를 보고(추천)**. 그 값만 비우고 옮기면 데이터가 조용히 빠진다.

## 10. 알려질 한계 (미리)

- 한 방향이다. 옛 화면에서 고친 것은 다시 돌려야 엔진에 온다. 어느 쪽이 원본인지(전환)는 다음 단계에서.
- 활동·분석·HIRA·연락 제외 확장은 계속 옛 표를 쓴다.
- 상태 이력, 위치, 요양기관번호, 옛 만든 날짜는 엔진 기록에 없다(짝 표에 옛 날짜만 남음).
- 엔진 기록을 지우지 않는다. 옛 행이 지워져도 보고만 한다.

## 결정 (2026-12-01 23:06Z, dio)

추천대로 승인: 열 짝은 엔진 코드의 상수, 진짜 회사 복사는 이 단계에서 하지 않음(회사 -1 만), 엔진에서 고친 기록은 건너뛰고 보고, 변환 참조는 비우고 알림, 못 옮기는 값이 있는 행은 통째로 건너뜀.

구현하며 정한 것: 회사 막기(`--apply` 는 회사 -1 만)는 실행기가 아니라 명령(`migrate-legacy-leads.mjs`)에 둔다(코드가 회사 값으로 갈라지지 않게, G06). 해 보기는 짝 표도 만들지 않는다(진짜 회사 DB 에 아무것도 쓰지 않음). 게시본 리드에 짝의 필드가 하나라도 없으면 `MIGRATION_FIELDS_MISSING` 으로 멈춘다.
