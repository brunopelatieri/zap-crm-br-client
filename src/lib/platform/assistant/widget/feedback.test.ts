import { describe, expect, it } from 'vitest';

import { parseFeedbackBody } from '../feedback';
import {
  createVoteSender,
  downVote,
  parseVote,
  toggleVote,
  type Vote,
} from './feedback';

const UP: Vote = { rating: 'up', reason: null, comment: null };
const DOWN: Vote = { rating: 'down', reason: null, comment: null };

describe('toggleVote', () => {
  it('grava, retira no mesmo voto e troca no outro', () => {
    expect(toggleVote(null, 'up')).toEqual(UP);
    expect(toggleVote(UP, 'up')).toBeNull();
    expect(toggleVote(UP, 'down')).toEqual(DOWN);
    expect(toggleVote(downVote('wrong', 'x'), 'down')).toBeNull();
    expect(toggleVote(downVote('wrong', 'x'), 'up')).toEqual(UP);
  });
});

describe('parseVote', () => {
  it('lê o que a rota devolve e descarta o que não é voto', () => {
    expect(
      parseVote({ rating: 'down', reason: 'outdated', comment: 'velho' })
    ).toEqual({ rating: 'down', reason: 'outdated', comment: 'velho' });
    expect(parseVote({ rating: 'up', reason: 'xpto', comment: 3 })).toEqual(UP);
    expect(parseVote(null)).toBeNull();
    expect(parseVote(undefined)).toBeNull();
    expect(parseVote({ rating: 1 })).toBeNull();
  });
});

// O cliente manda o próprio voto como corpo; a rota precisa aceitá-lo.
describe('corpo do PUT', () => {
  it.each([
    ['👍', UP],
    ['👎 sem detalhes', DOWN],
    ['👎 com detalhes', downVote('incomplete', '  faltou o passo 3  ')],
    ['retirada', null],
  ])('%s passa no contrato da rota', (_name, vote) => {
    const body = JSON.parse(JSON.stringify(vote ?? { rating: null }));
    expect(parseFeedbackBody(body).ok).toBe(true);
  });

  it('comentário só de espaços não vai', () => {
    expect(downVote(null, '   ').comment).toBeNull();
  });
});

/** Um `put` que só termina quando o teste manda. */
function setup() {
  const calls: {
    vote: Vote;
    ok: () => void;
    fail: () => void;
  }[] = [];
  const screen = new Map<string, Vote>();
  const sender = createVoteSender({
    put: (_id, vote) =>
      new Promise<void>((resolve, reject) => {
        calls.push({
          vote,
          ok: () => resolve(),
          fail: () => reject(new Error('x')),
        });
      }),
    apply: (id, vote) => screen.set(id, vote),
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const click = (rating: 'up' | 'down') => {
    const shown = screen.get('m') ?? null;
    return sender.send('m', shown, toggleVote(shown, rating));
  };
  return { calls, screen, sender, tick, click };
}

describe('createVoteSender', () => {
  it('desenha na hora e mantém quando grava', async () => {
    const { calls, screen, tick, click } = setup();
    const result = click('up');
    expect(screen.get('m')).toEqual(UP);
    await tick();
    calls[0].ok();
    expect(await result).toBe('saved');
    expect(screen.get('m')).toEqual(UP);
  });

  it('volta ao estado anterior quando falha', async () => {
    const { calls, screen, sender, tick } = setup();
    screen.set('m', UP);
    const result = sender.send('m', UP, DOWN);
    expect(screen.get('m')).toEqual(DOWN);
    await tick();
    calls[0].fail();
    expect(await result).toBe('failed');
    expect(screen.get('m')).toEqual(UP);
  });

  it('retirada que falha devolve o voto', async () => {
    const { calls, screen, sender, tick } = setup();
    screen.set('m', UP);
    const result = sender.send('m', UP, null);
    expect(screen.get('m')).toBeNull();
    await tick();
    calls[0].fail();
    await result;
    expect(screen.get('m')).toEqual(UP);
  });

  it('manda um pedido por vez, na ordem dos cliques', async () => {
    const { calls, screen, tick, click } = setup();
    const first = click('up');
    const second = click('down');
    await tick();
    expect(calls).toHaveLength(1);
    calls[0].ok();
    await first;
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1].vote).toEqual(DOWN);
    calls[1].ok();
    await second;
    expect(screen.get('m')).toEqual(DOWN);
  });

  it('falha de um clique já ultrapassado não mexe na tela', async () => {
    const { calls, screen, tick, click } = setup();
    const first = click('up');
    const second = click('down');
    await tick();
    calls[0].fail();
    expect(await first).toBe('superseded');
    expect(screen.get('m')).toEqual(DOWN);
    await tick();
    calls[1].ok();
    expect(await second).toBe('saved');
    expect(screen.get('m')).toEqual(DOWN);
  });

  it('falha do último restaura o último voto confirmado', async () => {
    const { calls, screen, tick, click } = setup();
    const first = click('up');
    const second = click('down');
    await tick();
    calls[0].ok();
    await first;
    await tick();
    calls[1].fail();
    expect(await second).toBe('failed');
    expect(screen.get('m')).toEqual(UP);
  });

  it('com os dois falhando, volta ao que havia antes dos cliques', async () => {
    const { calls, screen, tick, click } = setup();
    const first = click('up');
    const second = click('down');
    await tick();
    calls[0].fail();
    await first;
    await tick();
    calls[1].fail();
    expect(await second).toBe('failed');
    expect(screen.get('m')).toBeNull();
  });

  it('o mesmo voto duas vezes seguidas retira, mesmo com o pedido no ar', async () => {
    const { calls, screen, tick, click } = setup();
    void click('up');
    const second = click('up');
    expect(screen.get('m')).toBeNull();
    await tick();
    calls[0].ok();
    await tick();
    calls[1].ok();
    await second;
    expect(calls[1].vote).toBeNull();
  });

  it('reafirma o voto se a conversa foi relida com o antigo', async () => {
    const { calls, screen, tick, click } = setup();
    const result = click('up');
    screen.set('m', null);
    await tick();
    calls[0].ok();
    await result;
    expect(screen.get('m')).toEqual(UP);
  });
});
