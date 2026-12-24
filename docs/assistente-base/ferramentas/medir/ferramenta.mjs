// Ferramenta simulada de um turno (ponto de entrada). Registra o gancho de
// resolução e chama a implementação, para o comando ser só:
//
//   node <…>/ferramenta.mjs <pasta da rodada> <id do caso> <ferramenta> ["consulta"]
import { register } from 'node:module';

register('./resolver.mjs', import.meta.url);
await import('./ferramenta-impl.mjs');
