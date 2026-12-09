// SQL Server returns bigint ids as strings ("12"). The boundary rewrites req.authUser from the DB row, and the engine
// API (callerOf) demands numeric ids, so the rewrite must carry numbers or every engine call fails ENGINE_API_NO_ACTOR.
import {of,lastValueFrom} from 'rxjs';
import {LegacyConfigurationBoundary} from './legacy-boundary';
const publicId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',companyId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function run(organization:string|null){
 const query=jest.fn(async(statement:string)=>{if(statement.includes('pg_advisory_xact_lock'))return {recordset:[{result:0}]};if(statement.includes('SELECT u.user_id'))return {recordset:[{user_id:'12',public_id:publicId,company_id:'-1',company_public_id:companyId,organization_id:organization}]};if(statement.includes('AS present'))return {recordset:[{present:true}]};if(statement.includes('AS managed'))return {recordset:[{managed:0}]};if(statement.includes('SELECT DISTINCT p.permission_code'))return {recordset:[]};if(statement.includes('SELECT r.role_code'))return {recordset:[]};throw Error('Unexpected query');});
 const boundary=new LegacyConfigurationBoundary({transaction:jest.fn(async (fn:any)=>fn(query))} as any,{} as any);
 const request:any={authUser:{sub:12,publicId,companyId:-1,permissions:[]},method:'GET',path:'/api/engine/objects/lead/records'};
 class EngineController{}const context:any={switchToHttp:()=>({getRequest:()=>request,getResponse:()=>({setHeader:jest.fn()})}),getClass:()=>EngineController,getHandler:()=>()=>{}};
 return {request,done:lastValueFrom(boundary.intercept(context,{handle:()=>of('ok')}))};
}
describe('boundary identity ids',()=>{
 it('turns bigint ids read as strings into numbers',async()=>{const r=run('1');expect(await r.done).toBe('ok');expect(r.request.authUser.sub).toBe(12);expect(r.request.authUser.companyId).toBe(-1);expect(r.request.authUser.organizationId).toBe(1);});
 it('keeps a missing organization missing',async()=>{const r=run(null);await r.done;expect(r.request.authUser.organizationId).toBeUndefined();});
});
