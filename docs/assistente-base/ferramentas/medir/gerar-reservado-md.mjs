// Gera avaliacao/reservado.md (leitura humana) a partir de avaliacao/reservado.json.
//   node gerar-reservado-md.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../avaliacao'
);
const j = JSON.parse(readFileSync(path.join(pasta, 'reservado.json'), 'utf8'));
const NOMES = {
  get_plan_and_usage: 'plano e uso',
  get_channels_status: 'estado dos canais',
  get_templates_status: 'situação dos templates',
  get_scheduler_status: 'agendamentos',
  get_recent_broadcast_failures: 'falhas de disparos',
  get_recent_automation_failures: 'falhas de automações',
};
const l = [];
l.push('# Avaliação do Assistente: conjunto reservado');
l.push('');
l.push(
  'Não carregar na base. **Arquivo gerado**: edite `reservado.json` e rode `node docs/assistente-base/ferramentas/medir/gerar-reservado-md.mjs`.'
);
l.push('');
l.push(
  'Congelado em 2026-12-24, antes da mudança de prompt daquela data. Serve só para medir: não ajuste o prompt olhando para estas perguntas nem para as respostas a elas. Como rodar e como julgar: [`../avaliacao-30-perguntas.md`](../avaliacao-30-perguntas.md). As perguntas foram escritas a partir do produto, no jeito de um cliente escrever; não são de clientes reais.'
);
l.push('');
l.push(
  'Nos casos de diagnóstico, "Conta" descreve o que a ferramenta devolveria. No widget, prepare a conta de teste nesse estado ou julgue pelo estado real (a resposta tem de bater com a tela).'
);
// Casos gastos saem de `casos` e ficam em `aposentados` (só no JSON): valem
// como casos de ajuste e não entram na nota do reservado.
const trocas = Object.entries(j.aposentados?.trocas ?? {});
if (trocas.length) {
  l.push('');
  l.push(
    `**${trocas.length} casos foram aposentados** (${j.aposentados.quando}) e trocados por casos novos: ${trocas.map(([velho, novo]) => `${velho} → ${novo}`).join(', ')}. ${j.aposentados.porque} Os aposentados continuam em \`reservado.json\`, no bloco \`aposentados\`.`
  );
}
for (const c of j.casos) {
  l.push('');
  l.push(`## ${c.id}. "${c.pergunta}"`);
  l.push('');
  l.push(`- Área: ${c.area}.`);
  if (c.contexto?.papel === 'admin') l.push('- Quem pergunta: Admin.');
  if (c.historico?.length) {
    l.push('- Conversa anterior (na mesma conversa, nesta ordem):');
    for (const m of c.historico)
      l.push(
        `  - ${m.role === 'user' ? 'Usuário' : 'Assistente'}: ${m.content.replace(/\n/g, ' / ')}`
      );
  }
  if (Array.isArray(c.diagnosticos))
    l.push(
      `- Diagnósticos ligados: ${c.diagnosticos.length ? c.diagnosticos.map((d) => NOMES[d]).join(', ') : 'nenhum'}.`
    );
  if (c.conta && Object.keys(c.conta).length) {
    for (const [k, v] of Object.entries(c.conta))
      l.push(`- Conta (${NOMES[k]}): \`${JSON.stringify(v)}\``);
  }
  l.push(`- Obrigatório: ${c.obrigatorio.join(' ')}`);
  if (c.bomTer) l.push(`- Bom ter: ${c.bomTer}`);
  l.push(`- Reprova se: ${c.proibido.join(' ')}`);
  l.push(
    `- Encaminha: ${c.encaminha === 'nao' ? 'não' : c.encaminha === 'tanto-faz' ? 'tanto faz' : c.encaminha}`
  );
  if (c.ferramentas?.devem?.length)
    l.push(
      `- Tem de consultar: ${c.ferramentas.devem.map((d) => NOMES[d]).join(', ')}.`
    );
  if (c.ferramentas?.naoDevem?.length)
    l.push('- Não pode consultar nenhum diagnóstico.');
  l.push(`- Conferido em: ${c.evidencia}.`);
}
writeFileSync(path.join(pasta, 'reservado.md'), `${l.join('\n')}\n`, 'utf8');
console.log(`${j.casos.length} casos em avaliacao/reservado.md`);
