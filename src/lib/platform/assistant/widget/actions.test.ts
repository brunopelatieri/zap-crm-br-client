import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ptBR from '../../../../../messages/pt-BR.json';
import {
  FILTER_TARGETS,
  HIGHLIGHT_ANCHORS,
  NAVIGATE_TARGETS,
  PRESET_TARGETS,
  type AssistantAction,
} from '../screen/actions';
import { RECORD_KINDS } from '../screen/records';
import { actionLabels, actionLabelKey } from './actions';

const ID = '0b0f8a4e-5a0e-4d52-9a55-2f4f9f0c9a11';

/** Todas as ações que o catálogo permite. */
const EVERY = [
  ...Object.keys(NAVIGATE_TARGETS).map((to) => ({
    name: 'navigate',
    args: { to },
  })),
  ...Object.keys(FILTER_TARGETS).map((filter) => ({
    name: 'apply_filter',
    args: { filter },
  })),
  ...Object.keys(PRESET_TARGETS).map((preset) => ({
    name: 'open_form_preset',
    args: { preset },
  })),
  ...Object.keys(HIGHLIGHT_ANCHORS).map((anchor) => ({
    name: 'highlight',
    args: { anchor },
  })),
  ...Object.keys(RECORD_KINDS).map((kind) => ({
    name: 'open_record',
    args: { kind, id: ID },
  })),
].map((a, i) => ({ id: `act_${i}`, ...a }) as AssistantAction);

const read = (messages: object, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (o, k) => (o as Record<string, unknown> | undefined)?.[k],
      messages
    );

describe('rótulo dos botões', () => {
  it('toda ação do catálogo tem texto próprio nos dois dicionários', () => {
    for (const messages of [en, ptBR]) {
      const texts = EVERY.map((a) =>
        read(messages.Assistant.actions, actionLabelKey(a))
      );
      expect(texts.every((t) => typeof t === 'string' && t !== '')).toBe(true);
      expect(new Set(texts).size).toBe(EVERY.length);
    }
  });

  it('dois botões com o mesmo texto ganham número, na ordem', () => {
    const open = (id: string): AssistantAction => ({
      id,
      name: 'open_record',
      args: { kind: 'broadcast', id: ID },
    });
    expect(
      actionLabels([open('act_1'), open('act_2')]).map((l) => l.n)
    ).toEqual([1, 2]);
    expect(actionLabels([open('act_1'), EVERY[0]]).map((l) => l.n)).toEqual([
      null,
      null,
    ]);
  });
});

describe('âncoras', () => {
  it('cada âncora do catálogo marca um elemento só, e nenhuma sobra', () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, e.name);
        if (e.isDirectory()) walk(path);
        else if (e.name.endsWith('.tsx')) {
          for (const m of readFileSync(path, 'utf8').matchAll(
            /data-assistant-anchor="([^"]+)"/g
          )) {
            found.push(m[1]);
          }
        }
      }
    };
    walk(join(process.cwd(), 'src/app'));
    walk(join(process.cwd(), 'src/components'));
    expect(found.sort()).toEqual(Object.keys(HIGHLIGHT_ANCHORS).sort());
  });
});
