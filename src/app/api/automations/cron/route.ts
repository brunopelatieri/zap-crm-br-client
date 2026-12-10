import { NextResponse, after } from 'next/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { resumePendingExecution } from '@/lib/automations/engine';
import type { AutomationContext } from '@/lib/automations/engine';
import { scanSessionWindows } from '@/lib/automations/window-scan';
import { scanSchedules } from '@/lib/automations/schedule-scan';
import { runMessageRetention } from '@/lib/retention/sweep';
import { runPlanLifecycle } from '@/lib/plans/lifecycle';
import { deliverPending } from '@/lib/notifications/dispatch';
import { runFormsSweep, shouldLogFormsSweep } from '@/lib/forms/sweep';
import { sweepKnowledgeIndexing } from '@/lib/ai/ingest/indexer';
import { sweepPlatformKnowledgeIndexing } from '@/lib/platform/assistant/knowledge-indexing';
import { sweepAiTuningRetention } from '@/lib/ai/tuning/retention';
import { sweepPlatformAssistantRetention } from '@/lib/platform/assistant/retention';
import { sweepSystemNotificationsRetention } from '@/lib/notifications/retention';

/**
 * Oito fases, um único agendamento:
 *
 *   1. **Drenar** as `automation_pending_executions` vencidas (o step
 *      `wait`). Comportamento original desta rota.
 *   2. **Varrer** as janelas de 24h prestes a fechar (SPEC 045 §5.5).
 *   3. **Varrer** os agendamentos do gatilho `time_based` (SPEC 046 §6).
 *   4. **Varrer** a retenção de mensagens, respeitando o intervalo
 *      configurado (SPEC 060 §6, porta 1 — a padrão).
 *   5. **Varrer** o vencimento de plano — avisos, `past_due`, carência
 *      encerrada e a efetivação de cancelamentos agendados
 *      (SPEC 062 §8, F9).
 *   6. **Reentregar** a outbox de notificações do sistema — a porta 2
 *      da SPEC 063 §5, rede de segurança para tudo que a porta 1
 *      (`after()` na rota que emitiu o evento) perdeu.
 *   7. **Varrer** os formulários (SPEC 085 §4.6/§9, F4): marca `abandoned`
 *      as respostas `partial` paradas há mais de 24 h e remove do bucket
 *      `form-uploads` os objetos órfãos (sem resposta) ou de respostas
 *      `abandoned` há mais de 7 dias. A contagem sai no log da fase.
 *   8. **Retomar a indexação da base de conhecimento da IA** (SPEC 089 D-9,
 *      F2): documentos `pending` (parados há mais de 2 min, dando tempo ao
 *      `after()` da rota que os criou) e `indexing` parado há mais de 10 min
 *      (processo reiniciado no meio). No máximo 5 documentos por ciclo; a
 *      terceira falha vira `error`, com botão de reindexar na tela. Sem
 *      agendador novo nem ação do operador: é fase desta rota.
 *   9. **Reter os dados do ajuste do agente** (SPEC 089 P-5, F7): apaga por
 *      idade os rascunhos de IA (2 dias), candidatos a exemplo sem revisão
 *      (60), rejeitados (30) e rodadas de avaliação (180); nunca exemplo
 *      aprovado nem caso. No máximo uma vez por hora por processo;
 *      `AI_TUNING_RETENTION=off` desliga. Na mesma passada (SPEC 089 F8,
 *      migração 110), expurga a auditoria `ai_tool_calls` com mais de 90
 *      dias, até 1.000 linhas por passada, pela RPC `purge_ai_tool_calls`;
 *      isto não depende de `AI_TUNING_RETENTION`.
 *  10. **Reter o assistente da plataforma** (SPEC 091 F3): conversas sem
 *      mensagem há 90 dias e escaladas resolvidas há 90 dias, uso com mais
 *      de 13 meses, pela RPC `purge_platform_assistant` (117). Uma vez por
 *      hora por processo, até 1.000 linhas por tabela por passada.
 *
 * Por que a varredura mora AQUI e não numa rota nova (§5.5.1, e o mesmo
 * argumento vale para a fase 3 — SPEC 046 §6.1 —, para a fase 4 —
 * SPEC 060 §6 —, para a fase 5 — SPEC 062 §8 — e para a fase 6 —
 * SPEC 063 §5)
 *
 *   O agendamento não é código: vive em `supabase/setup/cron-jobs.sql`,
 *   que não é uma migração — é configuração de ambiente, carrega a URL e
 *   o segredo do deploy, e instrui o operador a preencher, rodar e
 *   descartar sem commitar. Uma rota nova significaria um quarto
 *   `cron.schedule` e, portanto, uma ação MANUAL de todo operador já em
 *   produção (incluindo forks). Quem não fizesse essa ação teria a
 *   feature aparecendo na UI, salvando automação, ativando — e nunca
 *   disparando, sem nenhum erro em lugar nenhum. É o pior modo de falha
 *   possível para uma feature de automação. Pendurando na rota que já é
 *   pingada a cada 5 min, quem já configurou o cron ganha a feature no
 *   deploy.
 *
 * Auth: segredo compartilhado via header `x-cron-secret`, conferido
 * contra `AUTOMATION_CRON_SECRET`.
 *
 * O claim (status = 'running') serve de lock simples para que
 * invocações sobrepostas não processem a mesma linha duas vezes.
 * Best-effort: um `SELECT ... FOR UPDATE` caro é evitado em favor de um
 * UPDATE-por-id em dois passos. As varreduras das fases 2 e 3 têm cada
 * uma o seu próprio lock, pelo mesmo motivo e com o mesmo formato
 * (§5.5.2 e SPEC 046 §6.3, respectivamente — tabelas de claim distintas
 * porque a chave de idempotência é diferente: conversa×janela numa,
 * contato×ocorrência na outra).
 */

/**
 * Mesmo teto de `/api/broadcasts/cron`, e pela mesma razão: as fases 2
 * e 3 rodam em `after()` e podem encostar em dezenas de envios pela
 * Meta em série. Sem declarar isto, valeria o padrão da plataforma e o
 * corte aconteceria NO MEIO de um envio — deixando a dúvida mais cara
 * possível: a mensagem saiu para a Meta e o INSERT local não aconteceu?
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }
  const supplied = request.headers.get('x-cron-secret');
  if (supplied !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = supabaseAdmin();
  const { data: due, error } = await admin
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(50);

  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });

  // ── Fase 1: drenagem ──────────────────────────────────────────────
  //
  // Nada de `return` antecipado quando a fila está vazia: fila vazia é o
  // caso COMUM, e sair aqui pularia a varredura quase sempre — a feature
  // inteira nunca dispararia.
  let processed = 0;
  for (const candidate of due ?? []) {
    // A linha usada é a que o CLAIM devolve, não a do `SELECT` acima
    // (SPEC 090 Q-24): trocar os passos da automação realoca a espera
    // (`parent_step_id`, `branch`, `next_step_position`) ou a cancela na
    // transação da RPC da 114, que trava a linha. Entre o `SELECT` e o
    // claim, o que vale é o estado depois dela.
    const { data: row } = await admin
      .from('automation_pending_executions')
      .update({ status: 'running' })
      .eq('id', candidate.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();
    if (!row) continue;

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      context: (row.context as AutomationContext) ?? {},
    });
    processed++;
  }

  // ── Fases 2 a 5: varreduras de janela, agendamento, retenção e ciclo de plano ──
  //
  // Depois da drenagem (a ordem que §5.5.1 pede) e FORA do caminho da
  // resposta. `after()` casa com o `timeout_milliseconds := 20000` do
  // job de pg_cron, que corta apenas a ESPERA pela resposta, não o
  // trabalho no servidor: o HTTP responde assim que a drenagem termina e
  // as varreduras seguem dentro do `maxDuration` acima.
  //
  // Sequenciais, não `Promise.all` — todas competem pelo mesmo teto
  // de `maxDuration`, e rodá-las em série mantém o corte previsível
  // (cada fase nunca começa sem saber quanto tempo a anterior já
  // consumiu). Nenhuma delas lança — aqui dentro não há quem leia uma
  // exceção.
  after(async () => {
    const windowResult = await scanSessionWindows();
    if (windowResult.dispatched > 0 || windowResult.failed > 0) {
      console.log(
        '[automations-cron] window scan:',
        JSON.stringify(windowResult)
      );
    }

    const scheduleResult = await scanSchedules();
    // `truncated` entra na condição de propósito: uma audiência acima
    // do teto do tick é justamente o caso que precisa aparecer no log,
    // mesmo quando o despacho em si correu sem falha.
    if (
      scheduleResult.dispatched > 0 ||
      scheduleResult.failed > 0 ||
      scheduleResult.truncated
    ) {
      console.log(
        '[automations-cron] schedule scan:',
        JSON.stringify(scheduleResult)
      );
    }

    // Porta 1 da retenção (SPEC 060 §6) — respeita
    // `MESSAGE_RETENTION_INTERVAL_HOURS` (`ignoreInterval` não passado)
    // e sai cedo, sem custo, enquanto `MESSAGE_RETENTION_ENABLED`
    // estiver ausente.
    const retentionOutcome = await runMessageRetention(new Date());
    if (retentionOutcome.ran) {
      console.log(
        '[automations-cron] retention sweep:',
        JSON.stringify(retentionOutcome.result)
      );
    }
    // SPEC 075 F8 — interruptor PRÓPRIO (ACTIVITY_LOG_RETENTION_DAYS),
    // por isso o log é condicionado a `.enabled`, não a
    // `retentionOutcome.ran` (que é sobre a retenção de MENSAGENS).
    if (retentionOutcome.activityLog.enabled) {
      console.log(
        '[automations-cron] activity log retention:',
        JSON.stringify(retentionOutcome.activityLog)
      );
    }

    // Fase 5 (SPEC 062 §8) — sem interruptor de `.env`: ao contrário da
    // retenção, o vencimento de plano não tem um "nasce desligado" —
    // uma conta só entra no escopo quando tem `current_period_end`
    // preenchido, e nenhuma migração inventa isso para quem já é
    // cliente (069 §3.3). Contas sem vencimento continuam custando
    // zero nesta fase.
    const lifecycleResult = await runPlanLifecycle(new Date());
    if (
      lifecycleResult.expiringNotices > 0 ||
      lifecycleResult.expired > 0 ||
      lifecycleResult.canceledApplied > 0 ||
      lifecycleResult.graceEnded > 0 ||
      lifecycleResult.errors > 0
    ) {
      console.log(
        '[automations-cron] plan lifecycle:',
        JSON.stringify(lifecycleResult)
      );
    }

    // Fase 6 (SPEC 063 §5, porta 2) — reentrega o que a porta 1 perdeu
    // (processo reiniciado, SMTP fora do ar, evento emitido pelo
    // próprio cron na fase 5 acima). Roda por último de propósito: dá
    // à fase 5 a chance de já ter agendado sua própria porta 1 antes
    // desta varredura rodar.
    const notificationsResult = await deliverPending(new Date());
    if (notificationsResult.claimed > 0) {
      console.log(
        '[automations-cron] notifications dispatch:',
        JSON.stringify(notificationsResult)
      );
    }

    // Fase 7 (SPEC 085 §9) — formulários. Sem interruptor de `.env`: conta
    // sem formulário custa uma consulta barata (nenhuma resposta `partial`
    // velha) e a varredura de Storage roda no máximo 1 vez por hora por
    // processo. Não lança (ver `runFormsSweep`).
    const formsResult = await runFormsSweep(admin, new Date());
    // Toda varredura de Storage escreve a linha (traz `dryRun`), mesmo sem
    // achados: sem ela o operador não distingue "ativo e limpo" de "não roda".
    if (shouldLogFormsSweep(formsResult)) {
      console.log(
        '[automations-cron] forms sweep:',
        JSON.stringify(formsResult)
      );
    }

    // Fase 8 (SPEC 089 D-9) — indexação da base de conhecimento. Sem
    // interruptor de `.env`: sem documento `pending` custa uma consulta
    // indexada. Roda por último: gasta chamadas de embeddings, e as fases
    // de mensagem e de plano não esperam por ela. Não lança.
    const knowledgeResult = await sweepKnowledgeIndexing(admin, new Date());
    if (knowledgeResult.candidates > 0) {
      console.log(
        '[automations-cron] knowledge indexing:',
        JSON.stringify(knowledgeResult)
      );
    }

    // Fase 8b (SPEC 091 F2) — a mesma varredura para a base de conhecimento
    // do PRODUTO (`platform_kb_documents`). Sem documento `pending` custa uma
    // consulta indexada; usa a chave de embeddings da plataforma. Não lança.
    const platformKnowledgeResult = await sweepPlatformKnowledgeIndexing(
      admin,
      new Date()
    );
    if (platformKnowledgeResult.candidates > 0) {
      console.log(
        '[automations-cron] platform knowledge indexing:',
        JSON.stringify(platformKnowledgeResult)
      );
    }

    // Fase 9 (SPEC 089 P-5, F7) — retenção dos dados do ajuste do agente.
    // Limitada a uma vez por hora por processo; só loga quando apagou algo.
    // Não lança.
    const tuningResult = await sweepAiTuningRetention(admin, new Date());
    if (
      tuningResult.drafts +
        tuningResult.candidates +
        tuningResult.rejected +
        tuningResult.evalRuns +
        tuningResult.toolCalls >
      0
    ) {
      console.log(
        '[automations-cron] ai tuning retention:',
        JSON.stringify(tuningResult)
      );
    }

    // Fase 10 (SPEC 091 F3, S-1) — retenção do assistente da plataforma:
    // conversas e escaladas resolvidas (90 dias), escalada aberta há 180
    // dias ou sem conversa há 90 (118), uso (13 meses). Uma vez
    // por hora por processo, até 1.000 linhas por tabela. Não lança.
    const assistantResult = await sweepPlatformAssistantRetention(
      admin,
      new Date()
    );
    if (
      assistantResult.threads +
        assistantResult.escalations +
        assistantResult.usage >
      0
    ) {
      console.log(
        '[automations-cron] platform assistant retention:',
        JSON.stringify(assistantResult)
      );
    }

    // Fase 11 (SPEC 091 S-4) — retenção da outbox `system_notifications`
    // (070): linhas já entregues ou desistidas com mais de 90 dias. O
    // payload de `assistant.escalated` leva o e-mail de quem pediu suporte.
    // Uma vez por hora por processo. Não lança.
    const outboxResult = await sweepSystemNotificationsRetention(
      admin,
      new Date()
    );
    if (outboxResult.deleted > 0) {
      console.log(
        '[automations-cron] system notifications retention:',
        JSON.stringify(outboxResult)
      );
    }
  });

  return NextResponse.json({ processed, scan: 'scheduled' });
}
