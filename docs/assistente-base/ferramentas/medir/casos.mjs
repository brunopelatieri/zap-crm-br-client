// Lê os dois conjuntos de casos:
//   ajuste     docs/assistente-base/avaliacao-30-perguntas.md (pode ser olhado ao ajustar o prompt)
//   reservado  docs/assistente-base/avaliacao/reservado.json   (só para medir)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ_BASE } from './lib.mjs';

function campo(bloco, nome) {
  const m = new RegExp(`^- ${nome}:\\s*(.+)$`, 'mi').exec(bloco);
  return m ? m[1].trim() : null;
}

export function casosDeAjuste() {
  const md = readFileSync(
    path.join(RAIZ_BASE, 'avaliacao-30-perguntas.md'),
    'utf8'
  ).replace(/\r\n/g, '\n');
  const casos = [];
  const re = /^### (\d+)\. "(.+)" \(([A-Z]\d+)\)\s*$/gm;
  const marcas = [...md.matchAll(re)];
  marcas.forEach((m, i) => {
    const fim = i + 1 < marcas.length ? marcas[i + 1].index : md.length;
    const bloco = md.slice(m.index, fim).split(/^## /m)[0];
    const papel = /Papel:\s*admin/i.test(bloco) ? 'admin' : 'owner';
    casos.push({
      id: `A${String(m[1]).padStart(2, '0')}`,
      origem: m[3],
      conjunto: 'ajuste',
      pergunta: m[2],
      historico: [],
      contexto: { papel },
      diagnosticos: 'todos',
      conta: {},
      obrigatorio: campo(bloco, 'Obrigatório') ?? campo(bloco, 'Esperado'),
      bomTer: campo(bloco, 'Bom ter'),
      proibido: campo(bloco, 'Reprova se'),
      encaminha: campo(bloco, 'Encaminha'),
    });
  });
  return casos;
}

export function casosReservados() {
  const arquivo = path.join(RAIZ_BASE, 'avaliacao', 'reservado.json');
  const j = JSON.parse(readFileSync(arquivo, 'utf8'));
  return j.casos.map((c) => ({
    conjunto: 'reservado',
    historico: [],
    contexto: {},
    diagnosticos: 'todos',
    conta: {},
    ...c,
  }));
}

export function todosOsCasos(conjunto) {
  if (conjunto === 'ajuste') return casosDeAjuste();
  if (conjunto === 'reservado') return casosReservados();
  return [...casosDeAjuste(), ...casosReservados()];
}
