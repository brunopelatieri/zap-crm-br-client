import type { PlatformDiagnosticTool } from '../diagnostic-tools';
import { getRecentAutomationFailures } from './automation-failures';
import { getRecentBroadcastFailures } from './broadcast-failures';
import { getChannelsStatus } from './channels';
import { getFlowStatus } from './flows';
import { getPlanAndUsage } from './plan-and-usage';
import { getSchedulerStatus } from './scheduler';
import { getTemplatesStatus } from './templates';
import type { DiagnosticFn } from './types';

export type {
  DiagnosticContext,
  DiagnosticFn,
  DiagnosticResult,
} from './types';

/** Uma função por nome do catálogo (A-8). Exaustivo por tipo. */
export const DIAGNOSTICS: Readonly<
  Record<PlatformDiagnosticTool, DiagnosticFn>
> = Object.freeze({
  get_plan_and_usage: getPlanAndUsage,
  get_channels_status: getChannelsStatus,
  get_templates_status: getTemplatesStatus,
  get_scheduler_status: getSchedulerStatus,
  get_recent_broadcast_failures: getRecentBroadcastFailures,
  get_recent_automation_failures: getRecentAutomationFailures,
  get_flow_status: getFlowStatus,
});

/** Descrição em inglês (lida pelo modelo) de cada diagnóstico. */
export const DIAGNOSTIC_DESCRIPTIONS: Readonly<
  Record<PlatformDiagnosticTool, string>
> = Object.freeze({
  get_plan_and_usage:
    "Read the user's own account plan: plan name, subscription status and dates, which features are on, and usage against each quota.",
  get_channels_status:
    "Read the state of the user's own WhatsApp channels: type, connection status, default channel, minutes since last signal and the status detail.",
  get_templates_status:
    "Read the user's own WhatsApp message templates: counts by status and category, and the templates that are not approved with the rejection reason.",
  get_scheduler_status:
    "Check whether the user's own scheduled broadcasts are overdue or stuck, upcoming broadcasts and active time-based automations.",
  get_recent_broadcast_failures:
    "Read the user's own broadcasts with failures in the last 30 days: counters and the most common error messages.",
  get_recent_automation_failures:
    "Read the user's own automation runs that failed or partially failed in the last 30 days, with the error message.",
  get_flow_status:
    "Read the user's own conversation flows (the visual chatbot, not automations): how many are draft, active or archived, when each active one last ran, and the runs that failed in the last 30 days with a reason code.",
});
