// ============================================================
// POST /api/platform/assistant/knowledge/documents/upload — multipart
// (SPEC 091 A-7). Campos: `file` (PDF, DOCX, TXT, MD ou CSV, até 10 MB),
// `title?`, `tags?` (separadas por vírgula), `audience?` (`all` ou
// códigos de plano separados por vírgula). Só o TEXTO é guardado.
//
// ATENÇÃO: o middleware de sessão bufferiza o corpo com teto de 10 MB e o
// entrega TRUNCADO sem erro. Esta rota está fora do `matcher`
// (`src/middleware.ts`, como `api/ai/knowledge/upload`) e confere o
// proprietário sozinha, antes de ler o corpo.
// ============================================================

import { NextResponse } from 'next/server';

import { MAX_FILE_BYTES } from '@/lib/ai/ingest/limits';
import { createPlatformDocumentFromFile } from '@/lib/platform/assistant/admin/knowledge-service';
import {
  respond,
  schedulePlatformIndexing,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export const maxDuration = 300;

/** Folga para o envelope multipart (cabeçalhos das partes e campos de texto). */
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/** `all`/vazio = todo plano; senão, códigos separados por vírgula. */
function audienceFromField(raw: unknown): 'all' | string[] {
  if (typeof raw !== 'string') return 'all';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'all') return 'all';
  return trimmed
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}

export function POST(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      // Recusa pelo tamanho declarado ANTES de ler o corpo para a memória.
      const declared = Number(request.headers.get('content-length'));
      if (!Number.isFinite(declared) || declared <= 0) {
        return NextResponse.json(
          { error: 'Content-Length is required', code: 'bad_request' },
          { status: 411 }
        );
      }
      if (declared > MAX_FILE_BYTES + MULTIPART_OVERHEAD_BYTES) {
        return NextResponse.json(
          { error: 'The file is larger than 10 MB.', code: 'file_too_large' },
          { status: 413 }
        );
      }
      const form = await request.formData().catch(() => null);
      const file = form?.get('file');
      if (!form || !(file instanceof File) || file.size === 0) {
        return NextResponse.json(
          { error: 'file is required', code: 'bad_request' },
          { status: 400 }
        );
      }
      const rawTitle = form.get('title');
      const rawTags = form.get('tags');
      return respond(
        await createPlatformDocumentFromFile(ctx, {
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
          title: typeof rawTitle === 'string' ? rawTitle : undefined,
          tags: typeof rawTags === 'string' ? rawTags : undefined,
          audience: audienceFromField(form.get('audience')),
        }),
        (doc) => schedulePlatformIndexing([doc.id])
      );
    },
    { rateLimit: true }
  );
}
