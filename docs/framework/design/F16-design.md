# F16 설계 — 계약·수금계획·주문 엔진 개체와 화면 (초안, 2026-12-10)

[F16 정의](F16-definition.md)의 추천안(개체 5개, 엔진 새 능력 4개)을 전제로 쓴 상세 설계다. dio 가 정의를 다르게 고르면 이 글도 고친다. 저장소 기준은 main cd3482a.

## 1. 개체와 필드

공통: 모든 개체에 담당자 `owner_name`(글자, 사용자 형식, 기본 = 만든 사람)을 두고, 행 권한은 다른 개체와 같은 own / members / subtree 다. 품목만 `all`(읽기) 이다. (E) 표시 칸은 ERP 가 채우는 값이라 화면에서 읽기 전용이다(규칙 `readOnly`).

### 계약 `contract` (제목 필드 `name`, 파일 켬)

| 구역 | 필드(키, 종류) |
| --- | --- |
| 기본 | `name` 계약 이름(글자, 필수) · `account` 거래처(참조, 필수) · `opportunity` 영업기회(참조) · `contract_date` 계약일자(날짜, 필수) · `status` 상태(선택, 흐름) · `from_opportunity` 기회에서 만듦(참 거짓) · `exclude` 계약 제외(참 거짓) |
| 패키지 | `package_division` 패키지 구분(일반/ECO/FullArch) · `package_type` 패키지종류(27개) · `package_detail` 상세내용(패키지종류에 따라, `dependsOn`) · `package_name` 패키지명 |
| 금액 | `product_amount` 제품 금액 · `goods_amount` 상품 금액 · `amount` 계약 금액(계산 = 제품+상품) · `surcharge_rate` 할증율 · `discount_rate` 할인율(계산) · `currency` 통화 · `plan_total` 수금계획 합계(하위 합계) · `collected_total` 수금 합계(하위 합계) · `receivable` 미수(계산 = 계약 금액 − 수금 합계) |
| 특약 | `special_terms` 특약사항 · `description` 설명 |
| 승인·연동 (E) | `erp_contract_no` 계약번호 · `approval_requested_at` 승인요청일시 · `approval_office` 본사승인 · `approval_sales` 영업소승인 · `final_surcharge_rate` 최종 할증율 · `surcharge_amount` 할증금액 · `head_office_terms` 본사 특약 · `new_contract`·`renewal` 신규·재계약 · `closed` 마감 · `integration_status` 연동상태 · `integration_error` 연동실패사유 |

계약상태 "주문가능"은 따로 저장하지 않는다. 목록 보기와 주문의 계약 고르기가 `status = APPROVED and closed != true` 조건을 쓴다.

### 수금계획 `payment_schedule` (상위 `contract`, 제목 `name`)

`name` 이름(자동: 계약 이름 + 순번) · `contract`(참조, 필수) · `account`(참조) · `line_no` 순번(정수) · `method` 수금방법(8개, 필수) · `installments` 할부 개월수(정수) · `first_date` 수금계획일(최초, 필수) · `first_amount` 수금계획금액(최초, 필수) · `due_date` 수금계획일(변경) · `due_amount` 수금계획금액(변경) · `description` 상세설명 · (E) `erp_collection_no` 수금번호 · `collected_date` 수금일자 · `collected_amount` 수금금액 · `deposit_no`·`deposit_seq` 입금번호·순번 · `paid` 수금완료(참 거짓)

### 주문 `order` (상위 `contract`, 제목 `name`)

`name` 주문 이름 · `contract`(참조, 필수, 주문가능만) · `account`(참조, 필수) · `order_date` 주문일자(필수) · `order_type` 수주유형 · `origin` 입력경로(기본 "CRM주문(신)") · `delivery_type` 배송구분(4개, 필수) · `ship_name`·`ship_address`·`ship_zip`·`ship_phone` 직송처 · `quick` 특송 · `remarks` 비고 · `total` 총 주문금액(하위 합계) · `line_count` 품목 수(하위 개수) · (E) `erp_order_no` 주문번호 · `erp_status` 진행상태 · `integration_status` · `integration_error`

### 주문품목 `order_item` (상위 `order`)

`name` 이름(자동) · `order`(참조, 필수) · `product`(참조, 필수, 주문가능 품목만) · `line_no` 순번 · `quantity` 수량(필수, 1 이상) · `unit_price` 단가(참고용) · `amount` 금액(계산 = 수량×단가) · (E) `erp_line_no` 주문행번 · `erp_status` 진행상태

### 품목 `product` (제목 `name`)

`name` 품목명 · `item_code` 품목코드(ERP `itm_cd`) · `model` 모델 · `spec` 규격 · `group1`~`group3` 분류(글자, ERP 이름) · `order_group1`·`order_group2` 주문분류 · `orderable` 주문가능 · `discontinued` 단종 · `stock` 재고(참고) · `source` 출처(ERP / 직접). `source = ERP` 인 기록은 모든 칸 읽기 전용(규칙).

### 코드 묶음 (새로)

`contract_status`(DRAFT 계약 등록, REQUESTED 승인 중, APPROVED 승인 완료, REJECTED 반려), `contract_package_division`(3), `contract_package_type`(27, 세일즈포스 값), `contract_package_detail`(상위 = 패키지종류), `currency`(KRW, USD, EUR, CNY, JPY, TWD 로 시작), `erp_approval`(승인대기/자동승인/수동승인/수동Reject), `integration_status`(연동요청전/중/실패/성공), `payment_method`(8), `order_type`, `order_origin`, `order_delivery_type`(4), `order_erp_status`, `product_source`.

## 2. 화면

- 계약 상세: 구역 6개(기본, 패키지, 금액, 특약, 승인·연동, 담당자)와 오른쪽 탭 "수금계획"(여러 줄 편집기), "주문"(관련 목록), "파일". 위쪽 요약: 계약번호, 거래처, 패키지명, 계약 금액, 상태.
- 계약 만들기 화면은 쓰지 않는다. 계약은 영업기회 동작으로만 만든다(목록의 "새로 만들기"는 숨김).
- 주문 상세: 머리 구역(계약·거래처·주문일자·수주유형·배송), 직송처 구역, "주문품목" 여러 줄 편집기, 합계, 파일.
- 품목: 목록(분류·키워드 검색)과 상세. 본사는 읽기만.
- 목록 보기: 계약(내 계약, 주문가능한 내 계약, 승인 중, 전체), 수금계획(이번 달 수금 예정, 미수), 주문(내 주문, 이번 달), 품목(주문가능).
- 메뉴: "영업" 아래 계약, 주문. 수금계획은 계약 안에서 다루고 목록 메뉴만 둔다. 품목은 "기준정보" 아래.
- 좁은 화면(390px): 지금 엔진의 카드 목록·모바일 상세를 그대로 쓴다. 여러 줄 편집기는 좁은 화면에서 줄마다 카드로 바뀐다.

## 3. 동작과 흐름

| 개체 | 동작 | 하는 일 |
| --- | --- | --- |
| 영업기회 | `create_contract` 계약 만들기 | 입력: 패키지명, 패키지 구분·종류·상세내용, 제품·상품 금액, 할증율, 계약일자, 특약. 단계: 계약 하나 만들기(거래처·기회·담당자 넘김, `from_opportunity` 참) → 기회 `create_contract` 참, 단계 "수주". 확인 문구 "계약을 만들면 기회를 고칠 수 없습니다". |
| 계약 | `request_erp` ERP 등록 요청 | 조건: 수금계획 합계 = 계약 금액. 상태 DRAFT/REJECTED → REQUESTED, 연동상태 "연동요청전" 으로 쌓음. 기능 `erp_integration`(본사). 실제 보내기는 F13b 보내기 칸 짝 뒤. |
| 계약 | `request_approval` 승인 요청 | 같은 조건, DRAFT/REJECTED → APPROVED, 결재 정책(조직장 1단계). 기능 `contract_internal_approval`(ERP 없는 법인). |
| 계약 | `erp_approve` / `erp_reject` | REQUESTED → APPROVED / REJECTED. 보내기 전까지 관리자 손 반영용, 권한 `contract.erp_result`. 나중에 작업자가 같은 길로 반영. |
| 계약 | `order` 주문하기 | 조건: APPROVED, 마감 아님. 주문 하나 만들기(계약·거래처·오늘 날짜) 뒤 주문 상세로 이동. |

- 영업기회 잠금: 기회의 `create_contract` 가 참이면 기회 필드를 읽기 전용으로(관리자 규칙 F7).
- 계약 잠금: APPROVED 뒤 금액·패키지 칸 읽기 전용, 수금계획은 최초 값 잠그고 변경 값만.
- 동작의 기능 스위치를 법인별로 본다: 지금 `actionFeatureOn` 은 법인을 보지 않는다(메뉴만 본다). 법인 코드를 넘기도록 고친다(작은 엔진 변경).

## 4. 엔진 새 능력 (C)

### 4-1. 하위 합계 `rollup`

필드 정의에 넣는다(숫자 필드만, 계산 필드처럼 누구도 쓰지 못함).

```json
{ "key": "plan_total", "type": "decimal", "rollup": { "object": "payment_schedule", "via": "contract", "op": "sum", "field": "first_amount" } }
```

- `op`: `sum`, `count`. `object` 는 `via` 참조 필드로 이 개체를 가리키는 개체여야 한다.
- 하위 기록을 넣고·고치고·지우는 같은 트랜잭션에서 상위 기록의 합계 필드를 다시 계산해 저장한다(상위 행 잠금). 상위의 계산 필드(`formula`)가 합계를 읽으면 같이 다시 계산한다. 변경 기록에도 남는다.
- 법인·행 권한과 상관없이 그 상위를 가리키는 모든 하위 행을 센다(합계는 기록의 성질).
- 검사 코드 C12_ROLLUP: 숫자 필드 아님, 하위 개체·참조·필드 없음, 필수로 둠, 다른 합계를 다시 합침(한 단계만).
- 게시 때 기존 행의 합계를 한 번 다시 계산한다.

### 4-2. 합계 맞추기 `rollup.equals`

```json
"rollup": { "object": "payment_schedule", "via": "contract", "op": "sum", "field": "first_amount", "equals": "amount" }
```

- 하위 기록 쓰기가 끝난 뒤 하위가 한 줄 이상이고 합계 ≠ `equals` 필드이면 400 `TOTAL_MISMATCH`(필드, 합계, 기대값)로 거절, 트랜잭션 전체를 되돌린다.
- 그래서 수금계획은 한 줄씩이 아니라 여러 줄 편집기로 한꺼번에 저장한다. 계약 금액을 바꾸면 수금계획도 같이 맞춰야 한다(계약 저장 때도 검사).

### 4-3. 여러 줄 편집기 `lines`

상위 개체 정의(`object.json`)에 둔다.

```json
"lines": [{ "object": "payment_schedule", "via": "contract", "columns": ["line_no", "method", "first_date", "first_amount", "installments", "description"],
            "numberField": "line_no", "split": { "amount": "first_amount", "of": "amount" } }]
```

- API: `PUT /api/engine/objects/<상위>/records/<id>/lines/<하위>` 본문 `{ rows: [{ id?, values }], removed: [id] }`. 한 트랜잭션에서 줄마다 보통 만들기·고치기·지우기와 같은 검사(권한, 규칙, 흐름, 참조)를 하고, 끝에 합계·합계 맞추기. 실패하면 줄 번호와 필드로 오류를 돌려준다.
- 화면: 상세 화면 탭에 표. 줄 더하기·지우기, 칸 고치기, 저장 한 번. `split` 이 있으면 "줄 수로 나누기"(줄 수 입력 → 금액을 균등 분할, 나머지는 마지막 줄)와 합계·차액 표시. 좁은 화면에서는 줄마다 카드.
- 상위 기록을 고칠 수 없으면(잠금·결재 중) 편집기도 읽기만.

### 4-4. 고를 수 있는 참조 좁히기 `referenceFilter`

참조 필드에 목록 보기와 같은 조건식을 둔다.

```json
{ "key": "contract", "type": "reference", "referenceObject": "contract", "referenceFilter": { "op": "and", "args": [ {"field":"status","op":"eq","value":"APPROVED"}, {"field":"closed","op":"ne","value":true} ] } }
```

- 고르기 검색(`lookup`)이 이 조건을 더한다. 저장할 때 참조 확인(`confirmReferences`)도 조건을 보고 아니면 `NOT_ALLOWED`.
- 주문 → 계약(주문가능), 주문품목 → 품목(주문가능, 단종 아님).
- 품목 고르기는 이름 말고 품목코드·모델로도 찾는다(`lookupFields`, 개체 정의).

## 5. 품목 채우기 (본사)

- ERP 연동 작업자(F13b)가 `DMA100_CRM` 을 받은 뒤, 법인 01 의 품목 개체에 품목코드로 넣거나 고친다. `order_yn`·`end_yn` → 주문가능·단종, 분류 이름, 재고. ERP 에서 지워진 줄(`D`, gone)은 주문가능을 끈다(지우지 않음).
- 처음엔 주문가능이고 단종 아닌 줄만 채운다(약 몇만 줄 예상, 실제 수는 dio PC 에서 확인).
- 엔진 쓰기는 마이그레이션 실행기(F9)와 같은 길(시스템 사용자, 변경 기록 남김). G07: DB 접근은 `backend/src/database`·`integration` 안에서만.

## 6. 보내기 칸 짝을 위한 메모 (이번에는 코드 없음)

| 요청 표 | 개체 → 칸 |
| --- | --- |
| SSF100_CRM | U_Key = 계약 public_id, cont_cust_cd = 거래처 ERP 코드, cont_date, cont_appr_req_date = 승인요청일시, cont_kind_bc·cont_method_bc = 패키지종류·상세내용의 ERP 코드, cont_goods_nm = 패키지명, cont_made_amt = 제품 금액, cont_good_amt = 상품 금액, cont_cond_amt = 계약 금액, pkg_bc = 패키지 구분, cont_install_rate·_dc = 할증율·할인율, cury_bc, cont_rmks = 특약 |
| SDC130_CRM | U_Key = 수금계획 public_id, U_Key_SSF100 = 계약 public_id, setl_bc = 수금방법, install_mon, setl_line_seq = 순번, setl_amt·setl_date = 최초 값, sf_due_date = 변경일 |
| SDB100_CRM | U_Key = 주문 public_id, U_Seq = 줄 순번, so_dt, cust_cd, cont_no = 계약 ERP 번호, so_bc = 수주유형, itm_cd·model_cd = 품목, so_qty, napum_type = 배송구분, n_* = 직송처, quick_yn, rmks, ent_bc = 입력경로, emp_no = 담당자 ERP 사번 |

코드 값 짝(패키지종류 → cont_kind_bc 등)은 158 의 `SDC991_CRM` 실제 값을 읽고 정한다.

## 7. 작업 순서와 PR

| 단위 | 내용 | PR |
| --- | --- | --- |
| F16-1 | 코드 묶음, 개체 5개(`new-object`, `add-field`), 화면·목록·권한·문구·메뉴. 합계·좁히기 필드는 4장 능력이 생긴 뒤 더함 | PR 1 |
| F16-2 | 동작·흐름·결재·잠금 규칙, 동작 기능 스위치 법인별 | PR 1 |
| F16-3 | `rollup`, `equals` (계약서·스키마·검사 C12·저장소·게시 때 다시 계산) | PR 2 |
| F16-4 | `lines` API 와 편집기 화면 | PR 2 |
| F16-5 | `referenceFilter`, `lookupFields`, 주문하기 이동 | PR 2 |
| F16-6 | 품목 채우기 | PR 2 |
| F16-7 | 합성 검사, `run-f16-check.mjs`, 브라우저 화면 확인(데스크톱·390px, 두 법인: 01 과 ERP 없는 법인), 단계 보고서, verify | PR 2 |

## 8. 검사

- 엔진: 합계 계산·합계 맞추기·좁히기·줄 나누기 순수 함수 테스트, 새 검사 코드.
- 서버: 줄 저장 한 트랜잭션(일부 실패 시 전체 되돌림), 하위 지우기 뒤 합계, 다른 법인 기록 못 고름, 결재 중 잠금.
- 화면: 편집기 줄 더하기·나누기·차액, 좁은 화면 카드.
- 실제 DB(작업 환경 PostgreSQL): 기회 → 계약 → 수금계획 3줄 → ERP 등록 요청 → (손) 승인 → 주문하기 → 품목 2줄 → 합계. ERP 없는 법인은 결재로 승인.
- 브라우저: 같은 흐름을 화면으로 찍어 단계 보고서에 붙인다.

## 9. 바뀌는 보호 파일

- `packages/contracts/src/metadata/` (필드 `rollup`·`referenceFilter`, 개체 `lines`·`lookupFields`, 검사 코드) — 메타모델 확장, dio 승인(C) 필요.
- `docs/framework/glossary.md`(계약·수금계획·주문·품목 용어), 단계 보고서.
- `guard-raises.json`: 새 권한(`contract.erp_result`) 과 역할 부여는 P6 선언으로 PR 요약 맨 위에 나온다.
