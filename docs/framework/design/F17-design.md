# F17 설계 — 영업 목표·실적과 방문 통계

정의는 [F17-definition.md](F17-definition.md)(dio 승인 2026-12-10 21:48 KST, 카드 "추천대로 시작", 유형 C). 이 글은 코드가 어떻게 나뉘는지 적는다.

## PR 1 — 법인 설정 값, 영업 목표, 실적 (F17-1~3)

### 법인 설정 값 (F17-1, 계약)

- `metadata/settings.json` 을 새 전역 파일로 읽고 쓴다(`layout.ts` GLOBAL_FILES, `write.ts`). 형식과 아는 키는 `packages/contracts/src/metadata/company-settings.ts`.
- 키: `target_actual_basis`(01 은 `erp_sales`, 나머지 `order_amount`), `visit_idle_days`(30), `visit_activity_types`(`VISIT`), `visit_requires_out`(참).
- 검사 C15_SETTING(`check-f17.ts`). 값 읽기는 `settingFor`.

### 영업 목표 개체 (F17-2, 설정 + 엔진 능력 둘)

- 개체 `sales_target`: 목표 이름, 기간 구분(월·분기), 기간 시작일, 대상 구분(법인·조직·사원), 조직 코드, 사원, 위 목표(자기 참조), 순번, 목표 금액, 할당 합계(하위 합계), 남은 금액(식), 출처(CRM·ERP·파일), 받은 자료 번호, 설명, 작성자.
- 할당: 위 목표 상세의 여러 줄 표(`lines`, 칸: 이름·대상 구분·조직 코드·사원·금액, 나누기). 새 능력 `lines.copy` 로 위 목표의 기간 구분·기간 시작일이 줄마다 들어간다.
- 새 능력 `uniqueKeys`: (기간 구분, 기간 시작일, 대상 구분, 조직 코드, 사원)이 같은 목표는 법인 안에 하나(409 DUPLICATE_RECORD). 쓰기 트랜잭션 안에서 센다(`RecordTx.same`, `sameStatement`).
- 권한: 행 권한 `all`(읽기 전용) + `all`(권한 `sales_target.manage`). 권한 묶음 `target_manager`(새것)를 CRM 관리자 프로필에 준다. 영업 사원·관리자 묶음은 읽기만.
- 규칙: 대상이 조직이면 조직 코드, 사원이면 사원이 필수.
- 나중에 ERP·엑셀에서 받을 때(dio 2026-12-10: 관리 위치 미정)는 같은 개체에 `source`·`external_ref` 를 채워 넣는다. 받는 코드는 아직 없다.

### 실적 (F17-3)

- 엔진(순수) `packages/engine/src/targets/`: `periodOf`(달·분기, 남은 날수), `actualsOf`(사람별·조직별(하위 조직 포함)·법인 합계), `unitsSeenBy`, `targetSummary`(달성률 소수 한 자리, 조직 순위).
- 자료 읽기 `backend/src/database/crm-target-actuals.ts`:
  - `erp_sales`: `crm_erp_row` 의 `SDD100_CRM` 사본, `co_cd` = 법인 코드, `LEFT(sal_dt,10)` 이 기간 안, `sal_amt` 합. 거래처코드가 같은 CRM 거래처(첫 번째)의 지금 담당자에게 붙인다. 기준 시각은 사본의 마지막 `seen_at`. 색인 `ix_crm_erp_row_sdd100_date` 를 작업자가 만든다.
  - `order_amount`: 엔진 주문의 주문일·`item_total`·담당자.
  - `contract_amount`: 엔진 계약 중 상태 APPROVED 의 계약일·계약 금액·담당자.
- API `GET /api/engine/targets/summary?type=MONTH|QUARTER&day=YYYY-MM-DD&today=YYYY-MM-DD` (`engine-targets.ts`). 목표를 읽을 수 있는 사람만. 조직 순위는 `sales_target.manage` 가 있으면 전부, 아니면 내가 조직장인 조직(아래 포함)과 내 조직. 조직도는 ERP 승인 조직도, 없으면 메타데이터 조직도.

## PR 2 — 방문 통계와 화면 (F17-4~6)

- 방문 통계 API(기간·조직·담당자·거래처 등급, 방문 수, 방문 거래처 수, 평균 머문 시간, 마지막 방문일), 미방문 거래처 목록(`visit_idle_days`), 거래처 월별 방문 수.
- 화면: 홈(첫 화면), 방문 통계, 미방문 거래처, 거래처 상세 그래프, 메뉴 맨 위 홈.
- 실제 DB 검사 `run-f17-check.mjs`, 브라우저 확인, 단계 보고서.
