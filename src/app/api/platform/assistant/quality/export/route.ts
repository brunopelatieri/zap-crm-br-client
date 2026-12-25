// GET /api/platform/assistant/quality/export?format=eval|chat — o `.jsonl`
// das respostas aprovadas (SPEC 093 §5.11). O corpo É o arquivo (uma linha
// JSON por registro); as contagens vão em cabeçalhos `X-Export-*`. Grava uma
// linha de auditoria, então passa pelo limite de taxa.
import {
  exportApprovedAnswers,
  parseExportQuery,
} from '@/lib/platform/assistant/admin/export-service';
import { withAssistantAdmin } from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export const maxDuration = 60;

export function GET(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parseExportQuery(new URL(request.url).searchParams);
      if (!input.ok) return toResponse(input);
      const result = await exportApprovedAnswers(ctx, input.data);
      if (!result.ok) return toResponse(result);
      const { data } = result;
      return new Response(data.jsonl, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Content-Disposition': `attachment; filename="assistant-cases-${data.format}.jsonl"`,
          'Cache-Control': 'private, no-store',
          'X-Export-Lines': String(data.lines),
          'X-Export-Lines-Changed': String(data.linesChanged),
          'X-Export-Skipped': String(data.skipped),
          'X-Export-Truncated': String(data.truncated),
        },
      });
    },
    { rateLimit: true }
  );
}
