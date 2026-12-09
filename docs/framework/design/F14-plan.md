# F14 New Object and File Storage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pnpm crm new-object` writes a complete metadata set for a new engine object; records of objects with `files.enabled` take, list, serve and delete attached files with record permissions and an event log.

**Architecture:** Pure engine functions (`packages/engine/src/versions/new-object.ts`, `packages/engine/src/files/`) decide; the CLI and the server only call them. Bytes go through a `FileStorage` interface (`backend/src/integration/file-storage/`) with a folder driver. File rows live in two engine-owned tables created by ensure functions. The upload body is read by a pre-Nest middleware (token checked first) into a temp file, so the request-wide company lock of `legacy-boundary.ts` is held only for the short DB step.

**Tech Stack:** TypeScript, NestJS 11 + Express, PostgreSQL 17 (PGlite in tests), React (engine-ui), node:test, jest.

**Spec:** `docs/framework/design/F14-definition.md` (approved by dio 2026-12-09 06:30Z, "추천대로 시작").

## Global Constraints

- Commit titles `[F14-N] …` (G09). No Korean in code (G04): texts in `metadata/terms/{ko-KR,en-US}/engine.json` as `engine.files.*` and object terms. Colors only `var(--token)` (G05). Files ≤300 lines / 15000 bytes (G03). No company/country branching (G06). DB only in `backend/src/database/`, network/storage drivers only in `backend/src/integration/` (G07).
- No new dependencies. No change to `guard-raises.json`. No new object in the repository's `metadata/objects/`.
- Limits (env, defaults): one file 30MB, 50 live files per record, 1GB per user per day.
- Allowed extensions: pdf jpg jpeg png gif webp heic heif tif tiff doc docx xls xlsx ppt pptx hwp hwpx txt csv.
- Storage key `<companyCode or c<companyId>>/<object>/<yyyy>/<mm>/<uuid>`; display name NFC, no path/control chars, ≤200 chars.
- Downloads: `Content-Disposition: attachment; filename*=UTF-8''…`, `Cache-Control: private, no-store`, nosniff (already global).
- Server logs never contain file names or contents.
- Completion only by `pnpm crm verify` PASS on a clean tree.

## Review Focus

1. A file id of another record (same object or another object) → 404, never the bytes. (Task 5 test)
2. Upload while the record is approval-locked, or after `files.enabled` was turned off → refused; list/download still work when off. (Task 5 test)
3. Oversized body is cut off while streaming and leaves no temp or stored file. (Task 5 test)
4. A name like `../../x.pdf` or with control chars is stored under the server key and shown cleaned. (Task 3 test)
5. new-object with a name equal to a term namespace (`engine`, `menu`, `code`, `region`) or an existing alias → refused, no file written. (Task 1 test)

---

### Task 1 (F14-1): engine `applyNewObject`

**Files:** Create `packages/engine/src/versions/new-object.ts`; modify `packages/engine/src/versions/index.ts`; test `packages/engine/test/new-object.test.cjs`.

**Interfaces — Produces:**
```ts
export interface NewObjectInput { key: string; labels: Labels; plural?: Labels; parent?: string; menu?: { parentId: string; icon?: string };
  grants?: { set: string; level: 'read' | 'edit' | 'all' }[]; files?: boolean }
export interface NewObjectResult { files: MetadataFile[]; refusals: FieldRefusal[] }
export function applyNewObject(files: readonly MetadataFile[], bundle: MetadataBundle, input: NewObjectInput): NewObjectResult
```
Refusal reasons (strings): `SCHEMA`, `LABEL`, `KEY_TAKEN`, `RESERVED`, `NOT_FOUND` (parent / menu parent / permission set / icon).

- [ ] Test: from the repository metadata, `applyNewObject(files, bundle, { key: 'visit_plan', labels, parent: 'account', menu: { parentId: 'sales' }, files: true })` gives files that `loadRuntimeModel` loads with no error; the model has object `visit_plan` with fields `name` (required, text, maxLength 200), `owner_name` (format user), `account` (reference, required); titleField `name`; screens `create`,`detail` with section `info`; view `all`; access rules own/members/subtree on `owner_name`; terms in both locales; menu node `visit_plan`; `object.files.enabled === true`; account's `related` (via buildUiModel) contains `visit_plan`.
- [ ] Test: refusals and unchanged files for `lead` (KEY_TAKEN), an alias of an existing object, `engine`/`menu`/`code`/`region` (RESERVED), parent `nope`, menu parent `nope`, grant set `nope`, empty label.
- [ ] Test: `grants: [{ set: 'lead_sales', level: 'read' }]` sets objects `{read:true, create:false, edit:false, delete:false}` and fields `{'*':{read:true, edit:false}}`; `diffBundles(before, after)` reports D08 for the roles of that set.
- [ ] Run `pnpm --filter @dio-crm/engine test` → new tests FAIL (not defined). (Task 3 adds the `files` schema field; until then Task 1 writes `files` only when Task 3 is done — do Task 3's schema step first if needed.)
- [ ] Implement with the `FileSet` approach of `field-edit.ts` (extract nothing; small duplication acceptable if under G03, else move `FileSet` to `versions/file-set.ts` and import it in both).
- [ ] Run tests → PASS. Commit `[F14-1] 새 개체 설정을 만드는 엔진 함수`.

### Task 2 (F14-2): `pnpm crm new-object`

**Files:** Create `scripts/crm/lib/new-object.mjs`, `tests/guard/crm-new-object.test.mjs`; modify `scripts/crm/cli.mjs`, `scripts/crm/lib/scaffold.mjs`, `tests/guard/crm.test.mjs`, `tests/guard/pins.json` (regenerate), `CLAUDE.md`, `docs/framework/README.md`.

**Interfaces — Consumes:** `applyNewObject`, `loadRuntimeModel`, `diffBundles` from `packages/engine/dist` / contracts. **Produces:** `runNewObject(root, args) → { exitCode, files?, refusals?, issues?, widenings?, dryRun }`; exit codes 0 / 1 refused or check failed / 2 usage or no build.

- [ ] Test (sandbox copy): writes the files, `pnpm crm check`-equivalent load passes; `--dry-run` writes nothing; bad name / existing / missing labels → 2 or 1 and no change; `--grant lead_sales:read` prints P6 declarations shaped like `declareOf` (`{ rule:'P6', file:'metadata/security/profiles.json', from:null, to:{ kind:'grant-widened', role, gained } }`).
- [ ] Change the crm.test.mjs new-object expectation from exit 3 to the new behaviour without lowering its test count; keep the argument-error cases (exit 2).
- [ ] Implement; update help text, CLAUDE.md and docs README sentences; `node tests/guard/pins.mjs --write`.
- [ ] `node --test tests/guard/` → PASS. Commit `[F14-2] pnpm crm new-object 구현`.

### Task 3 (F14-3): file rules and the object flag

**Files:** Modify `packages/contracts/src/metadata/schemas.ts` (`files: z.object({ enabled: z.boolean() }).strict().optional()` on `objectDefSchema`), `packages/engine/src/ui-model.ts` (`files?: { enabled: true }` on `UiModel`); create `packages/engine/src/files/rules.ts`, `packages/engine/src/files/index.ts`; test `packages/engine/test/file-rules.test.cjs`.

**Produces:**
```ts
export const FILE_EXTENSIONS: readonly string[]
export function cleanFileName(name: string): string | undefined            // undefined when nothing is left
export function extensionOf(name: string): string | undefined              // lower case, only if allowed
export function contentTypeOf(ext: string): string
export function headMatches(ext: string, head: Uint8Array): boolean         // magic bytes; zip/OLE for office/hwp; no NUL for txt/csv
export function storageKey(company: string, object: string, at: Date, uuid: string): string
```
- [ ] Tests: each allowed extension's magic accepted, mismatches refused (png bytes as .pdf, exe "MZ" as .doc, NUL in .txt), `cleanFileName('../../a\u0000b.PDF')` → `a b.PDF`-style result without `/ \ ..`, NFC, 200-char cut; storageKey format; schema accepts/refuses `files`.
- [ ] Implement; commit `[F14-3] 파일 규칙과 개체의 파일 첨부 설정`.

### Task 4 (F14-4): storage and tables

**Files:** Create `backend/src/integration/file-storage/file-storage.ts` (interface + factory from env), `folder-storage.ts`; `backend/src/database/crm-record-files.ts` (DDL constants, ensure, queries); modify `backend/src/config/env.ts` (`FILE_STORAGE_DRIVER` default `folder`, `FILE_MAX_BYTES` 31457280, `FILE_MAX_PER_RECORD` 50, `FILE_DAILY_BYTES` 1073741824), `.gitignore` (`storage/`).

**Produces:**
```ts
interface FileStorage { put(key: string, from: Readable): Promise<void>; open(key: string): Promise<Readable>; remove(key: string): Promise<void> }
class RecordFiles { ensure(); list(scope, table, recordId); get(scope, table, recordId, fileId); insert(tx…); markDeleted(tx…); markDeletedForRecord(tx…); event(tx…); events(scope, table, recordId, limit); liveCount; bytesToday(company, user, day) }
```
- [ ] Tests: folder driver round trip, key escaping the root refused, temp-then-rename; tables on PGlite, company isolation in queries.
- [ ] Commit `[F14-4] 파일 저장소와 파일 표`.

### Task 5 (F14-5): API

**Files:** Create `backend/src/modules/engine-api/engine-files.ts` (logic), `engine-files.controller.ts`, `backend/src/ops/file-upload-body.ts` (middleware: verify JWT like AuthGuard, stream the raw body (application/octet-stream, name URI-encoded in `x-file-name`; no multipart, so no new dependency) to temp with the size limit, set `req.uploadedFile`); modify `main.ts`, `app.module.ts`, `engine-delete.ts`.

Routes as in the spec. Permission rules as in spec decision 5; off-flag behaviour per review item 8.

- [ ] Tests (PGlite + temp dir) covering every case listed in the spec's server test list plus Review Focus 1–3, and lock time: the body is read before the boundary transaction starts.
- [ ] Commit `[F14-5] 파일 올리기·내려받기·지우기 API`.

### Task 6 (F14-6): screen

**Files:** Create `packages/engine-ui/src/FilePanel.tsx` (+ test); modify `types.ts` (optional `files?`, `uploadFile?`, `downloadFile?`, `removeFile?`, `fileEvents?`), `EngineObjectPage.tsx` (after ActionArea, before history), `frontend/src/api.ts` (`apiUpload`), `frontend/src/app/engine-route.ts`, `engine-screen.tsx`, terms, `metadata/objects/account/object.json` (`files.enabled: true`).

- [ ] Tests: panel hidden without client methods or flag; no upload button without edit; per-file error shown; delete confirms.
- [ ] Commit `[F14-6] 상세 화면 파일 칸, 거래처에 켜기`.

### Task 7 (F14-7): real-DB check, ADR, glossary, report

**Files:** Create `scripts/meta-db/run-f14-check.mjs`, `docs/framework/adr/0009-record-files.md`, `docs/framework/stage-reports/F14.md`; modify `docs/framework/glossary.md`.

- [ ] Script follows `run-f8-check.mjs`; acknowledges only its own synthetic object's widening.
- [ ] `pnpm crm verify` PASS on a clean tree; commit `[F14-7] …`; PR with "보호 파일 변경".
