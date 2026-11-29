// Security (F2-7): role hierarchy, object and field permissions, admin permissions. Pure; no IO.
export { checkOrgChart, subtreeOf, hierarchyScope, withHierarchy } from './hierarchy';
export type { OrgUnit, OrgMember, OrgChart, OrgChartIssue, OrgChartIssueCode, HierarchyScope } from './hierarchy';
export { grantsFromMetadata, orgChartFromMetadata, secureActor } from './from-metadata';
export { canObject, canAction, fieldAccess, fieldAccessOf, readableValues, ALL_FIELDS, ADMIN_PERMISSIONS } from './permissions';
export type { ObjectAction, FieldAction, ObjectGrant, FieldGrant, PermissionSet, PermissionGrants, FieldAccess, FieldAccessOf } from './permissions';
export { chartWidenings } from './chart-diff';
export type { ChartWidening } from './chart-diff';
