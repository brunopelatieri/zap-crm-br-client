// POST /api/platform/assistant/eval/run — roda o turno real para até 50 casos
// (SPEC 093 E-20): sem conversa, sem quota de conta, dentro do orçamento
// diário. Corpo { cases: [{ id, messages }], confirm: true,
// prompt_version_id?, plan_code? }. Só no console: não existe em
// `/api/platform/v1` nem no MCP.
import { getLocale, getTranslations } from 'next-intl/server';

import { DEFAULT_LOCALE, isAppLocale } from '@/lib/i18n/locales';
import {
  parseEvalRun,
  runAssistantEval,
} from '@/lib/platform/assistant/admin/eval-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

/** Acima de `EVAL_TIME_BUDGET_MS` mais o pior caso de um turno. */
export const maxDuration = 300;

export function POST(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parseEvalRun(await readJson(request));
      if (!input.ok) return toResponse(input);
      const raw = await getLocale();
      const locale = isAppLocale(raw) ? raw : DEFAULT_LOCALE;
      const t = await getTranslations({ locale, namespace: 'Assistant' });
      return respond(
        await runAssistantEval(ctx, input.data, {
          locale,
          notCoveredText: t('notCovered'),
          signal: request.signal,
        })
      );
    },
    { rateLimit: true }
  );
}
