// Routes of the admin work on metadata versions (F2-7). Signed-in users only; admin permission is checked by the engine.
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AdminVersions, CodeAdmin, FieldAdmin, MenuAdmin, MetadataVersions, TermAdmin, RuleAdmin, ScreenAdmin, VersionHistory, WorkflowAdmin } from '@dio-crm/engine';
import type { StoredValues } from '@dio-crm/engine';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { DatabaseService } from '../../database/database.service';
import { SqlMetaVersionStore } from '../../database/crm-meta-version-store';
import { MetadataAdmin } from './metadata-admin';
import { EngineApiService } from './engine-api.service';

@Injectable()
export class MetadataAdminService {
  readonly admin: MetadataAdmin;
  /** F11-4: the code editor, on the same versions. */
  readonly codes: CodeAdmin;
  readonly menu: MenuAdmin;
  readonly terms: TermAdmin;
  readonly versions: MetadataVersions;
  /** F11-5: the version list, the comparison and going back to a chosen version. */
  readonly history: VersionHistory;
  constructor(db: DatabaseService, api: EngineApiService) {
    const versions = new MetadataVersions(new SqlMetaVersionStore(db));
    this.versions = versions;
    this.codes = new CodeAdmin(versions);
    this.menu = new MenuAdmin(versions);
    this.terms = new TermAdmin(versions);
    this.history = new VersionHistory(versions);
    // F10-3: the stored values of a field in the actor's company, every row (not only the rows the admin may read).
    const stored: StoredValues = async (actor, objectKey, field) => {
      const companyId = actor.companyId;
      // No company, no rows to look at: the change is refused (a value that is never a code).
      if (companyId === undefined) return [{ value: '?', count: 0 }];
      const { shape } = await api.records.shapeOf(objectKey);
      return api.records.store.count(shape, { companyId, actor: actor.userId }, { kind: 'all' }, field);
    };
    this.admin = new MetadataAdmin(new AdminVersions(versions), new WorkflowAdmin(versions), new ScreenAdmin(versions), new RuleAdmin(versions), new FieldAdmin(versions, stored));
  }
}

@Controller('api/engine/metadata/versions')
@UseGuards(AuthGuard)
export class MetadataAdminController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Post()
  stage(@Req() req: AuthenticatedRequest, @Body() body: unknown) { return this.svc.admin.stage(req.authUser, body); }

  @Post('rollback')
  @HttpCode(200)
  rollback(@Req() req: AuthenticatedRequest, @Body() body: unknown) { return this.svc.admin.rollback(req.authUser, body); }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) { return this.svc.admin.publish(req.authUser, id, body); }

  @Post(':id/discard')
  @HttpCode(200)
  discard(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.svc.admin.discard(req.authUser, id); }
}

/** F4-4: the workflow editor's routes. Staging only; publish and rollback are the version routes above. */
@Controller('api/engine/metadata/workflows')
@UseGuards(AuthGuard)
export class MetadataWorkflowController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get(':object')
  read(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query('locale') locale: unknown) { return this.svc.admin.workflow(req.authUser, object, locale); }

  @Post(':object')
  stage(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Body() body: unknown) { return this.svc.admin.stageWorkflow(req.authUser, object, body); }
}

/** F6-1: the screen editor's routes. Staging only; publish and rollback are the version routes above. */
@Controller('api/engine/metadata/screens')
@UseGuards(AuthGuard)
export class MetadataScreenController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get()
  index(@Req() req: AuthenticatedRequest, @Query('locale') locale: unknown) { return this.svc.admin.editorIndex(req.authUser, locale); }

  @Get(':object/:screen')
  read(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('screen') screen: string, @Query('locale') locale: unknown) { return this.svc.admin.screen(req.authUser, object, screen, locale); }

  @Post(':object/:screen')
  stage(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('screen') screen: string, @Body() body: unknown) { return this.svc.admin.stageScreen(req.authUser, object, screen, body); }

  @Get(':object/:screen/versions/:id/files')
  files(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('screen') screen: string, @Param('id') id: string) { return this.svc.admin.screenFiles(req.authUser, object, screen, id); }
}

/** F7-4: the rule editor's routes. Staging only; publish and rollback are the version routes above. */
@Controller('api/engine/metadata/rules')
@UseGuards(AuthGuard)
export class MetadataRuleController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get(':object')
  read(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query('locale') locale: unknown) { return this.svc.admin.rulesOf(req.authUser, object, locale); }

  @Post(':object')
  stage(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Body() body: unknown) { return this.svc.admin.stageRules(req.authUser, object, body); }

  @Get(':object/versions/:id/files')
  files(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) { return this.svc.admin.ruleFiles(req.authUser, object, id); }
}

/** F8-2: the field editor's routes. Staging only; publish and rollback are the version routes above. */
@Controller('api/engine/metadata/fields')
@UseGuards(AuthGuard)
export class MetadataFieldController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get()
  objects(@Req() req: AuthenticatedRequest, @Query('locale') locale: unknown) { return this.svc.admin.fieldObjects(req.authUser, locale); }

  @Get(':object')
  read(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query('locale') locale: unknown) { return this.svc.admin.fieldsOf(req.authUser, object, locale); }

  @Post(':object')
  stage(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Body() body: unknown) { return this.svc.admin.stageFields(req.authUser, object, body); }

  @Get(':object/versions/:id/files')
  files(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) { return this.svc.admin.fieldFiles(req.authUser, object, id); }
}
