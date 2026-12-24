import { describe, expect, it } from 'vitest';

import { loadPromptVersionId } from './prompt-version';
import { assistantFakeDb } from './test-fake-db';

const rows = [
  { id: 'v1', system_prompt: 'antigo', created_at: '2026-12-01' },
  { id: 'v2', system_prompt: 'atual', created_at: '2026-12-02' },
];
const db = (seed: Record<string, unknown>[], failOn: string[] = []) =>
  assistantFakeDb(
    { platform_assistant_prompts: seed.map((r) => ({ ...r })) },
    { failOn }
  ).db;

describe('loadPromptVersionId', () => {
  it('a última versão, se o texto é o em vigor', async () => {
    expect(await loadPromptVersionId(db(rows), 'atual')).toBe('v2');
    expect(await loadPromptVersionId(db(rows), 'atual\r\n')).toBe('v2');
  });

  it('na dúvida, null: texto diferente, sem versão, falha do banco', async () => {
    expect(await loadPromptVersionId(db(rows), 'antigo')).toBeNull();
    expect(await loadPromptVersionId(db([]), 'atual')).toBeNull();
    expect(
      await loadPromptVersionId(
        db(rows, ['platform_assistant_prompts']),
        'atual'
      )
    ).toBeNull();
  });
});
