/**
 * Catalogo das ferramentas de diagnostico do assistente da plataforma
 * (SPEC 091 A-8). Fonte unica de nomes: o console (F2) lista e liga ou
 * desliga; o widget (F3) executa. Todas sao SOMENTE LEITURA e rodam com a
 * sessao do usuario (RLS), nunca com service_role.
 */
export const PLATFORM_DIAGNOSTIC_TOOLS = [
  'get_plan_and_usage',
  'get_channels_status',
  'get_templates_status',
  'get_scheduler_status',
  'get_recent_broadcast_failures',
  'get_recent_automation_failures',
  // SPEC 093 F5 (D-4). Nasce desligada, como as outras.
  'get_flow_status',
] as const;

export type PlatformDiagnosticTool = (typeof PLATFORM_DIAGNOSTIC_TOOLS)[number];

export function isPlatformDiagnosticTool(
  name: string
): name is PlatformDiagnosticTool {
  return (PLATFORM_DIAGNOSTIC_TOOLS as readonly string[]).includes(name);
}
