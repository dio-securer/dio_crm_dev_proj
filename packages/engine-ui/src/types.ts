// Shapes the generic screens work with (F2-5). The screens know nothing about the network or the router: the host
// application gives them an EngineClient (how to reach the engine API) and a navigate callback.
import type { UiField, UiModel, UiOption } from '@dio-crm/engine';
import type { ApprovalRequestView, AvailableActions, DecisionKind } from './approval-types';

export type FieldValue = string | number | boolean | null;
/** `duplicates` (F10-5): on a save's answer, the likely duplicates (counts per key). */
/** `labels` (F11-2): per reference field, the names of the records it points at; null for a record the user cannot read. */
export type RecordLabels = Record<string, Record<string, string | null>>;
/** `readOnly` (F15-3): the user reads this record only through a read-only rule; no edit, delete or action. */
export interface RecordData { id: string; values: Record<string, FieldValue>; duplicates?: { key: string[]; count: number }[]; labels?: RecordLabels; readOnly?: boolean }
/** The engine API's screen model: the object's settings in one language and what the signed-in user may do. */
/** `delete` (F11): absent means no delete button (an older server or a preview). */
export type EngineUiModel = UiModel & { access: { read: boolean; create: boolean; edit?: boolean; delete?: boolean; ownerChange?: boolean } };
export type { UiField, UiOption };

export interface ListQuery { view?: string; limit?: number; offset?: number; ref?: { field: string; value: string }; search?: string }
/** Rows per value of one enum field (F3-4), under the same view and search as the list. */
export interface CountsPage { counts: { value: FieldValue; count: number }[]; total: number }
export interface RecordChange { field: string; from: FieldValue; to: FieldValue; at: string; by: string }
export interface HistoryPage { id: string; changes: RecordChange[] }
export interface ActionAnswer { id: string; values: Record<string, FieldValue>; created: Record<string, string | null> }
export interface ListPage { items: RecordData[]; limit: number; offset: number; labels?: RecordLabels }
/** F10-3: one user the picker offers: the id stored, the name and the unit shown. */
export interface UserHit { id: string; name: string; unit: string | null }
/** F11-2: one record the picker offers: its id and name. */
export interface RecordHit { id: string; name: string | null }
/** F11-2: what the picker asks: name text and, for a record under another, the parent reference. */
/** `for` (F16-5): the reference field asking, as `<object>.<field>`, so the server applies its referenceFilter. */
export interface LookupQuery { text: string; ref?: { field: string; value: string }; for?: string }
/** F14-6: one attached file of a record, and the record's file list with what the user may do. */
export interface FileItem { id: string; name: string; size: number; contentType: string; uploadedAt: string; uploadedBy: string; canDelete: boolean; kind?: string; supersededAt?: string }
/** F15-4: `previous` replaced versions, `kinds` current files per kind, `canShare` whether the record may be shared. */
export interface FilePage { enabled: boolean; canUpload: boolean; items: FileItem[]; accept?: string[]; maxBytes?: number; previous?: FileItem[]; kinds?: Record<string, number>; canShare?: boolean }
export interface FileEvent { fileId: string; name: string; kind: 'UPLOAD' | 'DOWNLOAD' | 'DELETE' | 'SHARE'; at: string; by: string }
/** F15-6: an ERP return slip of an account (read-only) and the CRM record that carries notes on it. */
export interface ErpSlip { movNo: string; outDate: string | null; kindName: string | null; payName: string | null; currency: string | null; lines: number; quantity: string; amount: string; recordId?: string }
export interface ErpSlipLine { seq: number; itemCode: string | null; model: string | null; itemName: string | null; quantity: string | null; amount: string | null }
/** F15-2: one comment of a record, and the record's comments with what the user may do. */
export interface CommentItem { id: string; body: string; createdAt: string; createdBy: string; canDelete: boolean }
export interface CommentPage { enabled: boolean; canAdd: boolean; max: number; items: CommentItem[] }
export interface EngineClient {
  model(object: string, locale: string): Promise<EngineUiModel>;
  list(object: string, query: ListQuery): Promise<ListPage>;
  /** Optional: a host without it shows no counts. */
  counts?(object: string, field: string, query: ListQuery): Promise<CountsPage>;
  get(object: string, id: string): Promise<RecordData>;
  /** Optional (F3-5): a host without it shows no history. */
  history?(object: string, id: string): Promise<HistoryPage>;
  /** Optional (F3-6): a host without it shows no action buttons. */
  action?(object: string, id: string, action: string, inputs: Record<string, string | boolean>): Promise<ActionAnswer>;
  /** Optional (F4-4): the action keys the actor may run on the record now; a host without it shows every offered action. */
  available?(object: string, id: string): Promise<AvailableActions>;
  /** Optional (F5-3): the record's approval requests, newest first; a host without it shows no approval panel. */
  approvals?(object: string, id: string): Promise<{ id: string; items: ApprovalRequestView[] }>;
  /** Optional (F5-3): approve (`comment`), reject (`reason`) or withdraw (`reason`) a request. */
  decide?(requestId: string, kind: DecisionKind, body: Record<string, string>): Promise<unknown>;
  /** Optional (F10-3): the company's users whose name holds `text`; a host without it shows user fields as text. */
  users?(text: string): Promise<{ items: UserHit[] }>;
  /** Optional (F11-2): up to 20 records of `object` by name; a host without it shows reference fields as number boxes. */
  lookup?(object: string, query: LookupQuery): Promise<{ items: RecordHit[] }>;
  /** Optional (F10-5): the owner of many records at once (all or none). */
  changeOwner?(object: string, ids: string[], owner: string): Promise<{ changed: number }>;
  create(object: string, values: Record<string, FieldValue>): Promise<RecordData>;
  update(object: string, id: string, values: Record<string, FieldValue>): Promise<RecordData>;
  /** Optional (F11): a host without it shows no delete button. */
  remove?(object: string, id: string): Promise<unknown>;
  /** Optional (F14-6): a host without `files` shows no file section; the others add upload, download, delete, history. */
  files?(object: string, id: string): Promise<FilePage>;
  uploadFile?(object: string, id: string, file: File, kind?: string): Promise<FileItem>;
  /** Optional (F15-4): shares the file from the device (phones) and records it; a host without it shows no share button. */
  shareFile?(object: string, id: string, file: FileItem): Promise<void>;
  downloadFile?(object: string, id: string, file: FileItem): Promise<void>;
  removeFile?(object: string, id: string, fileId: string): Promise<unknown>;
  fileEvents?(object: string, id: string): Promise<{ items: FileEvent[] }>;
  /** Optional (F15-2): a host without `comments` shows no comment section. */
  comments?(object: string, id: string): Promise<CommentPage>;
  addComment?(object: string, id: string, body: string): Promise<CommentItem>;
  removeComment?(object: string, id: string, commentId: string): Promise<unknown>;
  /** Optional (F15-6): the ERP return slips of a record (accounts), their lines, and the CRM record for notes on one. */
  erpReturns?(object: string, id: string): Promise<{ enabled: boolean; erpCode: string | null; items: ErpSlip[] }>;
  erpReturnLines?(object: string, id: string, movNo: string): Promise<{ items: ErpSlipLine[] }>;
  linkErpReturn?(object: string, id: string, movNo: string): Promise<{ id: string; created: boolean; object: string }>;
  /** Optional (F16-4): saves a record's child rows of one `lines` table together; a host without it shows the table read-only. */
  saveLines?(object: string, id: string, child: string, body: LinesBody): Promise<unknown>;
  /** Optional (F17-5): an account's visits per month of the last twelve months; a host without it shows no bars. */
  accountVisits?(id: string): Promise<{ months: { month: string; visits: number }[] }>;
}
/** F16-4: rows with an id are updated, rows without one created, `removed` deleted. */
export interface LinesBody { rows: { id?: string; values: Record<string, FieldValue> }[]; removed: string[] }

/** `rule` (F7): the admin rule that refused it. */
export interface FieldError { code: string; field?: string; rule?: string }
/** A refused request: the HTTP status, the engine's code and, for INVALID_RECORD, one entry per wrong field. */
export interface Failure { status: number; code: string; errors: FieldError[] }

export type EngineRoute =
  | { mode: 'list'; view?: string; offset?: number; search?: string }
  | { mode: 'detail'; id: string }
  | { mode: 'create' }
  | { mode: 'edit'; id: string };
/** Where to go: a route of this object, or of another object (a related record). */
export type Navigate = (route: EngineRoute, object?: string) => void;
