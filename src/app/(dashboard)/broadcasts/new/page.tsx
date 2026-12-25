'use client';

import { useSearchParams } from 'next/navigation';

import { BroadcastWizard } from '@/components/broadcasts/broadcast-wizard';

/**
 * Criar um disparo (SPEC 070 F3). O corpo do assistente mora em
 * `components/broadcasts/broadcast-wizard.tsx` — esta rota é só a casca
 * que lê a query e escolhe o modo, para `/broadcasts/[id]/edit` reusar
 * exatamente o mesmo componente em vez de uma cópia que divergiria na
 * primeira correção de bug (§2.1).
 *
 * `?draftId=` continua significando o que sempre significou: "voltei da
 * triagem, reidrate o template e pule para Personalizar" (SPEC 044
 * §3.3). Quem edita um rascunho de verdade entra pela rota dedicada.
 */
export default function NewBroadcastPage() {
  const draftId = useSearchParams().get('draftId');

  // A chave recomeça o assistente quando só a query muda (botão "Criar um
  // disparo" com um rascunho aberto): sem ela, salvar gravaria no anterior.
  return (
    <BroadcastWizard
      key={draftId ?? 'new'}
      mode="create"
      resumeDraftId={draftId}
    />
  );
}
