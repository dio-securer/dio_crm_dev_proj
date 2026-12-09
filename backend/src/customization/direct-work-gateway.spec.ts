import fs from 'node:fs';import path from 'node:path';
import {ConfiguredDirectWorkGateway} from './direct-work-gateway';import {CompanyConfigurationService} from './config-service';import {emptyConfigState} from './config-store';import {resolveCompanyConfig} from '@dio-crm/contracts/crm-customization';import {useFeatureSource} from '../modules/engine-api/company-features';
const artifact=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../../packages/contracts/catalogs/hq-direct-work-review.json'),'utf8')),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',companyId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',actor={id,companyId};
const erpFor=(codes:string[])=>({model:async()=>({bundle:{features:{items:[{key:'erp_integration',enabled:true,companyCodes:codes}]}}})});
describe('configured direct work',()=>{
 afterEach(()=>useFeatureSource(undefined));
 function fixture(){
  const permissions=[...new Set(['runtime.read','runtime.write',...artifact.catalog.entries.flatMap((e:any)=>[...e.permissions,...e.readPermissions,...e.writePermissions])])];let state:any=emptyConfigState(companyId,{[id]:{active:true,permissions:permissions as string[],denied:[]}});state.activeReleaseId=id;state.releases[id]={id,effective:resolveCompanyConfig(artifact.catalog,{companyId,baseStandardReleaseId:artifact.catalog.standardReleaseId,patches:[]} as any)};state.fixture={owner:7,branch:7,division:7,status:'DRAFT',round:1,erp:'NOT_REQUESTED',activity:'PLANNED',writes:[]};
  const queries:string[]=[],repo={transact:async(_c:any,_a:any,work:any)=>{const copy=JSON.parse(JSON.stringify(state)),f=copy.fixture;const r=await work({state:copy,identityActive:true,domain:{companyKey:9,query:async(sql:string,p:any)=>{
   queries.push(sql);
   if(sql.startsWith('SELECT country_code'))return {recordset:[{country_code:f.country??'KR',market_profile_code:null}]};
   if(sql.startsWith('SELECT ar.'))return {recordset:f.noRoute?[]:[{branch_approver_user_id:f.branch,division_approver_user_id:f.division}]};
   if(sql.startsWith('SELECT company_code'))return {recordset:[{company_code:f.code??'01'}]};
   if(sql.startsWith('SELECT COALESCE'))return {recordset:[{locale:'ko-KR'}]};
   if(sql.startsWith('SELECT d.direct_work_id,d.public_id::text'))return {recordset:f.activity==='COMPLETED'&&f.status==='DIVISION_APPROVED'&&f.erp==='NOT_REQUESTED'?[{direct_work_id:1,public_id:id,work_type:'DIRECT_WORK',reason:'Visit'}]:[]};
   if(sql.startsWith('SELECT'))return {recordset:[{direct_work_id:1,activity_id:3,company_id:9,public_id:id,status:f.status,erp_sync_status:f.erp,work_type:'DIRECT_WORK',reason:'Visit',owner_user_id:f.owner,branch_approver_user_id:f.branch,division_approver_user_id:f.division,approval_round:f.round,activity_public_id:id,activity_status:f.activity,related_name_snapshot:'Hospital',planned_at:'2026-12-01T10:00'}]};
   f.writes.push({sql,p});if(f.fail&&sql.startsWith('INSERT INTO crm_notification'))throw Error('notification failure');
   if(sql.startsWith('UPDATE crm_direct_work SET status')){f.status=sql.includes("status='REQUESTED'")?'REQUESTED':p.status;f.round=p.round??f.round;}
   if(sql.startsWith("UPDATE crm_direct_work SET erp_sync_status"))f.erp=sql.includes("'NOT_APPLICABLE'")?'NOT_APPLICABLE':'REQUESTING';
   return {recordset:[],rowsAffected:[1]};
  }}});state=copy;return r;}};
  const gateway=new ConfiguredDirectWorkGateway(new CompanyConfigurationService(repo as any,[])),run=(suffix:string,body?:unknown,key='request')=>gateway.handle({method:suffix?'POST':'GET',path:'/api/direct-works'+suffix,body,query:{},headers:{'x-config-release-id':id,'x-config-permission-version':'1','idempotency-key':key}} as any,actor,7);
  return {run,queries,get:()=>state,edit:(fn:(s:any)=>void)=>fn(state),field:(key:string,patch:any)=>Object.assign(state.releases[id].effective.entries.find((e:any)=>e.id===key).settings,patch)};
 }
 it('list projects hidden reason and scopes assigned or owner',async()=>{const f=fixture();f.field('directWork.reason',{visible:false});const r=await f.run('');expect((r.data as any[])[0]).not.toHaveProperty('reason');expect(f.queries.at(-1)).toContain('d.owner_user_id=@userKey OR d.branch_approver_user_id=@userKey');expect(f.queries.at(-1)).toContain('a.company_id=d.company_id');});
 it('request is atomic and idempotent',async()=>{const f=fixture();await f.run('/'+id+'/request-approval');await f.run('/'+id+'/request-approval');expect(f.get().fixture.status).toBe('REQUESTED');expect(f.get().fixture.writes).toHaveLength(2);});
 it('rejected request increments approval round',async()=>{const f=fixture();f.edit(s=>Object.assign(s.fixture,{status:'BRANCH_REJECTED',round:2}));await f.run('/'+id+'/request-approval');expect(f.get().fixture.round).toBe(3);});
 it('owner change revokes replay',async()=>{const f=fixture();await f.run('/'+id+'/request-approval');f.edit(s=>s.fixture.owner=8);await expect(f.run('/'+id+'/request-approval')).rejects.toMatchObject({code:'APPROVAL_ASSIGNEE_REQUIRED'});});
 it('branch rejection records action and does not enqueue ERP',async()=>{const f=fixture();f.edit(s=>s.fixture.status='REQUESTED');await f.run('/'+id+'/decision/branch',{action:'REJECT',comment:'Revise'});expect(f.get().fixture.status).toBe('BRANCH_REJECTED');expect(f.get().outbox).toHaveLength(0);});
 it('division approval after completed activity enqueues once',async()=>{const f=fixture();f.edit(s=>Object.assign(s.fixture,{status:'BRANCH_APPROVED',activity:'COMPLETED'}));await f.run('/'+id+'/decision/division',{action:'APPROVE'});await f.run('/'+id+'/decision/division',{action:'APPROVE'});expect(f.get().fixture.status).toBe('DIVISION_APPROVED');expect(f.get().fixture.erp).toBe('REQUESTING');expect(f.get().outbox).toHaveLength(1);expect(f.get().outbox[0].delivery.interfaceCode).toBe('IF-ERP-012');});
 it('F13-2: a company with erp_integration off ends at the approval (NOT_APPLICABLE, nothing queued); 01 still queues',async()=>{
  useFeatureSource(erpFor(['01']));
  const f=fixture();f.edit(s=>Object.assign(s.fixture,{status:'BRANCH_APPROVED',activity:'COMPLETED',code:'PT'}));await f.run('/'+id+'/decision/division',{action:'APPROVE'});
  expect([f.get().fixture.status,f.get().fixture.erp,f.get().outbox??[]]).toEqual(['DIVISION_APPROVED','NOT_APPLICABLE',[]]);
  const g=fixture();g.edit(s=>Object.assign(s.fixture,{status:'BRANCH_APPROVED',activity:'COMPLETED'}));await g.run('/'+id+'/decision/division',{action:'APPROVE'});
  expect(g.get().fixture.erp).toBe('REQUESTING');expect(g.get().outbox).toHaveLength(1);
 });
 it('approval before activity completion waits for checkout',async()=>{const f=fixture();f.edit(s=>s.fixture.status='BRANCH_APPROVED');await f.run('/'+id+'/decision/division',{action:'APPROVE'});expect(f.get().outbox).toHaveLength(0);expect(f.get().fixture.erp).toBe('NOT_REQUESTED');});
 it('hidden decision field rejects before changes',async()=>{const f=fixture();f.edit(s=>s.fixture.status='REQUESTED');f.field('directWork.decision',{visible:false});await expect(f.run('/'+id+'/decision/branch',{action:'APPROVE'})).rejects.toMatchObject({code:'ACTION_DENIED'});expect(f.get().fixture.writes).toHaveLength(0);});
 it('failure after enqueue rolls back approval outbox and receipt',async()=>{const f=fixture();f.edit(s=>Object.assign(s.fixture,{status:'BRANCH_APPROVED',activity:'COMPLETED',fail:true}));const before=JSON.stringify(f.get());await expect(f.run('/'+id+'/decision/division',{action:'APPROVE'})).rejects.toThrow('notification failure');expect(JSON.stringify(f.get())).toBe(before);});
 it('current company market feature rechecked on replay',async()=>{const f=fixture();await f.run('/'+id+'/request-approval');f.edit(s=>s.fixture.country='XX');await expect(f.run('/'+id+'/request-approval')).rejects.toMatchObject({code:'FEATURE_NOT_AVAILABLE_FOR_MARKET'});});
});
