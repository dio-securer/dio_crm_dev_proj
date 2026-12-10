# REQ-7 심평원 치과 정보로 잠재고객(리드) 만들기

요청: dio, 2026-12-10. 건강보험심사평가원 병원정보서비스 OpenAPI 로 전국 치과 목록을 받아, 기존 거래처·리드와 겹치지 않는 곳을
리드(유입경로 HIRA)로 만들고 ERP 의 시군구별 담당 영업사원에게 배정한다. 국내 법인(01)만 쓴다.

## 흐름

1. 심평원 목록: 종별 41(치과병원)·51(치과의원) 전체를 1,000건씩 받는다(`backend/src/integration/hira/hira-api.ts`).
   인증키는 환경값 `CRM_HIRA_SERVICE_KEY`, 주소는 기본이 활용가이드(2021-06-16)의 주소이고 `CRM_HIRA_API_URL` 로 바꾼다.
2. 중복 판정(`hira-match.ts`): ① 암호화요양기호(ykiho) = 거래처·리드의 암호화요양기호 ② 이름+전화 ③ 이름+주소(도로명과 건물번호)
   → 중복. ④ 주소만 같음 → 리드를 만들되 "심평원 확인: 중복 확인 필요". 이름은 띄어쓰기·법인 앞말·"치과의원/치과병원/치과" 꼬리를 뺀다.
3. 배정(`hira-assign.ts`): ERP 시군구 담당자 표(가칭 `SDA910_CRM`, 칸 co_cd·sggu_cd(심평원 시군구코드)·emp_no·main_yn·fr_dt·to_dt)를
   ERP 연동 작업자가 `crm_erp_row` 로 복사해 둔 것을 읽는다. 사번 → `crm_user.erp_user_code`.
   담당 1명 → 그 사람, 여러 명 → 주담당(main_yn=Y), 없으면 심평원 신규 리드가 가장 적은 사람. 담당 없음·CRM 사용자 없음 → 미배정
   (`CRM_HIRA_UNASSIGNED_OWNER` 로그인 사용자에게, 비우면 담당자 없이).
4. 다시 돌 때: 이 작업이 만든 리드 중 상태가 신규이고 담당자를 사람이 바꾸지 않은 것만 ERP 표를 따라 옮긴다(지금 담당이 여전히
   그 시군구 담당이면 그대로). 목록에서 사라진 곳 → "폐업 의심", 다시 나타나면 지운다. 전환됐거나 "심평원 동기화 제외"인 리드는 건드리지 않는다.
5. 원본: `crm_hira_clinic`(법인, 암호화요양기호, 받은 그대로의 값, 판정, 만든 리드, 마지막으로 준 담당자, 처음·마지막 본 때, 사라진 때).

## 실행

```
node backend/dist/src/hira-worker-main.js --company <법인 번호>                 # 심평원에서 받아 판정만(쓰지 않음)
node backend/dist/src/hira-worker-main.js --company <법인 번호> --apply         # 리드를 만든다
node backend/dist/src/hira-worker-main.js --company <번호> --file backend/test/fixtures/hira/dental-sample.json \
  --area-file backend/test/fixtures/hira/area-owner-sample.json               # 시험 자료로(ERP 표가 생기기 전)
```

주 1회 밤에 돌린다. 결과는 `.guard/hira/<법인>-<시각>.json`. 법인 설정 `hira_prospects`(metadata/features.json)가 꺼진 법인은 거부한다.

## 화면(설정)

리드 목록 보기 "심평원 신규"(HIRA·신규, 개원일 최근 순), "심평원 미배정함", "심평원 확인 필요". 리드 상세 "심평원" 탭에
암호화요양기호, 심평원 시군구코드, 심평원 배정, 심평원 확인. 앞의 셋은 화면에서 고칠 수 없다.

## 가정과 확인하지 않은 것

- ERP 표 이름·칸은 가정이다(가칭 SDA910_CRM). ERP 가 만들면 이름·키를 맞춘다. 표가 158 에 없는 동안 ERP 작업자는 이 표를 건너뛴다.
- 심평원 시군구코드(sgguCd)는 행정 코드와 다르다. 리드의 시도·시군구 선택값은 이름으로 맞추고, 못 맞추면 비운다.
- 실제 심평원 API 호출, 실제 DB 실행은 하지 않았다(합성 시험만). 세일즈포스 암호화요양기호가 API 값과 같은 형식인지 확인하지 않았다.
- 기존(legacy) 화면의 심평원 가져오기(`crm_lead`, `crm_sales_area_owner`)와는 별개다. 엔진 리드(`crm_obj_lead`)만 쓴다.
