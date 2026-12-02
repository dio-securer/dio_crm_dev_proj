// SQL Server returns bigint ids as strings ("12"); the request identity carries numbers.
export const numericIds=(row:{user_id:number|string;company_id:number|string;organization_id:number|string|null})=>({sub:Number(row.user_id),companyId:Number(row.company_id),organizationId:row.organization_id==null?undefined:Number(row.organization_id)});
