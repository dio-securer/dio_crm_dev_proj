import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseService } from './database/database.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { CommonCodeController, PlatformController } from './modules/platform/platform.controller';
import { PlatformService } from './modules/platform/platform.service';
import { AccountController, HiraController, LeadController } from './modules/customer/customer.controller';
import { CustomerService } from './modules/customer/customer.service';
import { ActivityController, ActivityReportController, DirectWorkController } from './modules/activity/activity.controller';
import { ActivityService } from './modules/activity/activity.service';
import { ApprovalRouteController } from './modules/activity/approval-route.controller';
import { ApprovalRouteService } from './modules/activity/approval-route.service';
import { OpportunityController, ProductPackageController } from './modules/opportunity/opportunity.controller';
import { OpportunityService } from './modules/opportunity/opportunity.service';
import { ContractController, ErpAccountController, ErpResultController } from './modules/contract/contract.controller';
import { ContractService } from './modules/contract/contract.service';
import { ErpFulfillmentController, OrderController, OrderProductController, SalesController } from './modules/order/order.controller';
import { OrderService } from './modules/order/order.service';
import { AnalyticsController } from './modules/analytics/analytics.controller';
import { AnalyticsService } from './modules/analytics/analytics.service';
import { LocalizedExportService } from './modules/analytics/localized-export.service';
import { HealthController, OpsController } from './modules/ops/ops.controller';
import { OpsService } from './modules/ops/ops.service';
import { AuthGuard, PermissionGuard } from './security/security';
import { InterfaceService } from './integration/interface.service';
import { GlobalizationController } from './globalization/globalization.controller';
import { GlobalizationService } from './globalization/globalization.service';
import { MarketFeatureGuard } from './globalization/feature.guard';
import { ConfigurationModule } from './customization/config.module';
import { EngineApiController } from './modules/engine-api/engine-api.controller';
import { EngineFilesController, EngineFilesService } from './modules/engine-api/engine-files.controller';
import { EngineCommentsController, EngineCommentsService } from './modules/engine-api/engine-comments.controller';
import { EngineErpReturnsController, EngineErpReturnsService } from './modules/engine-api/engine-erp-returns.controller';
import { EngineTargetsController, EngineTargetsService } from './modules/engine-api/engine-targets.controller';
import { EngineVisitsController, EngineVisitsService } from './modules/engine-api/engine-visits.controller';
import { EngineUsersController } from './modules/engine-api/engine-users';
import { EngineApiService } from './modules/engine-api/engine-api.service';
import { EngineApprovalsController } from './modules/engine-api/engine-approvals.controller';
import { EngineNotificationsController } from './modules/engine-api/engine-notifications.controller';
import { MetadataAdminController, MetadataAdminService, MetadataFieldController, MetadataRuleController, MetadataScreenController, MetadataWorkflowController } from './modules/engine-api/metadata-admin.controller';
import { MetadataCodeController } from './modules/engine-api/metadata-codes.controller';
import { BaseCodeController, CommonCodeService } from './modules/engine-api/common-codes.controller';
import { MetadataMenuController } from './modules/engine-api/metadata-menu.controller';
import { MetadataTermController } from './modules/engine-api/metadata-terms.controller';
import { MetadataHistoryController } from './modules/engine-api/metadata-history.controller';
import { OrgChartAdminController, OrgChartAdminService } from './modules/engine-api/org-chart-admin.controller';

@Module({
  imports: [JwtModule.register({}), ConfigurationModule],
  controllers: [
    AuthController,
    PlatformController,
    CommonCodeController,
    LeadController,
    AccountController,
    HiraController,
    ActivityController,
    ActivityReportController,
    DirectWorkController,
    ApprovalRouteController,
    OpportunityController,
    ProductPackageController,
    ContractController,
    ErpAccountController,
    ErpResultController,
    OrderProductController,
    OrderController,
    SalesController,
    ErpFulfillmentController,
    AnalyticsController,
    HealthController,
    OpsController,
    GlobalizationController,
    EngineApiController,
    EngineFilesController,
    EngineCommentsController,
    EngineErpReturnsController,
    EngineTargetsController,
    EngineVisitsController,
    EngineUsersController,
    EngineApprovalsController,
    EngineNotificationsController,
    MetadataAdminController,
    MetadataWorkflowController,
    MetadataScreenController,
    MetadataRuleController,
    MetadataFieldController,
    MetadataCodeController,
    BaseCodeController,
    MetadataMenuController,
    MetadataTermController,
    MetadataHistoryController,
    OrgChartAdminController
  ],
  providers: [
    DatabaseService,
    EngineFilesService,
    EngineCommentsService,
    EngineErpReturnsService,
    EngineTargetsService,
    EngineVisitsService,
    AuthService,
    PlatformService,
    CustomerService,
    ActivityService,
    ApprovalRouteService,
    OpportunityService,
    ContractService,
    OrderService,
    AnalyticsService,
    LocalizedExportService,
    OpsService,
    AuthGuard,
    PermissionGuard,
    InterfaceService,
    GlobalizationService,
    MarketFeatureGuard,
    EngineApiService,
    MetadataAdminService,
    CommonCodeService,
    OrgChartAdminService
  ]
})
export class AppModule {}
