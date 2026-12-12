// F16-3, F16-4, F16-5: the texts of the total (rollup), lines and picker checks, kept apart so messages.ts stays under the size rule (G03).
export const TOTAL_ISSUES = {
  C14_REFERENCE_FILTER: '필드 "{field}" 은(는) 참조 필드가 아니어서 고르기 조건(referenceFilter)을 둘 수 없습니다.',
  C12_ROLLUP: '하위 합계 필드 "{name}" 이(가) 맞지 않습니다: {detail}.',
  R11_ACCESS_WHERE: '행 권한 규칙의 값 조건(where)이 맞지 않습니다: 필드 "{field}" 은(는) 코드 묶음이 있는 선택형(enum) 필드여야 하고, 값 "{value}" 은(는) 그 묶음의 코드여야 하며 두 번 나오면 안 됩니다.',
  R11_FILES: '파일 설정(files)이 맞지 않습니다: "{field}" 의 값 "{value}" 을(를) 찾을 수 없습니다. kinds 는 있는 코드 묶음이어야 하고, shareOffWhen 은 코드 묶음이 있는 선택형(enum) 필드와 그 코드여야 합니다.',
  C13_LINES: '여러 줄 편집 "{name}" 이(가) 맞지 않습니다: {detail}.',
  C15_SETTING: '법인 설정 "{key}" 의 값 {value} 이(가) 맞지 않습니다. 아는 설정 키(SETTING_KINDS)여야 하고, 값은 그 설정의 종류에 맞아야 하며, 한 법인을 두 번 적을 수 없습니다.',
  C16_UNIQUE_KEY: '겹치면 안 되는 필드 묶음(uniqueKeys) "{name}" 이(가) 맞지 않습니다. 개체의 살아 있는 필드여야 하고, 묶음 안과 묶음끼리 겹치면 안 됩니다.',
} as const;

export const TOTAL_DETAILS = {
  setsTwice: 'security/permission-sets.json 과 security/permission-sets/ 폴더를 함께 둘 수 없습니다',
  setsChunkGap: 'security/permission-sets/ 의 파일 번호는 01 부터 빠짐없이 이어져야 합니다',
  rollupType: '하위 합계 필드는 숫자(integer, decimal) 필드여야 하고, 필수이거나 식(formula)을 함께 가질 수 없습니다',
  rollupObject: '하위 개체가 없거나, via 가 그 개체에서 이 개체를 가리키는 살아 있는 참조 필드가 아닙니다',
  linesObject: '하위 개체가 없거나, via 가 그 개체에서 이 개체를 가리키는 살아 있는 참조 필드가 아니거나, 같은 하위 개체를 두 번 두었습니다',
  linesColumn: '칸(columns)이 하위 개체의 살아 있는 필드가 아니거나, via·번호 필드를 칸으로 두었거나, 같은 칸이 두 번 나옵니다',
  linesNumber: '번호 필드(numberField)는 하위 개체의 정수(integer) 필드여야 합니다',
  linesCopy: 'copy 는 이 개체와 하위 개체에 같은 종류로 있는 살아 있는 필드여야 하고, via·번호 필드·칸과 겹치면 안 됩니다',
  linesSplit: 'split.amount 는 칸에 있는 하위 개체의 숫자 필드, split.of 는 이 개체의 숫자 필드여야 합니다',
  rollupField: 'sum 은 하위 개체의 살아 있는 숫자 필드(하위 합계가 아닌 것)를 field 로 두어야 하고, count 는 field 를 두지 않습니다',
} as const;
