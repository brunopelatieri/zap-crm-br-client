// ============================================================
// Os botões de ação no painel (SPEC 093 E-12): o texto de cada um. O endereço
// vem de `assistantActionHref`; o clique mora no painel.
//
// Puro: sem React, sem rede.
// ============================================================

import type {
  AssistantAction,
  FilterTarget,
  HighlightAnchor,
  NavigateTarget,
  PresetTarget,
} from '../screen/actions';
import type { RecordKind } from '../screen/records';

/** O next-intl lê ponto como nível: `contacts.import` → `contacts_import`. */
type Flat<T extends string> = T extends `${infer A}.${infer B}`
  ? `${A}_${Flat<B>}`
  : T;

/** Chave em `Assistant.actions.*`. */
export type ActionLabelKey =
  | `navigate.${Flat<NavigateTarget>}`
  | `open_record.${RecordKind}`
  | `apply_filter.${Flat<FilterTarget>}`
  | `open_form_preset.${Flat<PresetTarget>}`
  | `highlight.${Flat<HighlightAnchor>}`;

const flat = <T extends string>(name: T): Flat<T> =>
  name.replaceAll('.', '_') as Flat<T>;

export function actionLabelKey(action: AssistantAction): ActionLabelKey {
  switch (action.name) {
    case 'navigate':
      return `navigate.${flat(action.args.to)}`;
    case 'open_record':
      return `open_record.${action.args.kind}`;
    case 'apply_filter':
      return `apply_filter.${flat(action.args.filter)}`;
    case 'open_form_preset':
      return `open_form_preset.${flat(action.args.preset)}`;
    case 'highlight':
      return `highlight.${flat(action.args.anchor)}`;
  }
}

/**
 * A chave de cada botão e, quando dois teriam o mesmo texto (dois disparos),
 * o número que os distingue, na ordem da resposta.
 */
export function actionLabels(
  actions: readonly AssistantAction[]
): { action: AssistantAction; key: ActionLabelKey; n: number | null }[] {
  const keys = actions.map(actionLabelKey);
  return actions.map((action, i) => {
    const key = keys[i];
    const repeated = keys.filter((k) => k === key).length > 1;
    return {
      action,
      key,
      n: repeated ? keys.slice(0, i + 1).filter((k) => k === key).length : null,
    };
  });
}
