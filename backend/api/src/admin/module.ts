import { AdminAuthController, AdminAuthService } from './auth';
import { CampaignDispatcher, CampaignService, CampaignsController } from './campaigns';
import { AdminContentController, ContentController, ContentService } from './content';
import { AdminOffersController, OffersController, OffersService } from './offers';
import {
  AdminBookingsController,
  AdminFinanceController,
  AdminRefundsController,
  AdminTeamsController,
  AdminUsersController,
  FinanceService,
  RefundService,
} from './operations';
import { OverviewController, OverviewService } from './overview';
import { PlatformSettings, SettingsController } from './settings';
import { StaffController, StaffService } from './staff';
import { AuditController, SystemController } from './system';
import {
  AdminCatalogController,
  AdminVenuesController,
  SlotPlanner,
  VenueApplicationsController,
  VenueReviewService,
} from './venues';

export const adminControllers = [
  AdminAuthController,
  StaffController,
  OverviewController,
  AdminVenuesController,
  AdminCatalogController,
  VenueApplicationsController,
  AdminUsersController,
  AdminTeamsController,
  AdminBookingsController,
  AdminRefundsController,
  AdminFinanceController,
  AdminOffersController,
  OffersController,
  AdminContentController,
  ContentController,
  CampaignsController,
  SettingsController,
  SystemController,
  AuditController,
];
export const adminProviders = [
  AdminAuthService,
  StaffService,
  OverviewService,
  VenueReviewService,
  SlotPlanner,
  RefundService,
  FinanceService,
  OffersService,
  ContentService,
  CampaignService,
  CampaignDispatcher,
  PlatformSettings,
];
