// ============================================================
// Ferramentas do assistente da plataforma num turno (SPEC 091 A-8).
//
//   * `search_knowledge` — busca nos guias do PRODUTO (`platform_kb_*`,
//     filtro de público pelo plano da conta). Sempre ligada (decisão 4 do
//     controle); fecha sobre a store da plataforma e o `planCode` do claim.
//   * os diagnósticos do catálogo (`diagnostic-tools.ts`) que o proprietário
//     ligou em `platform_assistant_tools` (ausente = desligado).
//
// Nenhum esquema tem campo: o modelo não escolhe conta, usuário, canal nem
// nada. `parse` descarta qualquer chave que vier (um `account_id` injetado
// por documento ou mensagem é ignorado), e o handler lê `ctx.db` (cliente
// da SESSÃO) e `ctx.accountId` (da sessão), montados pelo turno. Todo
// resultado de diagnóstico é mascarado antes de ir ao modelo. O registro aberto
// na tela (SPEC 093 E-11) chega por fora do modelo, já conferido como uuid.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { KNOWLEDGE_TOP_K } from '@/lib/ai/defaults';
import { platformKnowledgeStore } from '@/lib/ai/platform-store';
import { asObject, readString } from '@/lib/ai/tools/input';
import type { AgentTool } from '@/lib/ai/tools/types';
import type { EmbeddingsTarget, KnowledgeSource } from '@/lib/ai/types';

import type { CitationRegistry } from './citations';
import {
  PLATFORM_DIAGNOSTIC_TOOLS,
  isPlatformDiagnosticTool,
  type PlatformDiagnosticTool,
} from './diagnostic-tools';
import { DIAGNOSTICS, DIAGNOSTIC_DESCRIPTIONS } from './diagnostics';
import { maskToolResult } from './mask';
import type { ScreenModule, ScreenRefs } from './screen/catalog';
import type { RecordRegistry } from './screen/records';

export const PLATFORM_TOOLS_TABLE = 'platform_assistant_tools';

/** O diagnóstico que descreve o registro aberto em cada módulo de tela. */
export const SCREEN_DIAGNOSTIC: Readonly<
  Record<ScreenModule, PlatformDiagnosticTool | null>
> = Object.freeze({
  shell: null,
  channels: 'get_channels_status',
  broadcast: 'get_recent_broadcast_failures',
  automation: 'get_recent_automation_failures',
  flow: 'get_flow_status',
  templates: 'get_templates_status',
});

/** Os que devolvem apelido para `open_record`. */
export const RECORD_DIAGNOSTICS: readonly PlatformDiagnosticTool[] = [
  'get_recent_broadcast_failures',
  'get_recent_automation_failures',
  'get_flow_status',
];

const SEARCH_QUERY_MAX = 300;
export const SEARCH_TOP_K = 3;

/**
 * Diagnósticos ligados pelo proprietário. Falha de banco = nenhum (fecha):
 * o assistente responde só pela base.
 */
export async function loadEnabledDiagnostics(
  admin: Pick<SupabaseClient, 'from'>
): Promise<PlatformDiagnosticTool[]> {
  try {
    const { data, error } = await admin
      .from(PLATFORM_TOOLS_TABLE)
      .select('tool, enabled')
      .eq('enabled', true);
    if (error) {
      console.error(
        '[platform assistant] tools not loaded:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return [];
    }
    const on = new Set(
      ((data ?? []) as { tool: unknown; enabled: unknown }[])
        .filter((r) => r.enabled === true && typeof r.tool === 'string')
        .map((r) => r.tool as string)
        .filter(isPlatformDiagnosticTool)
    );
    // Ordem do catálogo, não a do banco.
    return PLATFORM_DIAGNOSTIC_TOOLS.filter((t) => on.has(t));
  } catch {
    return [];
  }
}

/** `search_knowledge` sobre os guias do produto. */
export function platformSearchTool(args: {
  admin: SupabaseClient;
  planCode: string | null;
  embeddingsTarget: EmbeddingsTarget | null;
  /** SPEC 093 E-9: continua a numeração dos trechos do prompt. */
  citations?: CitationRegistry | null;
}): AgentTool<{ query: string }> {
  const store = platformKnowledgeStore(args.admin);
  return {
    key: 'search_knowledge',
    description:
      "Search the ZAP CRM BR product guides (how features work, plans, setup, troubleshooting) with a short query in the user's language. Use it before answering any question about the product. Returns matching excerpts, or none.",
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Short search query, in the language the user writes in.',
          maxLength: SEARCH_QUERY_MAX,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    risk: 'read',
    parse(input) {
      const obj = asObject(input);
      if (!obj.ok) return obj;
      const query = readString(obj.value, 'query', {
        required: true,
        max: SEARCH_QUERY_MAX,
      });
      if (!query.ok) return query;
      return { ok: true, value: { query: query.value as string } };
    },
    async handler(_ctx, { query }) {
      const search = await store.search(
        query,
        { embeddingsTarget: args.embeddingsTarget },
        { planCode: args.planCode, k: Math.min(SEARCH_TOP_K, KNOWLEDGE_TOP_K) }
      );
      if (search.searchFailed) return { ok: false, error: 'search_failed' };
      const sources: KnowledgeSource[] = search.hits.map(
        ({ chunkId, documentId, title, score, origin, distance }) => ({
          chunkId,
          documentId,
          title,
          score,
          origin,
          distance,
        })
      );
      return {
        ok: true,
        data: {
          results: search.hits.map((h) => {
            const n = args.citations?.numberFor(h) ?? null;
            return {
              ...(n === null ? {} : { n }),
              title: h.title,
              section: h.heading,
              excerpt: h.content,
            };
          }),
        },
        sources,
      };
    },
  };
}

/** Um diagnóstico do catálogo como `AgentTool` (sem argumento algum). */
export function diagnosticTool(
  name: PlatformDiagnosticTool,
  opts: {
    userName?: string | null;
    now?: () => Date;
    /** SPEC 093 E-11: o registro aberto na tela. */
    refs?: ScreenRefs;
    /** SPEC 093 E-12: apelidos para `open_record`. */
    records?: RecordRegistry | null;
  } = {}
): AgentTool<Record<string, never>> {
  const run = DIAGNOSTICS[name];
  return {
    key: name,
    description: DIAGNOSTIC_DESCRIPTIONS[name],
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    risk: 'read',
    parse(input) {
      // Qualquer argumento é descartado: o alcance vem só da sessão.
      const obj = asObject(input);
      if (!obj.ok) return obj;
      return { ok: true, value: {} };
    },
    async handler(ctx) {
      try {
        const result = await run({
          db: ctx.db,
          accountId: ctx.accountId,
          now: (opts.now ?? (() => new Date()))(),
          ...(opts.refs ? { refs: opts.refs } : {}),
          ...(opts.records ? { aliasFor: opts.records.aliasFor } : {}),
        });
        return {
          ok: true,
          data: maskToolResult(result, { userName: opts.userName }),
        };
      } catch (err) {
        console.error(
          `[platform assistant] diagnostic ${name} failed:`,
          (err as { code?: string } | null)?.code ??
            (err instanceof Error ? err.message : 'unknown')
        );
        return { ok: false, error: 'diagnostic_failed' };
      }
    },
  };
}

/** As ferramentas oferecidas no turno: a busca, depois os diagnósticos ligados. */
export function buildPlatformTools(args: {
  admin: SupabaseClient;
  planCode: string | null;
  embeddingsTarget: EmbeddingsTarget | null;
  enabledDiagnostics: readonly PlatformDiagnosticTool[];
  citations?: CitationRegistry | null;
  userName?: string | null;
  now?: () => Date;
  refs?: ScreenRefs;
  records?: RecordRegistry | null;
}): AgentTool[] {
  return [
    platformSearchTool(args) as AgentTool,
    ...args.enabledDiagnostics.filter(isPlatformDiagnosticTool).map(
      (name) =>
        diagnosticTool(name, {
          userName: args.userName,
          now: args.now,
          refs: args.refs,
          records: args.records,
        }) as AgentTool
    ),
  ];
}
