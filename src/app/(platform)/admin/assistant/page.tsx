'use client';

// ============================================================
// /admin/assistant — console do Assistente Virtual da plataforma
// (SPEC 091 §5.3, F2). O layout de `/admin` já barra no servidor
// (`requirePlatformOwner()` → 404); este é o segundo gate, no cliente, como
// o resto do console. Todos os dados vêm de `/api/platform/assistant/**`.
// ============================================================

import { AssistantConsole } from '@/components/platform/assistant/assistant-console';
import { RequirePlatformOwner } from '@/components/platform/require-platform-owner';

export default function PlatformAssistantPage() {
  return (
    <RequirePlatformOwner>
      <AssistantConsole />
    </RequirePlatformOwner>
  );
}
