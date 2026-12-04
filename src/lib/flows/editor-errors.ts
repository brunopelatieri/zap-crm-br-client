// ============================================================
// Erro de gravação do editor de fluxo → mensagem do painel.
//
// As rotas internas (`/api/flows/**`) respondem em inglês (são `/api`),
// no formato `{ error, code, ...details }`. O `409 invalid_state` com
// `reason: 'modified'` (SPEC 090 Q-13 e Q-23) é o único que o usuário
// resolve sozinho — recarregando a página —, então ganha texto traduzido;
// o resto continua mostrando o `error` da rota.
// ============================================================

export type FlowEditorErrorKey = 'modified';

/** Chave i18n (`Flows.editorState.*`) para o corpo de erro, ou `null`. */
export function flowEditorErrorKey(body: unknown): FlowEditorErrorKey | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { code?: unknown; reason?: unknown };
  return b.code === 'invalid_state' && b.reason === 'modified'
    ? 'modified'
    : null;
}
