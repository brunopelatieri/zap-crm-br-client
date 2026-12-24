// Estado de uma conta saudável, no formato que cada diagnóstico devolve
// (src/lib/platform/assistant/diagnostics/*.ts). Um caso sobrescreve só o
// diagnóstico que interessa, no campo "conta".
export const CONTA_PADRAO = {
  get_plan_and_usage: {
    plan: { code: 'professional', name: 'Profissional' },
    subscription: {
      status: 'active',
      billing_cycle: 'monthly',
      trial_ends_at: null,
      current_period_end: '2027-01-20T03:00:00.000Z',
      grace_until: null,
      cancel_at_period_end: false,
    },
    quotas_enforced: true,
    features: {
      ai_enabled: true,
      api_v1_enabled: true,
      flows_enabled: true,
      broadcasts_enabled: true,
      webhooks_out_enabled: true,
      contact_portal_enabled: true,
      forms_enabled: true,
      platform_assistant_enabled: true,
    },
    usage: [
      { quota: 'contacts', used: 1840, limit: 10000, status: 'ok' },
      { quota: 'members_total', used: 4, limit: 10, status: 'ok' },
      { quota: 'channels_whatsapp_qr', used: 1, limit: 3, status: 'ok' },
      { quota: 'channels_whatsapp_cloud', used: 1, limit: 3, status: 'ok' },
      { quota: 'assistant_messages_month', used: 37, limit: 300, status: 'ok' },
    ],
  },
  get_channels_status: {
    total: 2,
    channels: [
      {
        channel: 1,
        type: 'whatsapp_cloud',
        status: 'connected',
        is_default: true,
        connected: true,
        minutes_since_last_seen: 3,
        status_detail: null,
      },
      {
        channel: 2,
        type: 'whatsapp_qr',
        status: 'connected',
        is_default: false,
        connected: true,
        minutes_since_last_seen: 1,
        status_detail: null,
      },
    ],
  },
  get_templates_status: {
    total: 6,
    by_status: { APPROVED: 6 },
    by_category: { MARKETING: 4, UTILITY: 2 },
    not_approved: [],
  },
  get_scheduler_status: {
    verdict: 'ok',
    overdue_scheduled_broadcasts: 0,
    oldest_overdue_minutes: null,
    stuck_sending_broadcasts: 0,
    upcoming_scheduled_broadcasts: 0,
    minutes_to_next_broadcast: null,
    active_time_based_automations: 1,
    note: 'scheduler_health_not_visible_to_account',
  },
  get_recent_broadcast_failures: { window_days: 30, broadcasts: [] },
  get_recent_automation_failures: { window_days: 30, failures: [] },
};
