// The on-disk layout of metadata/: which file holds what. Shared by the reader (files.ts) and the writer (write.ts).
// Every path is relative to the repository root and starts with `metadata/`.
import { z } from 'zod';
import { payloadSchemas } from '../admin/schemas';
import { engineFeaturesSchema } from './company-scope';
import { engineSettingsSchema } from './company-settings';
import { permissionSetsFileSchema, profilesFileSchema } from './security-schemas';
import { engineMenuSchema } from './menu-schemas';
import { deprecationRecordSchema, objectAccessSchema, objectActionsSchema, objectApprovalSchema, fieldDefSchema, objectDefSchema, overlaySchema, screenEntrySchema } from './schemas';

export const ROOT = 'metadata/';
/** Files that may sit anywhere under metadata/ and are not part of the bundle. */
export const IGNORED_NAMES: readonly string[] = ['README.md', '.gitkeep'];
/** Per-object files, by file name (under metadata/objects/<object>/). */
export const OBJECT_FILES = { 'list-views.json': 'listViews', 'actions.json': 'actions', 'rules.json': 'rules', 'workflow.json': 'workflow', 'access.json': 'access', 'approval.json': 'approval' } as const;
export const OBJECT_FILE_SCHEMAS = { listViews: payloadSchemas.LIST_VIEW, actions: objectActionsSchema, rules: payloadSchemas.RULE, workflow: payloadSchemas.WORKFLOW, access: objectAccessSchema, approval: objectApprovalSchema };
/** Global files, by path under metadata/. */
export const GLOBAL_FILES = { 'menu.json': 'menu', 'features.json': 'features', 'settings.json': 'settings', 'notifications.json': 'notifications' } as const;
export const GLOBAL_FILE_SCHEMAS = { menu: engineMenuSchema, features: engineFeaturesSchema, settings: engineSettingsSchema, notifications: payloadSchemas.NOTIFICATION };

/** Security files (F2-7), under metadata/security/: two list files and one org chart per file in org/<key>.json. */
export const SECURITY_DIR = 'security';
/** F15-1: permission sets too large for one file are security/permission-sets/01.json, 02.json, … each `{ items }`. */
export const SETS_DIR = 'permission-sets';
export const SECURITY_FILES = { 'permission-sets.json': 'permissionSets', 'profiles.json': 'profiles' } as const;
export const SECURITY_FILE_SCHEMAS = { permissionSets: permissionSetsFileSchema, profiles: profilesFileSchema };
export const ORG_DIR = 'org';

export const objectFileSchema = objectDefSchema.omit({ fields: true });
export const fieldsFileSchema = z.object({ fields: z.array(fieldDefSchema) }).strict();
export const codeGroupFileSchema = payloadSchemas.CODE.shape.groups.element;
export const semanticFileSchema = z.object({ terms: payloadSchemas.TERM.shape.terms }).strict();
export const translationFileSchema = z.record(payloadSchemas.TERM.shape.translations.element.shape.text);
export const deprecationsFileSchema = z.object({ items: z.array(deprecationRecordSchema) }).strict();
export const overlayFileSchema = z.object({ overrides: overlaySchema.shape.overrides }).strict();
export { screenEntrySchema };

/** Namespace of a term key: the part before the first dot, or `_root` for a key without a dot. */
export const ROOT_NAMESPACE = '_root';
export const namespaceOf = (termKey: string) => (termKey.includes('.') ? termKey.slice(0, termKey.indexOf('.')) : ROOT_NAMESPACE);
/** A scope key as a folder name: `:` (as in COUNTRY `HQ:KR`) is written as `~`. */
export const scopeKeyToDir = (scopeKey: string) => scopeKey.split(':').join('~');
export const dirToScopeKey = (dir: string) => dir.split('~').join(':');
/** Chunk files: fields/01.json, ... (and actions/01.json, ... since F4-3) used only when fields.json / actions.json would be too large. */
export const chunkName = (n: number) => `${String(n).padStart(2, '0')}.json`;
export const CHUNK_PATTERN = /^\d{2}\.json$/;
/** A name used as a file or folder name must not leave its folder. */
export const safeName = (name: string) => name.length > 0 && !/[\\/]/.test(name) && name !== '.' && name !== '..';
