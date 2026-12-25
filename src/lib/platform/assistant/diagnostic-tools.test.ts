import { describe, expect, it } from 'vitest';

import {
  PLATFORM_DIAGNOSTIC_TOOLS,
  isPlatformDiagnosticTool,
} from './diagnostic-tools';
import { DIAGNOSTICS, DIAGNOSTIC_DESCRIPTIONS } from './diagnostics';

describe('catálogo de diagnósticos (A-8)', () => {
  it('tem exatamente as sete ferramentas, na ordem do catálogo', () => {
    expect([...PLATFORM_DIAGNOSTIC_TOOLS]).toEqual([
      'get_plan_and_usage',
      'get_channels_status',
      'get_templates_status',
      'get_scheduler_status',
      'get_recent_broadcast_failures',
      'get_recent_automation_failures',
      'get_flow_status',
    ]);
  });

  it('reconhece só nomes do catálogo (search_knowledge fica fora)', () => {
    for (const name of PLATFORM_DIAGNOSTIC_TOOLS) {
      expect(isPlatformDiagnosticTool(name)).toBe(true);
    }
    expect(isPlatformDiagnosticTool('search_knowledge')).toBe(false);
    expect(isPlatformDiagnosticTool('update_contact_fields')).toBe(false);
    expect(isPlatformDiagnosticTool('')).toBe(false);
  });

  it('cada nome tem implementação e descrição', () => {
    expect(Object.keys(DIAGNOSTICS).sort()).toEqual(
      [...PLATFORM_DIAGNOSTIC_TOOLS].sort()
    );
    expect(Object.keys(DIAGNOSTIC_DESCRIPTIONS).sort()).toEqual(
      [...PLATFORM_DIAGNOSTIC_TOOLS].sort()
    );
  });
});
