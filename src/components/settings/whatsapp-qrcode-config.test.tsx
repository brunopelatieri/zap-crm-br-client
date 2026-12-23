// ============================================================
// Ações do cartão de instância QRCode, por status — renderização no
// servidor (sem biblioteca de DOM no projeto).
//
// Uma exclusão que falha depois de desabilitar o canal deixa a instância
// na lista como `disabled`: o botão Excluir é o único caminho para
// repetir. As demais ações continuam escondidas nesse estado.
// ============================================================

import type { ComponentProps } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AccountRole } from '@/lib/auth/roles';

import ptBR from '../../../messages/pt-BR.json';

const auth = vi.hoisted(() => ({ role: 'admin' }));

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    profileLoading: false,
    accountRole: auth.role as AccountRole,
    canEditSettings: auth.role === 'admin',
  }),
}));

import { InstanceCard } from './whatsapp-qrcode-config';

type Instance = ComponentProps<typeof InstanceCard>['instance'];

const messages = ptBR.Settings.whatsappQrcode;

const limit = { value: 60, level: 'code' } as const;

function render(status: Instance['status']) {
  const instance: Instance = {
    id: 'inst-1',
    channelId: 'chan-1',
    name: 'Comercial',
    status,
    statusDetail: null,
    connectedPhone: null,
    connectedJid: null,
    isDefault: false,
    lastQrAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    checkEnabled: false,
    harvestEnabled: false,
    harvestMaxContacts: null,
    harvestedCount: 0,
    limits: {
      coldSendPerDay: limit,
      coldSendPerHour: limit,
      checkPerDay: limit,
      checkPerHour: limit,
      harvestMaxPerInstance: { ...limit, hardCap: null },
    },
  };
  const noop = () => {};
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale="pt-BR"
      timeZone="America/Sao_Paulo"
      messages={ptBR}
    >
      <InstanceCard
        instance={instance}
        busy={false}
        onEnrichmentSaved={noop}
        onConnect={noop}
        onEdit={noop}
        onDelete={noop}
        onDisconnect={noop}
        onLogout={noop}
        onReconnect={noop}
      />
    </NextIntlClientProvider>
  );
}

/** Rótulos dos botões de ação presentes no HTML, na ordem da tela. */
function actionsIn(html: string) {
  const labels = [
    messages.actionConnect,
    messages.actionDisconnect,
    messages.actionReconnect,
    messages.actionLogout,
    messages.actionEdit,
    messages.actionDelete,
  ];
  return labels.filter((label) => html.includes(`${label}</button>`));
}

describe('InstanceCard — ações por status', () => {
  it('disabled: só Excluir, sem o bloco de enriquecimento', () => {
    auth.role = 'admin';
    const html = render('disabled');

    expect(actionsIn(html)).toEqual([messages.actionDelete]);
    expect(html).not.toContain(messages.enrichment.limitsTitle);
  });

  it('disconnected: mantém as ações de instância ativa', () => {
    auth.role = 'admin';
    const html = render('disconnected');

    expect(actionsIn(html)).toEqual([
      messages.actionConnect,
      messages.actionReconnect,
      messages.actionEdit,
      messages.actionDelete,
    ]);
    expect(html).toContain(messages.enrichment.limitsTitle);
  });

  it('disabled para quem não é admin: nenhuma ação', () => {
    auth.role = 'agent';

    expect(actionsIn(render('disabled'))).toEqual([]);
  });
});
