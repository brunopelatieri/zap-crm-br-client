import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// SPEC 091 S-2: `generateReply` ganhou `limits` OPCIONAL para o assistente da
// plataforma apertar o laço. Sem ele, o agente das contas tem de receber
// exatamente os limites de sempre (o mesmo objeto, chave por chave).

const h = vi.hoisted(() => ({ limits: [] as unknown[] }));
vi.mock('./agent-loop', async (orig) => {
  const actual = await orig<typeof import('./agent-loop')>();
  return {
    ...actual,
    runAgentTurn: vi.fn(async (args: { limits: unknown }) => {
      h.limits.push(args.limits);
      return {
        text: 'ok',
        usage: null,
        steps: 1,
        toolCalls: [],
        sources: [],
        stopReason: 'final',
      };
    }),
  };
});

import { DEFAULT_AGENT_LIMITS, MAX_CALLS_PER_TURN } from './agent-loop';
import { aiRequestTimeoutMs } from './defaults';
import { agentLimitsFor, generateReply } from './generate';
import type { AiConfig } from './types';
import type { AgentTool, ToolContext } from './tools/types';

const CONFIG: AiConfig = {
  provider: 'openrouter',
  model: 'm',
  apiKey: 'k',
  systemPrompt: null,
  isActive: true,
  autoReplyEnabled: false,
  autoReplyMaxPerConversation: 1,
  handoffAgentId: null,
  embeddingsTarget: null,
  providerOptions: { denyDataCollection: false },
};
const TOOL = { spec: { name: 't' } } as unknown as AgentTool;
const CTX = {
  db: {} as SupabaseClient,
  turnState: {},
} as unknown as ToolContext;

beforeEach(() => {
  h.limits = [];
});

describe('agentLimitsFor', () => {
  it('sem override: idêntico ao que o agente das contas sempre recebeu', () => {
    expect(agentLimitsFor(5000)).toStrictEqual({
      ...DEFAULT_AGENT_LIMITS,
      callTimeoutMs: 5000,
    });
    expect(agentLimitsFor(5000, {})).toStrictEqual({
      ...DEFAULT_AGENT_LIMITS,
      callTimeoutMs: 5000,
    });
  });

  it('override só abaixa; maior, zero, negativo ou fracionário é ignorado', () => {
    expect(
      agentLimitsFor(5000, { maxSteps: 3, maxCallsPerTurn: 3 })
    ).toStrictEqual({
      ...DEFAULT_AGENT_LIMITS,
      callTimeoutMs: 5000,
      maxSteps: 3,
      maxCallsPerTurn: 3,
    });
    expect(
      agentLimitsFor(5000, {
        maxSteps: 99,
        maxCallsPerStep: 0,
        maxCallsPerTurn: MAX_CALLS_PER_TURN + 1,
      })
    ).toStrictEqual({ ...DEFAULT_AGENT_LIMITS, callTimeoutMs: 5000 });
    expect(
      agentLimitsFor(5000, { maxSteps: -1, maxCallsPerStep: 2.5 })
    ).toStrictEqual({ ...DEFAULT_AGENT_LIMITS, callTimeoutMs: 5000 });
  });
});

describe('generateReply com ferramentas', () => {
  it('sem `limits` (agente das contas): o laço recebe os limites de sempre', async () => {
    await generateReply({
      config: CONFIG,
      systemPrompt: 's',
      messages: [{ role: 'user', content: 'oi' }],
      tools: [TOOL],
      toolContext: CTX,
    });
    expect(h.limits[0]).toStrictEqual({
      ...DEFAULT_AGENT_LIMITS,
      callTimeoutMs: aiRequestTimeoutMs(),
    });
  });

  it('com `limits` (assistente da plataforma): 3 passos e 3 chamadas', async () => {
    await generateReply({
      config: CONFIG,
      systemPrompt: 's',
      messages: [{ role: 'user', content: 'oi' }],
      tools: [TOOL],
      toolContext: CTX,
      limits: { maxSteps: 3, maxCallsPerTurn: 3 },
    });
    expect(h.limits[0]).toMatchObject({ maxSteps: 3, maxCallsPerTurn: 3 });
  });
});
