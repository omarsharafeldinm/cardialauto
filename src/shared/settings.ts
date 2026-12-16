import { DEFAULT_RATING_WEIGHTS, type RatingWeights } from './analytics.js';
import { DEFAULT_EXTERNAL_DESIGN, DEFAULT_INTERNAL_DESIGN, type CarrierDesign } from './carrier.js';

/**
 * Every runtime setting of the app. All of these are editable from the UI and stored in the
 * database; secrets are encrypted at rest and never sent back to the browser in clear text.
 */

export interface ReportColors {
  headerBg: string;
  headerText: string;
  atBranch: string;
  completed: string;
  rejected: string;
  totalBg: string;
  border: string;
  pageBg: string;
  text: string;
  accent: string;
}

export interface ReportLabels {
  branch: string;
  region: string;
  atBranch: string;
  completed: string;
  rejected: string;
  supervisor: string;
  total: string;
}

export interface AppSettings {
  'general.appName': string;
  'general.companyName': string;
  'general.timezone': string;
  'general.defaultLanguage': 'ar' | 'en';

  'oto.enabled': boolean;
  'oto.baseUrl': string;
  'oto.refreshToken': string;
  'oto.historyTimezone': string;
  'oto.pollIntervalMinutes': number;
  'oto.lookbackDays': number;
  'oto.requestDelayMs': number;
  'oto.historyBatchSize': number;
  'oto.webhookSecret': string;
  'oto.webhookAuthKey': string;
  'oto.publicBaseUrl': string;

  'gowa.baseUrl': string;
  'gowa.username': string;
  'gowa.password': string;
  'gowa.deviceId': string;
  'gowa.sendDelayMs': number;
  'gowa.compress': boolean;

  'schedule.enabled': boolean;
  'schedule.intervalMinutes': number;
  'schedule.minuteOffset': number;
  'schedule.activeFrom': string;
  'schedule.activeTo': string;
  'schedule.days': number[];
  /** Times of day when no report is sent, e.g. [{ from: '13:00', to: '16:00' }]. */
  'schedule.holdPeriods': { from: string; to: string }[];
  'schedule.catchupMinutes': number;
  'schedule.refreshBeforeRun': boolean;

  'metrics.atBranchStatuses': string[];
  'metrics.completedStatuses': string[];
  'metrics.rejectedStatuses': string[];
  'metrics.completedWindowStart': string;
  'metrics.rejectedWindowStart': string;

  'report.templateId': string;
  'report.font': string;
  'report.hideZeroRows': boolean;
  'report.showLogo': boolean;
  'report.showSupervisor': boolean;
  /** Render every text in the report images in bold. */
  'report.boldText': boolean;
  'report.includeEmptyRegions': boolean;
  /** Send order: the summary image first or last; regions follow the region order. */
  'report.summaryPosition': 'first' | 'last' | 'none';
  'report.emptyMessage': string;
  'report.summaryTitle': string;
  'report.regionTitle': string;
  'report.footerText': string;
  'report.sendCaption': boolean;
  'report.captionTemplate': string;
  'report.colors': Partial<ReportColors>;
  'report.labels': ReportLabels;
  'report.retentionDays': number;

  /** Analytics targets and the delivery-company rating weights. */
  'analytics.deliveryTargetHours': number;
  'analytics.stuckHours': number;
  'analytics.prepTargetHours': number;
  'analytics.minVolume': number;
  'analytics.ratingWeights': RatingWeights;

  'alerts.enabled': boolean;
  'alerts.adminJid': string;

  /** Daily delivery-company (carrier) pickup reports. */
  'carrier.enabled': boolean;
  'carrier.time': string;
  'carrier.days': number[];
  /** Days of modified orders pulled from OTO every morning. */
  'carrier.lookbackDays': number;
  /** Automatic full fetch (every order of carrier.fullFetchDays with its complete history). */
  'carrier.fullFetchEnabled': boolean;
  'carrier.fullFetchTime': string;
  'carrier.fullFetchDays': number;
  /** Statuses of open orders (picked up, in transit, out for delivery…) fetched on every extraction. */
  'carrier.openStatuses': string[];
  'carrier.trendDays': number;
  'carrier.slaHours': number;
  /** Shipments created after this time are expected to be collected the next day. */
  'carrier.cutoff': string;
  'carrier.awaitingStatuses': string[];
  'carrier.collectedStatuses': string[];
  'carrier.canceledStatuses': string[];
  /** E-mail each delivery company its own (external) report. */
  'carrier.sendExternal': boolean;
  /** E-mail Cardial's internal report (all companies) to carrier.internalEmails. */
  'carrier.sendInternal': boolean;
  'carrier.attachExcel': boolean;
  'carrier.attachPdf': boolean;
  'carrier.emailSubject': string;
  'carrier.internalSubject': string;
  /** Internal report recipients (comma-separated e-mails). */
  'carrier.internalEmails': string;
  'carrier.externalDesign': CarrierDesign;
  'carrier.internalDesign': CarrierDesign;
  'carrier.retentionDays': number;

  'brevo.apiKey': string;
  'brevo.baseUrl': string;
  'brevo.senderEmail': string;
  'brevo.senderName': string;
  'brevo.replyTo': string;
  /** Added in CC to every carrier report (comma-separated). */
  'brevo.defaultCc': string;
}

export type SettingKey = keyof AppSettings;

export const SECRET_KEYS: SettingKey[] = ['oto.refreshToken', 'oto.webhookSecret', 'oto.webhookAuthKey', 'gowa.password', 'brevo.apiKey'];

export const DEFAULT_SETTINGS: AppSettings = {
  'general.appName': 'Cardial SCM Automation',
  'general.companyName': 'Cardial',
  'general.timezone': 'Asia/Riyadh',
  'general.defaultLanguage': 'ar',

  'oto.enabled': true,
  'oto.baseUrl': 'https://api.tryoto.com/rest/v2',
  'oto.refreshToken': '',
  'oto.historyTimezone': 'UTC',
  'oto.pollIntervalMinutes': 15,
  'oto.lookbackDays': 2,
  'oto.requestDelayMs': 300,
  'oto.historyBatchSize': 50,
  'oto.webhookSecret': '',
  'oto.webhookAuthKey': '',
  'oto.publicBaseUrl': '',

  'gowa.baseUrl': '',
  'gowa.username': '',
  'gowa.password': '',
  'gowa.deviceId': '',
  'gowa.sendDelayMs': 2000,
  'gowa.compress': false,

  'schedule.enabled': false,
  'schedule.intervalMinutes': 60,
  'schedule.minuteOffset': 0,
  'schedule.activeFrom': '09:00',
  'schedule.activeTo': '23:00',
  'schedule.days': [0, 1, 2, 3, 4, 5, 6],
  'schedule.holdPeriods': [],
  'schedule.catchupMinutes': 90,
  'schedule.refreshBeforeRun': true,

  // Pending orders sitting at a branch, the shipments branches create from them, and rejections —
  // confirmed against the live OTO order history.
  'metrics.atBranchStatuses': ['branchAssigned'],
  'metrics.completedStatuses': ['searchingDriver', 'shipmentCreated'],
  'metrics.rejectedStatuses': ['notAvailableBR'],
  'metrics.completedWindowStart': '00:00',
  'metrics.rejectedWindowStart': '08:00',

  'report.templateId': 'classic',
  'report.font': 'ibm-plex-sans-arabic',
  'report.hideZeroRows': true,
  'report.showLogo': true,
  'report.showSupervisor': true,
  'report.boldText': false,
  'report.includeEmptyRegions': true,
  'report.summaryPosition': 'first',
  'report.emptyMessage': 'لا توجد حركة حتى الآن',
  'report.summaryTitle': 'منجز {completedStart} - مرفوض {rejectedStart} - حتى {time}',
  'report.regionTitle': '{region}',
  'report.footerText': '{date} · {time}',
  'report.sendCaption': true,
  'report.captionTemplate': '📊 {title}\nفي الفرع {atBranch} · المنجز {completed} · المرفوض {rejected}',
  'report.colors': {},
  'report.labels': {
    branch: 'الفرع',
    region: 'الإقليم',
    atBranch: 'في الفرع {time}',
    completed: 'المنجز المرصود',
    rejected: 'المرفوض المرصود',
    supervisor: 'المشرف',
    total: 'الإجمالي',
  },
  'report.retentionDays': 30,

  'analytics.deliveryTargetHours': 72,
  'analytics.stuckHours': 48,
  'analytics.prepTargetHours': 4,
  'analytics.minVolume': 20,
  'analytics.ratingWeights': DEFAULT_RATING_WEIGHTS,

  'alerts.enabled': true,
  'alerts.adminJid': '',

  'carrier.enabled': true,
  'carrier.time': '08:30',
  'carrier.days': [0, 1, 2, 3, 4, 5, 6],
  'carrier.lookbackDays': 10,
  'carrier.fullFetchEnabled': true,
  'carrier.fullFetchTime': '06:00',
  'carrier.fullFetchDays': 30,
  'carrier.openStatuses': [
    'pickedUp', 'arrivedOriginTerminal', 'arrivedTerminal', 'departedTerminal', 'inTransit', 'shipmentInProgress', 'arrivedDestinationTerminal',
    'arrivedDestination', 'outForDelivery', 'undeliveredAttempt', 'shipmentOnHold', 'heldForPickup', 'returnProcessing',
  ],
  'carrier.trendDays': 7,
  'carrier.slaHours': 24,
  'carrier.cutoff': '16:00',
  // Statuses confirmed against the live OTO history: a shipment waits for the driver in
  // searchingDriver / shipmentCreated, and the first pickedUp (or any later transit status) is
  // the collection time.
  'carrier.awaitingStatuses': ['searchingDriver', 'shipmentCreated', 'goingToPickup', 'arrivedPickup', 'pickupAttemted', 'pickupAttempted'],
  'carrier.collectedStatuses': [
    'pickedUp', 'arrivedOriginTerminal', 'arrivedTerminal', 'departedTerminal', 'inTransit', 'shipmentInProgress', 'arrivedDestinationTerminal',
    'arrivedDestination', 'outForDelivery', 'undeliveredAttempt', 'shipmentOnHold', 'heldForPickup', 'delivered', 'returnProcessing', 'returned',
  ],
  'carrier.canceledStatuses': ['canceled', 'shipmentCanceled', 'deleted', 'shipmentOnHoldToCancel'],
  'carrier.sendExternal': true,
  'carrier.sendInternal': true,
  'carrier.attachExcel': true,
  'carrier.attachPdf': false,
  'carrier.emailSubject': 'تقرير استلام الشحنات — {company} — {date}',
  'carrier.internalSubject': 'التقرير الداخلي لاستلام الشحنات — {date}',
  'carrier.internalEmails': '',
  'carrier.externalDesign': DEFAULT_EXTERNAL_DESIGN,
  'carrier.internalDesign': DEFAULT_INTERNAL_DESIGN,
  'carrier.retentionDays': 120,

  'brevo.apiKey': '',
  'brevo.baseUrl': 'https://api.brevo.com/v3',
  'brevo.senderEmail': '',
  'brevo.senderName': 'Cardial SCM',
  'brevo.replyTo': '',
  'brevo.defaultCc': '',
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as SettingKey[];

/** Value returned to the browser for a secret: never the secret itself. */
export interface MaskedSecret {
  __secret: true;
  isSet: boolean;
  hint: string;
}

export type PublicSettings = { [K in SettingKey]: AppSettings[K] | MaskedSecret };
