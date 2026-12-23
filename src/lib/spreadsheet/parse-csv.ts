/**
 * Adaptador CSV → `RawAudienceRow[]` (SPEC 044 §3.2).
 *
 * Reusa `readCsvTable` — o mesmo tokenizador do import de contatos —
 * e diverge dele num único ponto deliberado: uma linha **sem telefone
 * não é descartada aqui**. Ela sai com `phone: ''` para que
 * `normalizeAudience` a reporte como `empty` (SPEC 052 D-2) com o
 * número da linha. O import de contatos pode se dar ao luxo de ignorar
 * em silêncio; um disparo, não — o usuário precisa saber que a linha
 * 47 da planilha dele não vai receber nada.
 */

import {
  CONTACT_COLUMNS,
  csvCell,
  parseTagCell,
  readCsvTable,
} from '@/lib/contacts/parse-contact-csv';
import type { RawAudienceRow } from '@/lib/audience/types';
import { SpreadsheetParseError, MAX_AUDIENCE_ROWS } from './types';

export interface AudienceColumnMap {
  phone: number;
  name: number;
  email: number;
  company: number;
  tags: number;
}

export interface AudienceColumnSpec {
  key: keyof AudienceColumnMap;
  /** Só o telefone é obrigatório — o resto enriquece a personalização. */
  required: boolean;
  /**
   * Cabeçalhos aceitos, em ordem de preferência. O primeiro é o
   * canônico: é o que o modelo de planilha escreve e o único que o
   * import de contatos (`parseContactCsv`) também entende, então um
   * arquivo montado a partir do modelo serve aos dois caminhos.
   */
  aliases: string[];
}

/**
 * As colunas conhecidas, na ordem em que saem no modelo de planilha.
 *
 * Aceita cabeçalhos em português além dos originais em inglês — uma
 * planilha exportada de qualquer ferramenta brasileira traz
 * "telefone", e obrigar o usuário a renomear a coluna para "phone" é
 * atrito sem propósito.
 *
 * Fonte única: os apelidos vêm de `CONTACT_COLUMNS`
 * (`parse-contact-csv.ts`) — o mesmo mapeamento que o import de
 * contatos usa. Duas listas de apelidos seriam duas chances de
 * divergir (e de o modelo sugerir um cabeçalho que um dos dois
 * parsers não reconhece).
 */
export const SPREADSHEET_COLUMNS: AudienceColumnSpec[] = CONTACT_COLUMNS.map(
  (column) => ({
    key: column.key,
    required: column.key === 'phone',
    aliases: column.aliases,
  })
);

/** Primeiro índice cujo cabeçalho casa com um dos apelidos. */
function findColumn(headers: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
}

/** Uma coluna do arquivo que vai ser lida, e como. */
export interface RecognizedColumn {
  /** Cabeçalho como o usuário digitou. */
  header: string;
  key: keyof AudienceColumnMap;
}

/** Uma coluna do arquivo cujo conteúdo NÃO vai ser importado. */
export interface IgnoredColumn {
  /** Vazio quando a coluna tem dados mas não tem cabeçalho. */
  header: string;
  /** Posição 1-based no arquivo, para identificar a coluna sem título. */
  position: number;
}

export interface ColumnReport {
  recognized: RecognizedColumn[];
  ignored: IgnoredColumn[];
}

/**
 * O que a leitura vai aproveitar e o que vai ficar de fora. Sem isto, um
 * cabeçalho com erro de digitação (`tefefone`) some sem nenhum aviso.
 *
 * Ignorada é toda coluna que o mapa não usa — inclusive a segunda de
 * duas que serviriam para o mesmo campo (`telefone` e `celular`). Coluna
 * sem cabeçalho E sem dado é só sobra de separador, e não entra.
 */
export function buildColumnReport(
  rawHeaders: string[],
  rows: { values: string[] }[],
  map: AudienceColumnMap
): ColumnReport {
  const keyByIndex = new Map<number, keyof AudienceColumnMap>();
  for (const { key } of SPREADSHEET_COLUMNS) {
    if (map[key] >= 0) keyByIndex.set(map[key], key);
  }

  const width = rows.reduce(
    (max, row) => Math.max(max, row.values.length),
    rawHeaders.length
  );
  const report: ColumnReport = { recognized: [], ignored: [] };

  for (let i = 0; i < width; i++) {
    const header = (rawHeaders[i] ?? '').trim();
    const key = keyByIndex.get(i);
    if (key) {
      report.recognized.push({ header, key });
    } else if (header || rows.some((row) => csvCell(row.values, i))) {
      report.ignored.push({ header, position: i + 1 });
    }
  }

  return report;
}

/** Localiza as colunas conhecidas no cabeçalho lido. */
export function mapAudienceColumns(headers: string[]): AudienceColumnMap {
  const map: AudienceColumnMap = {
    phone: -1,
    name: -1,
    email: -1,
    company: -1,
    tags: -1,
  };
  for (const column of SPREADSHEET_COLUMNS) {
    map[column.key] = findColumn(headers, column.aliases);
  }
  return map;
}

/**
 * Converte a matriz genérica (cabeçalhos + linhas) em `RawAudienceRow[]`.
 * Compartilhado entre o CSV e o XLSX — o leitor de planilha binária
 * produz exatamente a mesma matriz, então a partir daqui o caminho é um só.
 *
 * @param columns mapeamento explícito; quando omitido é inferido do cabeçalho
 * @param maxRows teto de linhas — cada consumidor tem o seu (SPEC 052
 *   D-7/F6: audiência lê, contatos escreve, então o teto é bem menor)
 */
export function rowsFromTable(
  headers: string[],
  rows: { values: string[]; lineNumber: number }[],
  columns?: AudienceColumnMap,
  maxRows: number = MAX_AUDIENCE_ROWS
): RawAudienceRow[] {
  const cols = columns ?? mapAudienceColumns(headers);

  if (cols.phone === -1) {
    throw new SpreadsheetParseError(
      'missing_phone_column',
      'A planilha precisa de uma coluna de telefone.'
    );
  }

  if (rows.length > maxRows) {
    throw new SpreadsheetParseError(
      'too_many_rows',
      `A planilha tem mais de ${maxRows} linhas.`,
      { max: maxRows, found: rows.length }
    );
  }

  return rows.map(({ values, lineNumber }) => ({
    // `?? ''` em vez de descartar: ver o comentário no topo do arquivo.
    phone: csvCell(values, cols.phone) ?? '',
    name: csvCell(values, cols.name),
    email: csvCell(values, cols.email),
    company: csvCell(values, cols.company),
    tagNames:
      cols.tags >= 0 ? parseTagCell(csvCell(values, cols.tags) ?? '') : [],
    sourceRow: lineNumber,
  }));
}

/** Lê um CSV completo: linhas de audiência + o que foi reconhecido. */
export function readAudienceCsv(
  text: string,
  columns?: AudienceColumnMap,
  maxRows?: number
): { rows: RawAudienceRow[]; columns: ColumnReport } {
  const { headers, rawHeaders, rows } = readCsvTable(text);

  if (headers.length === 0) {
    throw new SpreadsheetParseError(
      'empty_file',
      'O arquivo está vazio ou só tem cabeçalho.'
    );
  }

  const map = columns ?? mapAudienceColumns(headers);
  return {
    rows: rowsFromTable(headers, rows, map, maxRows),
    columns: buildColumnReport(rawHeaders, rows, map),
  };
}

/** Atalho para quem só quer as linhas. */
export function parseAudienceCsv(
  text: string,
  columns?: AudienceColumnMap,
  maxRows?: number
): RawAudienceRow[] {
  return readAudienceCsv(text, columns, maxRows).rows;
}
