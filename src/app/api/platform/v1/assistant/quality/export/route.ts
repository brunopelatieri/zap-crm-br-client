// GET /api/platform/v1/assistant/quality/export — platform:assistant:read
// Respostas aprovadas em `.jsonl` (SPEC 093 §5.11), no envelope da v1: o
// arquivo vem em `data.jsonl`, com as contagens ao lado. `?format=eval|chat`
// (padrão `eval`). A `exportApprovedAnswers` do console, com auditoria; lê
// várias tabelas, então passa pelo balde extra por chave.

import { ok } from '@/lib/api/v1/respond';
import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  exportApprovedAnswers,
  parseExportQuery,
} from '@/lib/platform/assistant/admin/export-service';

export const maxDuration = 60;

export const GET = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parseExportQuery(new URL(request.url).searchParams);
    if (!input.ok) return fromConsoleResult(input);
    const result = await exportApprovedAnswers(apiAdminCtx(key), input.data);
    if (!result.ok) return fromConsoleResult(result);
    const { data } = result;
    return ok({
      format: data.format,
      lines: data.lines,
      lines_changed: data.linesChanged,
      skipped: data.skipped,
      truncated: data.truncated,
      jsonl: data.jsonl,
    });
  }
);
