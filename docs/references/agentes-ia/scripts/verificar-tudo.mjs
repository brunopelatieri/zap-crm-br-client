// Roda as três conferências em sequência e falha se qualquer uma falhar.
//
// uso: node docs/references/agentes-ia/scripts/verificar-tudo.mjs
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
let falhou = false;
for (const script of [
  'verificar-anexos.mjs',
  'verificar-links.mjs',
  'verificar-citacoes.mjs',
]) {
  console.log(`\n== ${script}`);
  const r = spawnSync(process.execPath, [join(aqui, script)], {
    stdio: 'inherit',
  });
  if (r.status !== 0) falhou = true;
}
console.log(falhou ? '\nHá problemas: veja acima.' : '\nTudo conferido.');
process.exitCode = falhou ? 1 : 0;
