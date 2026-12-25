'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ChevronDown,
  Plus,
  Trash2,
  GripVertical,
  MessageSquare,
  FileText,
  Tag,
  TagIcon,
  UserCheck,
  PencilLine,
  Briefcase,
  Hourglass,
  GitBranch,
  Webhook,
  CircleSlash,
  Zap,
  Loader2,
  ArrowDown,
  ArrowUp,
  MousePointerClick,
  List,
} from 'lucide-react';

import { AssistantButton } from '@/components/assistant/assistant-button';
import {
  useScreenContext,
  useUnsavedChanges,
} from '@/components/assistant/screen-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type {
  AccountMember,
  AutomationStepType,
  AutomationTriggerType,
  CustomField,
  InteractiveMessagePayload,
  KeywordMatchTriggerConfig,
  MessageTemplate,
  Tag as TagRecord,
} from '@/types';
import {
  InteractiveBuilder,
  blankButtonsPayload,
  blankListPayload,
} from '@/components/interactive/interactive-builder';
import { automationFacts } from '@/lib/platform/assistant/screen/facts';
import { interactivePayloadPreviewText } from '@/lib/whatsapp/interactive';
import {
  MARGIN_WARN_ABOVE_MINUTES,
  MAX_MARGIN_MINUTES,
  MIN_MARGIN_MINUTES,
  resolveIgnoreBusinessHours,
  resolveMarginMinutes,
} from '@/lib/automations/window-trigger';
import { eligibleFallbackChannels } from '@/lib/automations/window-fallback';
import {
  useFallbackChannels,
  useColdSendPolicy,
} from '@/hooks/use-fallback-channels';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  accountCapabilityCoverage,
  can,
  type ChannelCapabilityKey,
} from '@/lib/channels/capabilities';
import type { ChannelType } from '@/lib/channels/types';
import { useAccountChannels } from '@/lib/channels/use-account-channels';
import { selectableChannels } from '@/lib/channels/selectable';
import { useChannelTemplates } from '@/hooks/use-channel-templates';
import { buildWabaGroups } from '@/lib/whatsapp/waba-groups';
import { VisualCronBuilder } from './visual-cron-builder';

/**
 * SPEC 049 §5.1.2/§5.1.3 — same "none / some / all" coverage
 * `lib/automations/validate.ts` computes server-side (and shares via
 * `accountCapabilityCoverage`), read here from `useFallbackChannels()`
 * (already fetched for the fallback-channel picker) so the editor warns
 * BEFORE the save round-trip that would otherwise report it.
 */
function accountChannelCoverage(
  channels: { type: ChannelType }[],
  capability: ChannelCapabilityKey
): 'none' | 'some' | 'all' {
  const types: ChannelType[] =
    channels.length > 0 ? channels.map((c) => c.type) : ['whatsapp_cloud'];
  return accountCapabilityCoverage(types, capability);
}

// ------------------------------------------------------------
// Types (builder-local — mirror the flattened rows we POST)
// ------------------------------------------------------------

export interface BuilderStep {
  /** Client id; the API assigns real UUIDs server-side. */
  cid: string;
  step_type: AutomationStepType;
  step_config: Record<string, unknown>;
  branches?: { yes: BuilderStep[]; no: BuilderStep[] };
}

export interface BuilderInitial {
  id?: string;
  name: string;
  description: string;
  trigger_type: AutomationTriggerType;
  trigger_config: Record<string, unknown>;
  /**
   * Canal a que a automação está escopada (SPEC 065 D-4). `null` =
   * "Todos os números" — o comportamento de toda automação existente.
   */
  channel_id: string | null;
  is_active: boolean;
  steps: BuilderStep[];
}

// ------------------------------------------------------------
// Step metadata — one source of truth for icon + label + border color
// ------------------------------------------------------------

interface StepMeta {
  label: string;
  icon: typeof Zap;
  /** Left-border accent color per spec. */
  border: string;
}

const STEP_META: Record<AutomationStepType, StepMeta> = {
  send_message: {
    label: 'send_message',
    icon: MessageSquare,
    border: 'border-l-primary',
  },
  send_buttons: {
    label: 'send_buttons',
    icon: MousePointerClick,
    border: 'border-l-primary',
  },
  send_list: { label: 'send_list', icon: List, border: 'border-l-primary' },
  send_template: {
    label: 'send_template',
    icon: FileText,
    border: 'border-l-primary',
  },
  add_tag: { label: 'add_tag', icon: Tag, border: 'border-l-primary' },
  remove_tag: {
    label: 'remove_tag',
    icon: TagIcon,
    border: 'border-l-primary',
  },
  assign_conversation: {
    label: 'assign_conversation',
    icon: UserCheck,
    border: 'border-l-primary',
  },
  update_contact_field: {
    label: 'update_contact_field',
    icon: PencilLine,
    border: 'border-l-primary',
  },
  create_deal: {
    label: 'create_deal',
    icon: Briefcase,
    border: 'border-l-primary',
  },
  wait: { label: 'wait', icon: Hourglass, border: 'border-l-border' },
  condition: {
    label: 'condition',
    icon: GitBranch,
    border: 'border-l-amber-500',
  },
  send_webhook: {
    label: 'send_webhook',
    icon: Webhook,
    border: 'border-l-primary',
  },
  close_conversation: {
    label: 'close_conversation',
    icon: CircleSlash,
    border: 'border-l-primary',
  },
};

const ADDABLE_STEPS: AutomationStepType[] = [
  'send_message',
  'send_buttons',
  'send_list',
  'send_template',
  'add_tag',
  'remove_tag',
  'assign_conversation',
  'update_contact_field',
  'create_deal',
  'wait',
  'condition',
  'send_webhook',
  'close_conversation',
];

const TRIGGER_OPTIONS: { value: AutomationTriggerType }[] = [
  { value: 'new_message_received' },
  { value: 'first_inbound_message' },
  { value: 'keyword_match' },
  { value: 'interactive_reply' },
  { value: 'new_contact_created' },
  { value: 'conversation_assigned' },
  { value: 'tag_added' },
  { value: 'time_based' },
  { value: 'session_window_expiring' },
];

/**
 * Config inicial por tipo de gatilho, usada quando o usuário TROCA o
 * tipo no dropdown (SPEC 046 §5.5) — nunca na carga inicial de uma
 * automação existente. Sem isto, `TriggerCard` espalhava
 * `{ ...config, ... }` ao trocar de tipo, e `trigger_config` acumulava
 * para sempre as chaves do tipo anterior (ex.: uma automação que já foi
 * `keyword_match` carregava `keywords`/`match_type` mesmo depois de
 * virar `time_based`).
 *
 * O padrão do `time_based` já nasce com um cron válido (dia útil às
 * 9h) em vez de vazio: é o mesmo agendamento que `VisualCronBuilder`
 * mostra por padrão quando `schedule` está ausente, então gravá-lo de
 * uma vez evita a UI exibir "Todo dia às 09:00" sobre uma automação que
 * na verdade ainda não tem `schedule` salvo.
 */
const DEFAULT_TRIGGER_CONFIG: Record<
  AutomationTriggerType,
  Record<string, unknown>
> = {
  new_message_received: {},
  first_inbound_message: {},
  keyword_match: { keywords: [], match_type: 'contains' },
  new_contact_created: {},
  conversation_assigned: {},
  tag_added: { tag_id: '' },
  time_based: { schedule: '0 9 * * *', audience_tag_id: '' },
  interactive_reply: { reply_ids: [] },
  session_window_expiring: {},
};

/**
 * Normaliza o estado inicial na montagem do construtor.
 *
 * Hoje resolve um caso só: um rascunho `time_based` gravado sem
 * `schedule` (possível antes da SPEC 046, quando o campo era texto
 * livre). `VisualCronBuilder` interpreta a string vazia como "todo dia
 * às 09:00" para ter um estado inicial sensato, mas não emite nada até
 * o usuário mexer — então a tela mostrava um agendamento que o
 * `trigger_config` não continha, e salvar com "Ativo" ligado falhava
 * com "schedule is required" sobre um campo que parecia preenchido.
 * Semear aqui alinha os dois, sem `useEffect`.
 */
function normalizeInitial(initial: BuilderInitial): BuilderInitial {
  if (initial.trigger_type !== 'time_based') return initial;
  const cfg = initial.trigger_config ?? {};
  const schedule = cfg.schedule;
  if (typeof schedule === 'string' && schedule.trim() !== '') return initial;
  // Só o `schedule`: espalhar o DEFAULT inteiro apagaria um
  // `audience_tag_id` já escolhido no rascunho.
  return {
    ...initial,
    trigger_config: {
      ...cfg,
      schedule: DEFAULT_TRIGGER_CONFIG.time_based.schedule,
    },
  };
}

function cid(): string {
  return (
    'c_' +
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36))
  );
}

// The send_buttons / send_list step_config IS an InteractiveMessagePayload,
// but step_config is typed generically as Record<string, unknown>. These two
// helpers hold the single unavoidable structural cast in one place so a
// payload-shape change has one seam to update instead of four scattered
// `as unknown as` sites.
function toStepConfig(p: InteractiveMessagePayload): Record<string, unknown> {
  return p as unknown as Record<string, unknown>;
}
function asInteractive(
  cfg: Record<string, unknown>
): InteractiveMessagePayload {
  return cfg as unknown as InteractiveMessagePayload;
}

// Write default for on_window_closed is 'skip', deliberately different
// from the engine's read default of 'fail' for step_config JSONB that
// predates this field (SPEC 045 §5.3.2). A step created fresh has no
// legacy behaviour to preserve, so it shouldn't be born "failing".
const WINDOW_GUARD_DEFAULT = { on_window_closed: 'skip' as const };

function blankConfig(type: AutomationStepType): Record<string, unknown> {
  switch (type) {
    case 'send_message':
      return { text: '', ...WINDOW_GUARD_DEFAULT };
    case 'send_buttons':
      return {
        ...toStepConfig(blankButtonsPayload()),
        ...WINDOW_GUARD_DEFAULT,
      };
    case 'send_list':
      return { ...toStepConfig(blankListPayload()), ...WINDOW_GUARD_DEFAULT };
    case 'send_template':
      return { template_name: '', language: 'en_US' };
    case 'add_tag':
    case 'remove_tag':
      return { tag_id: '' };
    case 'assign_conversation':
      return { mode: 'round_robin' };
    case 'update_contact_field':
      return { field: 'name', value: '' };
    case 'create_deal':
      return { pipeline_id: '', stage_id: '', title: '', value: 0 };
    case 'wait':
      return { amount: 1, unit: 'hours' };
    case 'condition':
      return { subject: 'tag_presence', operand: '', value: '' };
    case 'send_webhook':
      return { url: '', headers: {}, body_template: '' };
    case 'close_conversation':
      return {};
    default:
      return {};
  }
}

// ------------------------------------------------------------
// Account resources (tags, members, approved templates, pipelines)
//
// Loaded once at the builder root and shared via context so the
// tag / agent / template pickers below can offer existing resources
// by name instead of asking the user to paste raw UUIDs. Every picker
// falls back to a raw input when its list is empty (fresh account or
// an older deployment), so an automation is always authorable.
// ------------------------------------------------------------

interface AutomationResources {
  tags: TagRecord[];
  members: AccountMember[];
  /**
   * Templates que o canal ESCOLHIDO (`channelId` abaixo) pode enviar —
   * já filtrados por `useChannelTemplates` (SPEC 065 D-2). Com "Todos os
   * números" (`channelId === null`), a lista falha aberto: vem inteira,
   * sem filtrar, e `wabaLabels` é o que deixa o autor ver a qual número
   * cada opção pertence antes de escolher.
   */
  templates: MessageTemplate[];
  customFields: CustomField[];
  pipelines: PipelineOption[];
  stages: PipelineStageOption[];
  /** Canal a que a automação está escopada — mesmo valor de `state.channel_id`,
   *  exposto para os avisos de capacidade por passo (SPEC 065 §7.2). */
  channelId: string | null;
  /**
   * `waba_id → nome(s) de canal`, só populado quando `channelId` é
   * `null` — é exatamente quando a lista de templates mistura WABAs
   * diferentes e o selo evita reproduzir o `#132001` (escolher um
   * template de um WABA que este canal não fala) às cegas.
   */
  wabaLabels: Map<string, string>;
}

interface PipelineOption {
  id: string;
  name: string;
}

interface PipelineStageOption {
  id: string;
  name: string;
  pipeline_id: string;
  position: number;
}

const ResourcesContext = createContext<AutomationResources>({
  tags: [],
  members: [],
  templates: [],
  customFields: [],
  pipelines: [],
  stages: [],
  channelId: null,
  wabaLabels: new Map(),
});

function useResources(): AutomationResources {
  return useContext(ResourcesContext);
}

function ResourcesProvider({
  channelId,
  children,
}: {
  channelId: string | null;
  children: ReactNode;
}) {
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<PipelineStageOption[]>([]);
  // SPEC 065 D-2 — o mesmo hook que o passo "escolher template" da
  // campanha usa. Substitui a leitura direta de `message_templates` que
  // havia aqui: com `channelId` (o WABA do canal), a lista já vem
  // filtrada; com `null` ("Todos os números"), falha aberto e devolve
  // tudo — mesmo comportamento de antes desta SPEC.
  const { templates } = useChannelTemplates(channelId);
  const [wabaLabels, setWabaLabels] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    // Tags and custom fields come straight from the DB — RLS scopes
    // them to the caller's account.
    void (async () => {
      const [tagsRes, customFieldsRes, pipelinesRes, stagesRes] =
        await Promise.all([
          supabase.from('tags').select('*').order('name'),
          supabase.from('custom_fields').select('*').order('field_name'),
          supabase.from('pipelines').select('id, name').order('name'),
          supabase
            .from('pipeline_stages')
            .select('id, name, pipeline_id, position')
            .order('position'),
        ]);
      if (cancelled) return;
      setTags((tagsRes.data as TagRecord[] | null) ?? []);
      setCustomFields((customFieldsRes.data as CustomField[] | null) ?? []);
      setPipelines((pipelinesRes.data as PipelineOption[] | null) ?? []);
      setStages((stagesRes.data as PipelineStageOption[] | null) ?? []);
    })();

    // Members go through the API so we inherit its email-visibility
    // rules (agents/viewers don't see emails). Unreachable on older
    // deployments → pickers fall back to a raw agent-id input.
    void (async () => {
      try {
        const res = await fetch('/api/account/members', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as { members?: AccountMember[] };
        if (!cancelled) setMembers(json.members ?? []);
      } catch {
        // Members endpoint absent — caller falls back to raw input.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Selo de WABA na lista de templates (SPEC 065 §7.2 item 2) — só faz
  // sentido buscar quando a lista pode misturar WABAs, ou seja, com
  // "Todos os números". Mesma fonte que a aba WhatsApp Oficial usa
  // (`GET /api/whatsapp/config`), pelo mesmo motivo documentado em
  // `template-manager.tsx`: já devolve `waba_id` sem segredo nenhum.
  useEffect(() => {
    if (channelId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setWabaLabels(new Map());
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/whatsapp/config', { cache: 'no-store' });
        const payload = await res.json().catch(() => null);
        const channels = (payload?.channels ?? []) as {
          channel_id: string;
          name: string;
          is_default: boolean;
          waba_id: string | null;
        }[];
        if (cancelled || !channels.length) return;
        const groups = buildWabaGroups(
          channels.map((c) => ({
            channelId: c.channel_id,
            name: c.name,
            isDefault: c.is_default,
            wabaId: c.waba_id,
          }))
        );
        setWabaLabels(new Map(groups.map((g) => [g.wabaId, g.label])));
      } catch {
        // Best-effort: sem grupos, a lista aparece sem selo — nunca
        // impede escolher um template, só perde a pista visual.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  return (
    <ResourcesContext.Provider
      value={{
        tags,
        members,
        templates,
        customFields,
        pipelines,
        stages,
        channelId,
        wabaLabels,
      }}
    >
      {children}
    </ResourcesContext.Provider>
  );
}

export const SELECT_CLASS =
  'w-full rounded-md border border-border bg-muted px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none';

/** Tag dropdown by name + color, storing the tag's id. Falls back to a
 *  raw id input when no tags exist yet. Exported: `VisualCronBuilder`
 *  (SPEC 046 §5.2) reuses it for the schedule trigger's audience
 *  picker, inside the same `ResourcesProvider` tree. */
export function TagSelect({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const { tags } = useResources();
  if (tags.length === 0) {
    return (
      <Input
        placeholder={t('tags.placeholder')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-muted text-foreground"
      />
    );
  }
  const selected = tags.find((t) => t.id === value);
  return (
    <div className="flex items-center gap-2">
      <span
        className="border-border h-3 w-3 shrink-0 rounded-full border"
        style={{ backgroundColor: selected?.color ?? 'transparent' }}
        aria-hidden
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={SELECT_CLASS}
      >
        <option value="">{t('tags.select')}</option>
        {tags.map((tg) => (
          <option key={tg.id} value={tg.id}>
            {tg.name}
          </option>
        ))}
        {/* Preserve a saved tag that's since been deleted so editing an
            existing automation doesn't silently drop it. */}
        {value && !selected && (
          <option value={value}>{t('tags.unknown', { id: value })}</option>
        )}
      </select>
    </div>
  );
}

/** Contact-field dropdown for "Update Contact Field": built-in columns plus
 *  any account custom fields (stored as `custom:<id>`). A saved custom field
 *  that's since been deleted is preserved as a labelled option so editing an
 *  existing automation doesn't silently drop it. */
function ContactFieldSelect({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const { customFields } = useResources();
  const customValue = value.startsWith('custom:') ? value : '';
  const knownCustom =
    customValue && customFields.some((f) => `custom:${f.id}` === customValue);
  return (
    <select
      value={value || 'name'}
      onChange={(e) => onChange(e.target.value)}
      className={SELECT_CLASS}
    >
      <option value="name">{t('fields.name')}</option>
      <option value="email">{t('fields.email')}</option>
      <option value="company">{t('fields.company')}</option>
      {customFields.length > 0 && (
        <optgroup label={t('fields.customFields')}>
          {customFields.map((f) => (
            <option key={f.id} value={`custom:${f.id}`}>
              {f.field_name}
            </option>
          ))}
        </optgroup>
      )}
      {customValue && !knownCustom && (
        <option value={customValue}>
          {t('fields.unknown', { id: customValue })}
        </option>
      )}
    </select>
  );
}

/** Agent dropdown by name, storing the member's user_id. Falls back to
 *  a raw id input when the member list is unavailable. */
function AgentSelect({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const { members } = useResources();
  if (members.length === 0) {
    return (
      <Input
        placeholder={t('agents.placeholder')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-muted text-foreground"
      />
    );
  }
  const selected = members.find((m) => m.user_id === value);
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={SELECT_CLASS}
    >
      <option value="">{t('agents.select')}</option>
      {members.map((m) => (
        <option key={m.user_id} value={m.user_id}>
          {m.full_name || m.email || m.user_id}
        </option>
      ))}
      {value && !selected && (
        <option value={value}>{t('agents.unknown', { id: value })}</option>
      )}
    </select>
  );
}

/** Pipeline + stage picker for Create Deal. The automation stores ids because
 *  the engine writes directly to deals, but authors should choose by name. */
function DealPipelineFields({
  pipelineId,
  stageId,
  onChange,
  t,
}: {
  pipelineId: string;
  stageId: string;
  onChange: (patch: { pipeline_id: string; stage_id: string }) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const { pipelines, stages } = useResources();

  if (pipelines.length === 0) {
    return (
      <>
        <FieldBlock label={t('pipelines.pipelineIdLabel')}>
          <Input
            value={pipelineId}
            onChange={(e) =>
              onChange({ pipeline_id: e.target.value, stage_id: stageId })
            }
            className="bg-muted text-foreground"
          />
        </FieldBlock>
        <FieldBlock label={t('pipelines.stageIdLabel')}>
          <Input
            value={stageId}
            onChange={(e) =>
              onChange({ pipeline_id: pipelineId, stage_id: e.target.value })
            }
            className="bg-muted text-foreground"
          />
        </FieldBlock>
      </>
    );
  }

  const selectedPipeline = pipelines.find((p) => p.id === pipelineId);
  const stageOptions = stages.filter((s) => s.pipeline_id === pipelineId);
  const selectedStage = stageOptions.find((s) => s.id === stageId);

  return (
    <>
      <FieldBlock label={t('pipelines.pipelineLabel')}>
        <select
          value={pipelineId}
          onChange={(e) => {
            const nextPipelineId = e.target.value;
            const firstStage = stages.find(
              (s) => s.pipeline_id === nextPipelineId
            );
            onChange({
              pipeline_id: nextPipelineId,
              stage_id: firstStage?.id ?? '',
            });
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t('pipelines.selectPipeline')}</option>
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          {pipelineId && !selectedPipeline && (
            <option value={pipelineId}>
              {t('pipelines.unknownPipeline', { id: pipelineId })}
            </option>
          )}
        </select>
      </FieldBlock>
      <FieldBlock label={t('pipelines.stageLabel')}>
        <select
          value={stageId}
          onChange={(e) =>
            onChange({ pipeline_id: pipelineId, stage_id: e.target.value })
          }
          className={SELECT_CLASS}
          disabled={!pipelineId || stageOptions.length === 0}
        >
          <option value="">
            {pipelineId
              ? t('pipelines.selectStage')
              : t('pipelines.selectPipelineFirst')}
          </option>
          {stageOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          {stageId && pipelineId && !selectedStage && (
            <option value={stageId}>
              {t('pipelines.unknownStage', { id: stageId })}
            </option>
          )}
        </select>
      </FieldBlock>
    </>
  );
}

/** Template dropdown showing approved templates by name + language,
 *  storing both template_name and language. Falls back to manual name +
 *  language inputs when no approved templates are synced yet. */
function SendTemplateFields({
  templateName,
  language,
  onChange,
  t,
}: {
  templateName: string;
  language: string;
  onChange: (patch: { template_name: string; language: string }) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const { templates, channelId, wabaLabels } = useResources();

  if (templates.length === 0) {
    return (
      <>
        <FieldBlock label={t('templates.templateNameLabel')}>
          <Input
            value={templateName}
            onChange={(e) =>
              onChange({ template_name: e.target.value, language })
            }
            className="bg-muted text-foreground"
          />
        </FieldBlock>
        <FieldBlock label={t('templates.languageLabel')}>
          <Input
            value={language}
            onChange={(e) =>
              onChange({
                template_name: templateName,
                language: e.target.value,
              })
            }
            className="bg-muted text-foreground"
          />
        </FieldBlock>
      </>
    );
  }

  // Encode name + language in the option value so two templates that
  // share a name across languages stay distinct.
  const toValue = (name: string, lang: string) => `${name}::${lang}`;
  const current = templateName ? toValue(templateName, language) : '';
  const hasMatch = templates.some(
    (t) => toValue(t.name, t.language ?? 'en_US') === current
  );

  return (
    <FieldBlock label={t('templates.templateLabel')}>
      <select
        value={current}
        onChange={(e) => {
          const [name, lang] = e.target.value.split('::');
          onChange({ template_name: name ?? '', language: lang ?? '' });
        }}
        className={SELECT_CLASS}
      >
        <option value="">{t('templates.select')}</option>
        {templates.map((tmpl) => {
          const lang = tmpl.language ?? 'en_US';
          // SPEC 065 §7.2 item 2 — só com "Todos os números" (sem
          // `channelId`) a lista mistura WABAs; o selo é o que deixa o
          // autor ver qual número cada template pertence ANTES de
          // escolher (senão `assertTemplateChannelCompatible` recusa no
          // disparo, sem que a tela tenha dado nenhuma pista aqui).
          const wabaSuffix =
            !channelId && tmpl.waba_id && wabaLabels.get(tmpl.waba_id)
              ? ` — ${wabaLabels.get(tmpl.waba_id)}`
              : '';
          return (
            <option key={tmpl.id} value={toValue(tmpl.name, lang)}>
              {tmpl.name} ({lang}){wabaSuffix}
            </option>
          );
        })}
        {current && !hasMatch && (
          <option value={current}>
            {t('templates.unknown', {
              name: templateName,
              lang: language || t('templates.unknownLang'),
            })}
          </option>
        )}
      </select>
    </FieldBlock>
  );
}

/**
 * Shared by send_message / send_buttons / send_list (SPEC 045 §5.3,
 * §5.7). Lets the author decide what happens if the 24h session
 * window is already closed when this step actually runs — the engine
 * checks this at send time, not at the moment a `wait` step upstream
 * was enqueued.
 */
function WindowGuardFields({
  cfg,
  onChange,
  t,
}: {
  cfg: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  // Mirrors the engine's read default (§5.3.2): a step_config saved
  // before this field existed has no key here, and must display —
  // and execute — as 'fail', not silently switch to 'skip'.
  const action = (cfg.on_window_closed as string) ?? 'fail';
  const fallback = (cfg.fallback_template as Record<string, unknown>) ?? {};

  // PRD 047 §10.2. A opção só aparece quando existe instância QRCode
  // conectada: um item de menu que sempre falha é pior que a ausência
  // do item. Hoje a lista é sempre vazia (a camada de canais chega na
  // F1/F3), então nada muda na interface até lá.
  const channels = eligibleFallbackChannels(useFallbackChannels());
  const coldSend = useColdSendPolicy();
  const canFallbackToChannel = channels.length > 0;

  return (
    <>
      <FieldBlock label={t('config.onWindowClosedLabel')}>
        <select
          value={action}
          onChange={(e) => onChange({ on_window_closed: e.target.value })}
          className={SELECT_CLASS}
        >
          <option value="skip">{t('config.onWindowClosed.skip')}</option>
          <option value="fail">{t('config.onWindowClosed.fail')}</option>
          <option value="fallback_template">
            {t('config.onWindowClosed.fallback_template')}
          </option>
          {canFallbackToChannel && (
            <option value="fallback_channel">
              {t('config.onWindowClosed.fallback_channel')}
            </option>
          )}
        </select>
        <p className="text-muted-foreground mt-1 text-[11px]">
          {t('config.onWindowClosedHint')}
        </p>
      </FieldBlock>
      {action === 'fallback_template' && (
        <SendTemplateFields
          templateName={(fallback.template_name as string) ?? ''}
          language={(fallback.language as string) ?? ''}
          onChange={(patch) =>
            onChange({ fallback_template: { ...fallback, ...patch } })
          }
          t={t}
        />
      )}
      {action === 'fallback_channel' && canFallbackToChannel && (
        <FieldBlock label={t('config.fallbackChannelLabel')}>
          <select
            value={(cfg.fallback_channel_id as string) ?? ''}
            onChange={(e) => onChange({ fallback_channel_id: e.target.value })}
            className={SELECT_CLASS}
          >
            <option value="">{t('config.fallbackChannelPlaceholder')}</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-amber-500">
            {t('config.fallbackChannelWarning')}
          </p>
          {/* PRD 047 §10.3. Quem configura os tetos é o dono do sistema,
              no .env; quem precisa saber com que volume pode contar é
              quem monta a automação. */}
          {coldSend?.enabled && (
            <p className="text-muted-foreground mt-1 text-[11px]">
              {t('config.coldSendPolicy', {
                perDay: coldSend.perDay,
                perHour: coldSend.perHour,
                interval: coldSend.minIntervalSeconds,
                silence: coldSend.silenceHours,
              })}
            </p>
          )}
        </FieldBlock>
      )}
    </>
  );
}

// ------------------------------------------------------------
// Main builder component
// ------------------------------------------------------------

export function AutomationBuilder({ initial }: { initial: BuilderInitial }) {
  const router = useRouter();
  const t = useTranslations('Automations.builder');
  const isEditing = !!initial.id;
  const [state, setState] = useState<BuilderInitial>(() =>
    normalizeInitial(initial)
  );
  // O que está gravado (ou o ponto de partida, numa automação nova).
  const [saved, setSaved] = useState<BuilderInitial>(state);
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const unsaved = useMemo(
    () => JSON.stringify(state) !== JSON.stringify(saved),
    [state, saved]
  );
  useUnsavedChanges(unsaved);
  // Numa automação que já existe vale o gravado: é ele que explica por que
  // ela não dispara, e é o que o diagnóstico lê.
  const declared = isEditing ? saved : state;
  useScreenContext({
    module: 'automation',
    facts: automationFacts(declared, { steps: declared.steps }),
    refs: { automation_id: initial.id },
  });

  function patchTop<K extends keyof BuilderInitial>(
    key: K,
    value: BuilderInitial[K]
  ) {
    setState((s) => ({ ...s, [key]: value }));
  }

  // Troca explícita de tipo de gatilho pelo usuário: reseta
  // trigger_config para o padrão do tipo novo (§5.5) em vez de manter
  // as chaves do tipo anterior. Só é chamada pelo <select> do
  // TriggerCard, nunca pela carga inicial de `initial`.
  function changeTriggerType(next: AutomationTriggerType) {
    setState((s) => ({
      ...s,
      trigger_type: next,
      trigger_config: DEFAULT_TRIGGER_CONFIG[next] ?? {},
    }));
  }

  // Troca de canal (SPEC 065, achado de code review): o WABA muda junto,
  // então qualquer send_template/fallback_template já escolhido pode não
  // servir mais para o número novo. Sem isto a automação salvava/ativava
  // normalmente e só falhava em runtime, silenciosa, com
  // `template_waba_mismatch` em `automation_logs` — o mesmo cuidado que
  // o assistente de disparo já tem em `handleChannelChange`.
  function changeChannelScope(next: string | null) {
    setState((s) => {
      if (next === s.channel_id) return s;
      const { steps, cleared } = clearTemplateSteps(s.steps);
      if (cleared) {
        toast.warning(t('channelScope.templateResetWarning'));
      }
      return { ...s, channel_id: next, steps };
    });
  }

  // --- Step tree mutations (immutable) ---

  function updateStep(
    path: StepPath,
    updater: (s: BuilderStep) => BuilderStep
  ) {
    setState((s) => ({ ...s, steps: mapAtPath(s.steps, path, updater) }));
  }

  function addStepAt(
    parent: ParentScope,
    index: number,
    type: AutomationStepType
  ) {
    const node: BuilderStep = {
      cid: cid(),
      step_type: type,
      step_config: blankConfig(type),
      branches: type === 'condition' ? { yes: [], no: [] } : undefined,
    };
    setState((s) => ({ ...s, steps: insertAt(s.steps, parent, index, node) }));
    setExpandedId(node.cid);
  }

  function deleteStepAt(path: StepPath) {
    setState((s) => ({ ...s, steps: removeAt(s.steps, path) }));
  }

  function moveStepAt(path: StepPath, direction: -1 | 1) {
    setState((s) => ({ ...s, steps: moveAt(s.steps, path, direction) }));
  }

  async function save() {
    setSaving(true);
    try {
      const payload = {
        name: state.name || 'Untitled automation',
        description: state.description || null,
        trigger_type: state.trigger_type,
        trigger_config: state.trigger_config,
        channel_id: state.channel_id,
        is_active: state.is_active,
        steps: toApiSteps(state.steps),
      };

      const res = isEditing
        ? await fetch(`/api/automations/${initial.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(`/api/automations`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // SPEC 090 Q-24: someone else saved (or toggled) this automation
        // between the server's read and its write. Nothing was saved.
        if (res.status === 409 && body?.reason === 'modified') {
          toast.error(t('toasts.modified'));
          return;
        }
        // If the server blocked activation with validation issues,
        // surface the first concrete problem so the user can fix it
        // without opening DevTools for the full array.
        const firstIssue: { path?: string; message?: string } | undefined =
          body?.issues?.[0];
        if (firstIssue?.message) {
          toast.error(firstIssue.message, {
            description: firstIssue.path ? `at ${firstIssue.path}` : undefined,
          });
        } else {
          toast.error(body?.error ?? t('toasts.saveFailed'));
        }
        return;
      }
      toast.success(isEditing ? t('toasts.saved') : t('toasts.created'));
      setSaved(state);
      if (!isEditing && body?.automation?.id) {
        router.replace(`/automations/${body.automation.id}/edit`);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-background fixed inset-0 flex flex-col">
      {/* Top bar. At sub-sm widths the "Active" label is hidden and the
          switch moves to the right of the save button, so the name input
          gets maximum width. */}
      <header className="border-border bg-card/80 flex flex-shrink-0 flex-col gap-2 border-b px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => router.push('/automations')}
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md transition-colors"
            aria-label={t('backToAutomations')}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <input
            value={state.name}
            onChange={(e) => patchTop('name', e.target.value)}
            placeholder={t('untitled')}
            className="text-foreground placeholder:text-muted-foreground focus:bg-muted min-w-0 flex-1 rounded-md bg-transparent px-2 py-1 text-sm font-semibold focus:outline-none sm:text-base"
          />
          <div className="text-muted-foreground flex items-center gap-2 text-xs">
            <span className="hidden sm:inline">{t('active')}</span>
            <Switch
              checked={state.is_active}
              onCheckedChange={(v) => patchTop('is_active', !!v)}
              aria-label={t('activeAria')}
            />
          </div>
          {/* Esta tela cobre o header, onde o botão do Assistente fica. */}
          <AssistantButton />
          <Button
            onClick={save}
            disabled={saving}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isEditing ? t('save') : t('saveDraft')}
          </Button>
        </div>
        {/* "Vale para o número" (SPEC 065 D-4/D-10) — ao lado de nome e
            gatilho, não dentro do card do gatilho: escopo é uma
            propriedade da automação inteira, não do disparo. */}
        <ChannelScopeSelect
          channelId={state.channel_id}
          onChange={changeChannelScope}
          t={t}
        />
      </header>

      {/* Canvas */}
      <div className="relative flex-1 overflow-y-auto">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] [background-size:20px_20px]" />
        <div className="relative mx-auto flex max-w-2xl flex-col items-center gap-0 px-4 py-10">
          <ResourcesProvider channelId={state.channel_id}>
            <TriggerCard
              type={state.trigger_type}
              config={state.trigger_config}
              onTypeChange={changeTriggerType}
              onConfigChange={(c) => patchTop('trigger_config', c)}
              t={t}
            />
            <StepList
              steps={state.steps}
              parentPath={[]}
              expandedId={expandedId}
              setExpandedId={setExpandedId}
              updateStep={updateStep}
              addStepAt={addStepAt}
              deleteStepAt={deleteStepAt}
              moveStepAt={moveStepAt}
            />
          </ResourcesProvider>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------
// Channel scope — "Vale para o número" (SPEC 065 D-4/D-10)
// ------------------------------------------------------------

/**
 * NULL = "Todos os números", a primeira opção e o padrão — é o
 * comportamento de toda automação criada antes desta SPEC, então nada
 * muda para quem nunca mexe aqui. Escolher um canal específico decide
 * DUAS coisas só (D-4): o gatilho passa a só disparar em eventos
 * daquele canal, e um passo de envio sem conversa abre a conversa nele
 * (D-5) — nunca redireciona a resposta de uma conversa já existente.
 *
 * A lista vem de `selectableChannels(..., 'scope')`: aceita qualquer
 * tipo de canal (inclusive QRCode), porque escopar a uma instância sem
 * capacidade de template/broadcast é legítimo — a automação pode não
 * usar nenhum passo que precise dela.
 */
function ChannelScopeSelect({
  channelId,
  onChange,
  t,
}: {
  channelId: string | null;
  onChange: (v: string | null) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const accountChannels = useAccountChannels();
  const channels = useMemo(
    () =>
      selectableChannels(Array.from(accountChannels.byId.values()), 'scope'),
    [accountChannels.byId]
  );

  // Conta sem canal nenhum (deploy novo, camada de canais ainda não
  // alcançada): nada a escolher, e um seletor com uma opção só
  // ("Todos os números") seria ruído puro.
  if (channels.length === 0) return null;

  return (
    <div className="flex items-center gap-2 pl-11">
      <label className="text-muted-foreground shrink-0 text-xs font-medium">
        {t('channelScope.label')}
      </label>
      <select
        value={channelId ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        className={`${SELECT_CLASS} max-w-xs`}
      >
        <option value="">{t('channelScope.allChannels')}</option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.identifier ? ` — ${c.identifier}` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

// ------------------------------------------------------------
// Trigger card
// ------------------------------------------------------------

function TriggerCard({
  type,
  config,
  onTypeChange,
  onConfigChange,
  t,
}: {
  type: AutomationTriggerType;
  config: Record<string, unknown>;
  onTypeChange: (t: AutomationTriggerType) => void;
  onConfigChange: (c: Record<string, unknown>) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [open, setOpen] = useState(false);
  return (
    // Card width: full on mobile, fixed 320px on sm+. The canvas wrapper
    // (max-w-2xl + px-4) keeps this tidy on tablet/desktop.
    <div className="z-10 w-full max-w-[320px] sm:w-80">
      <div className="border-border bg-card rounded-lg border border-l-4 border-l-blue-500 shadow-lg">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-500/10 text-blue-400">
            <Zap className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] tracking-wide text-blue-300 uppercase">
              {t('trigger')}
            </div>
            <div className="text-foreground truncate text-sm font-medium">
              {t(`triggers.${type}.label`)}
            </div>
          </div>
          <ChevronDown
            className={cn(
              'text-muted-foreground h-4 w-4 transition-transform',
              open && 'rotate-180'
            )}
          />
        </button>
        {open && (
          <div className="border-border space-y-3 border-t px-4 py-3">
            <div>
              <label className="text-muted-foreground mb-1 block text-xs font-medium">
                {t('triggerType')}
              </label>
              <select
                value={type}
                onChange={(e) =>
                  onTypeChange(e.target.value as AutomationTriggerType)
                }
                className="border-border bg-muted text-foreground focus:border-primary w-full rounded-md border px-2 py-1.5 text-sm focus:outline-none"
              >
                {TRIGGER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {t(`triggers.${o.value}.label`)}
                  </option>
                ))}
              </select>
              <p className="text-muted-foreground mt-1 text-[11px]">
                {t(`triggers.${type}.hint`)}
              </p>
            </div>
            {type === 'keyword_match' && (
              <KeywordMatchConfig
                config={config as unknown as KeywordMatchTriggerConfig}
                onChange={onConfigChange}
                t={t}
              />
            )}
            {type === 'interactive_reply' && (
              <InteractiveReplyConfig
                config={config}
                onChange={onConfigChange}
                t={t}
              />
            )}
            {type === 'tag_added' && (
              <div>
                <label className="text-muted-foreground mb-1 block text-xs font-medium">
                  {t('config.tagLabel')}
                </label>
                <TagSelect
                  value={(config.tag_id as string) ?? ''}
                  onChange={(v) => onConfigChange({ ...config, tag_id: v })}
                  t={t}
                />
              </div>
            )}
            {type === 'time_based' && (
              <VisualCronBuilder
                config={config}
                onChange={onConfigChange}
                t={t}
              />
            )}
            {type === 'session_window_expiring' && (
              <SessionWindowMarginConfig
                config={config}
                onChange={onConfigChange}
                t={t}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Antecedência do trigger `session_window_expiring` (SPEC 045 §5.7).
 *
 * Editado em HORAS porque é assim que a decisão é tomada ("avise 4h
 * antes"), mas gravado em MINUTOS: a margem também define a largura da
 * faixa de elegibilidade, que o cron de 5 min precisa conseguir acertar,
 * e minutos é a unidade em que esse raciocínio fecha. `step={0.25}`
 * existe para o piso de 15 min continuar alcançável pela UI — múltiplos
 * de 0,25h são exatos em ponto flutuante, então a conversão não perde
 * nada.
 */
function SessionWindowMarginConfig({
  config,
  onChange,
  t,
}: {
  config: Record<string, unknown>;
  onChange: (c: Record<string, unknown>) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const minutes = resolveMarginMinutes(config);
  const hours = minutes / 60;
  // SPEC 049 §5.1.3 — this trigger never fires on an account whose
  // channels have no 24h session window to expire (QR only).
  const accountChannels = useFallbackChannels();
  const noWindowChannel =
    accountChannelCoverage(accountChannels, 'sessionWindow24h') === 'none';

  return (
    <div>
      <label className="text-muted-foreground mb-1 block text-xs font-medium">
        {t('marginLabel')}
      </label>
      <Input
        type="number"
        min={MIN_MARGIN_MINUTES / 60}
        max={MAX_MARGIN_MINUTES / 60}
        step={0.25}
        value={hours}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (!Number.isFinite(next)) return;
          onChange({
            ...config,
            margin_minutes: Math.min(
              MAX_MARGIN_MINUTES,
              Math.max(MIN_MARGIN_MINUTES, Math.round(next * 60))
            ),
          });
        }}
        className="bg-muted text-foreground"
      />
      <p className="text-muted-foreground mt-1 text-[11px]">
        {t('marginHint', { minutes })}
      </p>
      {minutes > MARGIN_WARN_ABOVE_MINUTES && (
        <p className="mt-1 text-[11px] text-amber-400">{t('marginWarn')}</p>
      )}
      {noWindowChannel && (
        <p className="mt-1 text-[11px] text-amber-400">
          {t('sessionWindowCoverageWarn')}
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <Switch
          checked={resolveIgnoreBusinessHours(config)}
          onCheckedChange={(v) =>
            onChange({ ...config, ignore_business_hours: !!v })
          }
          aria-label={t('ignoreBusinessHoursLabel')}
        />
        <label className="text-foreground text-xs">
          {t('ignoreBusinessHoursLabel')}
        </label>
      </div>
      <p className="text-muted-foreground mt-1 text-[11px]">
        {t('ignoreBusinessHoursHint')}
      </p>
    </div>
  );
}

/**
 * SPEC 049 §5.1.2 — inline mirror of `lib/automations/validate.ts`'s
 * channel-capability check, shown while editing instead of only after a
 * failed save. `'none'` reuses the amber warning styling the margin
 * field above already established; the wording still distinguishes
 * "will never work" from "works on some channels" because only the
 * former blocks activation server-side.
 */
/**
 * SPEC 065 §7.2 item 3 — quando a automação está ESCOPADA a um canal
 * (`channelId`, lido do contexto de recursos), o aviso deixa de ser
 * "cobertura da conta" e vira "este número específico sabe fazer isto?".
 * Um passo de template numa automação escopada a uma instância QRCode é
 * o exemplo canônico: `accountChannelCoverage` (com "Todos os números")
 * diria "some" e deixaria passar batido — aqui a resposta certa é
 * recusar, porque É ESTE canal, e só ele, que vai tentar enviar.
 */
function ChannelCapabilityNotice({
  channels,
  capability,
  t,
}: {
  channels: { id: string; type: ChannelType }[];
  capability: ChannelCapabilityKey;
  t: ReturnType<typeof useTranslations>;
}) {
  const { channelId } = useResources();

  if (channelId) {
    const channel = channels.find((c) => c.id === channelId);
    // Canal apagado sem `channel_id` mais gravado: a 075 já desativa a
    // automação nesse caso (D-8) — nada a avisar aqui além disso.
    if (!channel) return null;
    if (can(channel.type, capability)) return null;
    return (
      <p className="mt-1 text-[11px] text-amber-400">
        {t('channelCapabilityScopedWarn')}
      </p>
    );
  }

  const coverage = accountChannelCoverage(channels, capability);
  if (coverage === 'all') return null;
  return (
    <p className="mt-1 text-[11px] text-amber-400">
      {coverage === 'none'
        ? t('channelCapabilityNoneWarn')
        : t('channelCapabilitySomeWarn')}
    </p>
  );
}

function KeywordMatchConfig({
  config,
  onChange,
  t,
}: {
  config: KeywordMatchTriggerConfig;
  onChange: (c: Record<string, unknown>) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const keywords = config?.keywords ?? [];
  // Keep a local draft string so the comma and trailing space aren't
  // stripped on every keystroke (which made multi-word, comma-separated
  // entry like "SEO, search engine optimization" impossible to type).
  // We only parse into the keywords array on blur, then re-display the
  // cleaned, rejoined form. Seeded once on mount; this component remounts
  // when the trigger type changes, so the seed stays in sync.
  const [draft, setDraft] = useState(keywords.join(', '));

  // Persist the default the <select> displays. The dropdown falls back to
  // "contains" for display, but leaving it untouched would otherwise omit
  // match_type from the saved config — and activation validation then
  // rejected it (trigger.match_type). Seed once on mount; the component
  // remounts when the trigger type changes, matching the keywords draft.
  useEffect(() => {
    if (config?.match_type == null) {
      onChange({ ...config, match_type: 'contains' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function commit() {
    const parsed = draft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setDraft(parsed.join(', '));
    onChange({ ...config, keywords: parsed });
  }

  return (
    <div className="space-y-2">
      <div>
        <label className="text-muted-foreground mb-1 block text-xs font-medium">
          {t('keywords')}
        </label>
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
          placeholder={t('keywordsHint')}
          className="bg-muted text-foreground"
        />
      </div>
      <div>
        <label className="text-muted-foreground mb-1 block text-xs font-medium">
          {t('config.matchType')}
        </label>
        <select
          value={config?.match_type ?? 'contains'}
          onChange={(e) =>
            onChange({
              ...config,
              match_type: e.target.value as 'exact' | 'contains',
            })
          }
          className="border-border bg-muted text-foreground w-full rounded-md border px-2 py-1.5 text-sm focus:outline-none"
        >
          <option value="contains">{t('config.matchContains')}</option>
          <option value="exact">{t('config.matchExact')}</option>
        </select>
      </div>
    </div>
  );
}

function InteractiveReplyConfig({
  config,
  onChange,
  t,
}: {
  config: Record<string, unknown>;
  onChange: (c: Record<string, unknown>) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const ids = (config?.reply_ids as string[] | undefined) ?? [];
  // Same local-draft-then-commit pattern as KeywordMatchConfig so
  // commas + spaces survive keystrokes.
  const [draft, setDraft] = useState(ids.join(', '));

  function commit() {
    const parsed = draft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setDraft(parsed.join(', '));
    onChange({ ...config, reply_ids: parsed });
  }

  return (
    <div>
      <label className="text-muted-foreground mb-1 block text-xs font-medium">
        {t('replyIds')}
      </label>
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        placeholder={t('replyIdsHint')}
        className="bg-muted text-foreground font-mono"
      />
      <p className="text-muted-foreground mt-1 text-[11px]">
        {t('replyIdsHelp')}
      </p>
    </div>
  );
}

// ------------------------------------------------------------
// Step list + card + connectors
// ------------------------------------------------------------

type ParentScope =
  | { kind: 'root' }
  | { kind: 'branch'; parentCid: string; branch: 'yes' | 'no' };

type StepPath = (
  | { kind: 'root'; index: number }
  | { kind: 'branch'; parentCid: string; branch: 'yes' | 'no'; index: number }
)[];

interface StepListProps {
  steps: BuilderStep[];
  parentPath: StepPath;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  updateStep: (
    path: StepPath,
    updater: (s: BuilderStep) => BuilderStep
  ) => void;
  addStepAt: (
    parent: ParentScope,
    index: number,
    type: AutomationStepType
  ) => void;
  deleteStepAt: (path: StepPath) => void;
  moveStepAt: (path: StepPath, direction: -1 | 1) => void;
}

function StepList(props: StepListProps) {
  const { steps, parentPath, ...rest } = props;
  const parentScope: ParentScope =
    parentPath.length === 0
      ? { kind: 'root' }
      : (() => {
          const last = parentPath[parentPath.length - 1];
          if (last.kind !== 'branch') return { kind: 'root' } as const;
          return {
            kind: 'branch',
            parentCid: last.parentCid,
            branch: last.branch,
          } as const;
        })();

  return (
    <div className="flex flex-col items-center">
      <AddButton onPick={(t) => props.addStepAt(parentScope, 0, t)} />
      {steps.map((step, idx) => (
        <StepRenderer
          key={step.cid}
          step={step}
          index={idx}
          total={steps.length}
          parentScope={parentScope}
          parentPath={parentPath}
          {...rest}
        />
      ))}
    </div>
  );
}

function StepRenderer({
  step,
  index,
  total,
  parentScope,
  parentPath,
  ...props
}: {
  step: BuilderStep;
  index: number;
  total: number;
  parentScope: ParentScope;
  parentPath: StepPath;
} & Omit<StepListProps, 'steps' | 'parentPath'>) {
  const t = useTranslations('Automations.builder');
  // `parentPath` já termina com um marcador de branch (com índice
  // placeholder 0) quando este passo está dentro de um Sim/Não —
  // `ConditionBranches` o monta assim de propósito. Precisamos
  // SUBSTITUIR esse último elemento pelo índice real deste passo, não
  // acrescentar um novo — apendar duplicava o segmento de branch e
  // fazia `mapAtPath`/`walkBranches` tentar descer mais um nível
  // (procurando `branches` dentro de um passo que não tem, ex.: "Enviar
  // mensagem"), e retornar sem aplicar nada via `if (!branches) return
  // branches`. Resultado: editar texto/config de qualquer passo aninhado
  // num branch não salvava nada, sem erro no console.
  const path: StepPath =
    parentScope.kind === 'root'
      ? [...parentPath, { kind: 'root', index }]
      : [
          ...parentPath.slice(0, -1),
          {
            kind: 'branch',
            parentCid: parentScope.parentCid,
            branch: parentScope.branch,
            index,
          },
        ];
  const meta = STEP_META[step.step_type];
  const Icon = meta.icon;
  const expanded = props.expandedId === step.cid;
  const isCondition = step.step_type === 'condition';
  // Card widths on mobile fill the full canvas column (max-w-2xl px-4
  // still keeps them reasonable). On sm+ the original fixed widths
  // come back so the flow visual stays recognisable.
  const width = isCondition
    ? 'w-full max-w-[400px] sm:w-[400px]'
    : 'w-full max-w-[320px] sm:w-80';

  return (
    <>
      <div className={cn('z-10 flex flex-col', width)}>
        <div
          className={cn(
            'border-border bg-card rounded-lg border border-l-4 shadow-lg',
            meta.border
          )}
        >
          <button
            type="button"
            onClick={() => props.setExpandedId(expanded ? null : step.cid)}
            className="flex w-full items-center gap-3 px-4 py-3 text-left"
          >
            <GripVertical
              className="text-muted-foreground h-4 w-4 flex-shrink-0"
              aria-hidden
            />
            <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-md">
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-muted-foreground text-[11px] tracking-wide uppercase">
                {isCondition
                  ? t('stepKind.condition')
                  : step.step_type === 'wait'
                    ? t('stepKind.wait')
                    : t('stepKind.action')}
              </div>
              <div className="text-foreground truncate text-sm font-medium">
                {t(`steps.${meta.label}`)}
              </div>
              <div className="text-muted-foreground truncate text-[11px]">
                {previewFor(step, t)}
              </div>
            </div>
            <ChevronDown
              className={cn(
                'text-muted-foreground h-4 w-4 transition-transform',
                expanded && 'rotate-180'
              )}
            />
          </button>
          {expanded && (
            <div className="border-border border-t px-4 py-3">
              <StepEditor
                step={step}
                onChange={(next) => props.updateStep(path, () => next)}
              />
              <div className="border-border mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === 0}
                    aria-label={t('moveUp')}
                    onClick={() => props.moveStepAt(path, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === total - 1}
                    aria-label={t('moveDown')}
                    onClick={() => props.moveStepAt(path, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => props.deleteStepAt(path)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('delete')}
                </Button>
              </div>
            </div>
          )}
        </div>

        {isCondition && (
          <ConditionBranches step={step} parentPath={path} {...props} />
        )}
      </div>

      {/* A condition branches into Yes/No (rendered above by
          ConditionBranches), so it has no linear "continue" path — adding
          the trailing connector here would produce a spurious third output. */}
      {!isCondition && (
        <AddButton onPick={(t) => props.addStepAt(parentScope, index + 1, t)} />
      )}
    </>
  );
}

function ConditionBranches({
  step,
  parentPath,
  ...props
}: {
  step: BuilderStep;
  parentPath: StepPath;
} & Omit<StepListProps, 'steps' | 'parentPath'>) {
  const t = useTranslations('Automations.builder');
  const yes = step.branches?.yes ?? [];
  const no = step.branches?.no ?? [];
  // Build the child scope by appending a branch marker. The scope the
  // StepList uses is driven by the LAST element of parentPath, so the
  // tail's `index` doesn't matter — it's replaced per child during walks.
  const yesPath: StepPath = [
    ...parentPath,
    { kind: 'branch', parentCid: step.cid, branch: 'yes', index: 0 },
  ];
  const noPath: StepPath = [
    ...parentPath,
    { kind: 'branch', parentCid: step.cid, branch: 'no', index: 0 },
  ];
  return (
    // Stack Yes/No vertically on mobile — two columns at 375px would
    // cram each branch to ~170px which is too narrow for the nested
    // cards. Two-column grid returns on sm+.
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <BranchColumn label={t('branches.yes')} color="text-primary">
        <StepList {...props} steps={yes} parentPath={yesPath} />
      </BranchColumn>
      <BranchColumn label={t('branches.no')} color="text-rose-400">
        <StepList {...props} steps={no} parentPath={noPath} />
      </BranchColumn>
    </div>
  );
}

function BranchColumn({
  label,
  color,
  children,
}: {
  label: string;
  color: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center">
      <div className={cn('mb-2 text-[11px] font-semibold uppercase', color)}>
        {label}
      </div>
      {children}
    </div>
  );
}

function AddButton({ onPick }: { onPick: (t: AutomationStepType) => void }) {
  const t = useTranslations('Automations.builder');
  return (
    <div className="relative flex flex-col items-center">
      <div className="bg-border h-4 w-[2px]" aria-hidden />
      <DropdownMenu>
        <DropdownMenuTrigger
          className="border-border bg-background text-muted-foreground hover:border-primary hover:bg-primary/10 hover:text-primary data-[popup-open]:border-primary data-[popup-open]:bg-primary/20 data-[popup-open]:text-primary flex h-8 w-8 items-center justify-center rounded-full border-2 border-dashed transition-colors"
          aria-label={t('addStep')}
        >
          <Plus className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="border-border bg-popover max-h-80 min-w-56 overflow-y-auto"
        >
          {ADDABLE_STEPS.map((tp) => {
            const Icon = STEP_META[tp].icon;
            return (
              <DropdownMenuItem key={tp} onClick={() => onPick(tp)}>
                <Icon className="h-4 w-4" />
                {t(`steps.${STEP_META[tp].label}`)}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="bg-border h-4 w-[2px]" aria-hidden />
    </div>
  );
}

// ------------------------------------------------------------
// Per-step config editor
// ------------------------------------------------------------

function StepEditor({
  step,
  onChange,
}: {
  step: BuilderStep;
  onChange: (s: BuilderStep) => void;
}) {
  const t = useTranslations('Automations.builder');
  const cfg = step.step_config;
  const set = (patch: Record<string, unknown>) =>
    onChange({ ...step, step_config: { ...cfg, ...patch } });
  // Only fetched here for the coverage notice below — send_buttons /
  // send_list / send_template are the sole readers, but the hook has to
  // sit above the switch (unconditional call).
  const accountChannels = useFallbackChannels();

  switch (step.step_type) {
    case 'send_message':
      return (
        <>
          <FieldBlock label={t('config.messageText')}>
            <Textarea
              value={(cfg.text as string) ?? ''}
              onChange={(e) => set({ text: e.target.value })}
              placeholder={t('config.placeholderMessageText')}
              className="bg-muted text-foreground min-h-24"
            />
          </FieldBlock>
          <WindowGuardFields cfg={cfg} onChange={set} t={t} />
        </>
      );
    case 'send_buttons':
    case 'send_list':
      // The whole step_config IS the interactive payload; the shared
      // builder edits it in place (and enforces Meta's limits + preview).
      //
      // The onChange below MERGES instead of replacing step_config
      // (SPEC 045 §5.3.1): InteractiveBuilder only knows about the
      // InteractiveMessagePayload shape and hands back exactly that on
      // every keystroke. A plain replace would silently drop
      // on_window_closed / fallback_template — fields that live in the
      // same JSONB but outside what InteractiveBuilder round-trips —
      // the instant the author edited a button after setting them.
      return (
        <>
          <InteractiveBuilder
            value={asInteractive(cfg)}
            onChange={(payload) =>
              onChange({
                ...step,
                step_config: { ...cfg, ...toStepConfig(payload) },
              })
            }
          />
          <WindowGuardFields cfg={cfg} onChange={set} t={t} />
          <ChannelCapabilityNotice
            channels={accountChannels}
            capability={
              step.step_type === 'send_buttons'
                ? 'interactiveButtons'
                : 'interactiveList'
            }
            t={t}
          />
        </>
      );
    case 'send_template':
      return (
        <>
          <SendTemplateFields
            templateName={(cfg.template_name as string) ?? ''}
            language={(cfg.language as string) ?? ''}
            onChange={(patch) => set(patch)}
            t={t}
          />
          <ChannelCapabilityNotice
            channels={accountChannels}
            capability="templates"
            t={t}
          />
        </>
      );
    case 'add_tag':
    case 'remove_tag':
      return (
        <FieldBlock label={t('config.tagLabel')}>
          <TagSelect
            value={(cfg.tag_id as string) ?? ''}
            onChange={(v) => set({ tag_id: v })}
            t={t}
          />
        </FieldBlock>
      );
    case 'assign_conversation':
      return (
        <>
          <FieldBlock label={t('config.modeLabel')}>
            <select
              value={(cfg.mode as string) ?? 'round_robin'}
              onChange={(e) => set({ mode: e.target.value })}
              className="border-border bg-muted text-foreground w-full rounded-md border px-2 py-1.5 text-sm"
            >
              <option value="round_robin">
                {t('config.modes.round_robin')}
              </option>
              <option value="specific">{t('config.modes.specific')}</option>
            </select>
          </FieldBlock>
          {cfg.mode === 'specific' && (
            <FieldBlock label={t('config.agentLabel')}>
              <AgentSelect
                value={(cfg.agent_id as string) ?? ''}
                onChange={(v) => set({ agent_id: v })}
                t={t}
              />
            </FieldBlock>
          )}
        </>
      );
    case 'update_contact_field':
      return (
        <>
          <FieldBlock label={t('config.fieldLabel')}>
            <ContactFieldSelect
              value={(cfg.field as string) ?? 'name'}
              onChange={(v) => set({ field: v })}
              t={t}
            />
          </FieldBlock>
          <FieldBlock label={t('config.valueLabel')}>
            <Input
              value={(cfg.value as string) ?? ''}
              onChange={(e) => set({ value: e.target.value })}
              placeholder={t('config.placeholderValue')}
              className="bg-muted text-foreground"
            />
          </FieldBlock>
        </>
      );
    case 'create_deal':
      return (
        <>
          <DealPipelineFields
            pipelineId={(cfg.pipeline_id as string) ?? ''}
            stageId={(cfg.stage_id as string) ?? ''}
            onChange={(patch) => set(patch)}
            t={t}
          />
          <FieldBlock label={t('config.titleLabel')}>
            <Input
              value={(cfg.title as string) ?? ''}
              onChange={(e) => set({ title: e.target.value })}
              className="bg-muted text-foreground"
            />
          </FieldBlock>
          <FieldBlock label={t('config.valueLabel')}>
            <Input
              type="number"
              value={(cfg.value as number) ?? 0}
              onChange={(e) => set({ value: Number(e.target.value) })}
              className="bg-muted text-foreground"
            />
          </FieldBlock>
        </>
      );
    case 'wait':
      // Um campo por linha. Duas colunas dentro de um card de 320px
      // deixavam ~130px por coluna, o que corta o rótulo "Quantidade" e
      // espreme o select de unidade.
      return (
        <>
          <FieldBlock label={t('config.amountLabel')}>
            <Input
              type="number"
              min={1}
              value={(cfg.amount as number) ?? 1}
              onChange={(e) =>
                set({ amount: Math.max(1, Number(e.target.value)) })
              }
              className="bg-muted text-foreground"
            />
          </FieldBlock>
          <FieldBlock label={t('config.unitLabel')}>
            <select
              value={(cfg.unit as string) ?? 'hours'}
              onChange={(e) => set({ unit: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="minutes">{t('config.units.minutes')}</option>
              <option value="hours">{t('config.units.hours')}</option>
              <option value="days">{t('config.units.days')}</option>
            </select>
          </FieldBlock>
        </>
      );
    case 'condition': {
      const subject = (cfg.subject as string) ?? 'tag_presence';
      return (
        <>
          <FieldBlock label={t('config.subjectLabel')}>
            <select
              value={subject}
              onChange={(e) => {
                const nextSubject = e.target.value;
                // Switching subject resets operand/value (SPEC 045 §5.4
                // item 1) — leaving a stale operand behind is invisible
                // in the UI but not to the engine: a tag UUID left over
                // from tag_presence would fall through session_window's
                // switch default and silently read as "open".
                set({
                  subject: nextSubject,
                  operand: nextSubject === 'session_window' ? 'open' : '',
                  value: '',
                });
              }}
              className="border-border bg-muted text-foreground w-full rounded-md border px-2 py-1.5 text-sm"
            >
              <option value="tag_presence">
                {t('config.subjects.tag_presence')}
              </option>
              <option value="contact_field">
                {t('config.subjects.contact_field')}
              </option>
              <option value="message_content">
                {t('config.subjects.message_content')}
              </option>
              <option value="time_of_day">
                {t('config.subjects.time_of_day')}
              </option>
              <option value="session_window">
                {t('config.subjects.session_window')}
              </option>
            </select>
          </FieldBlock>
          {subject === 'session_window' ? (
            <FieldBlock label={t('config.operandLabel')}>
              <select
                value={(cfg.operand as string) || 'open'}
                onChange={(e) => set({ operand: e.target.value })}
                className={SELECT_CLASS}
              >
                <option value="open">
                  {t('config.sessionWindowOperand.open')}
                </option>
                <option value="closed">
                  {t('config.sessionWindowOperand.closed')}
                </option>
                <option value="closing_soon">
                  {t('config.sessionWindowOperand.closing_soon')}
                </option>
              </select>
            </FieldBlock>
          ) : (
            <FieldBlock label={t('config.operandLabel')}>
              <Input
                placeholder={
                  subject === 'time_of_day'
                    ? t('config.placeholderTime')
                    : subject === 'contact_field'
                      ? t('config.placeholderContact')
                      : subject === 'tag_presence'
                        ? t('config.placeholderTag')
                        : ''
                }
                value={(cfg.operand as string) ?? ''}
                onChange={(e) => set({ operand: e.target.value })}
                className="bg-muted text-foreground"
              />
            </FieldBlock>
          )}
          {(subject === 'contact_field' || subject === 'message_content') && (
            <FieldBlock label={t('config.valueLabel')}>
              <Input
                value={(cfg.value as string) ?? ''}
                onChange={(e) => set({ value: e.target.value })}
                className="bg-muted text-foreground"
              />
            </FieldBlock>
          )}
          {subject === 'session_window' && cfg.operand === 'closing_soon' && (
            <FieldBlock label={t('config.sessionWindowMinutesLabel')}>
              <Input
                type="number"
                min={1}
                placeholder="240"
                value={(cfg.value as string) ?? ''}
                onChange={(e) => set({ value: e.target.value })}
                className="bg-muted text-foreground"
              />
            </FieldBlock>
          )}
        </>
      );
    }
    case 'send_webhook':
      return (
        <>
          <FieldBlock label={t('config.urlLabel')}>
            <Input
              value={(cfg.url as string) ?? ''}
              onChange={(e) => set({ url: e.target.value })}
              className="bg-muted text-foreground"
            />
          </FieldBlock>
          <FieldBlock label={t('config.bodyTemplateLabel')}>
            <Textarea
              value={(cfg.body_template as string) ?? ''}
              onChange={(e) => set({ body_template: e.target.value })}
              className="bg-muted text-foreground min-h-20 font-mono text-xs"
            />
          </FieldBlock>
        </>
      );
    case 'close_conversation':
      return (
        <p className="text-muted-foreground text-xs">
          {t('config.closeConversationHint')}
        </p>
      );
    default:
      return null;
  }
}

function FieldBlock({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-2 last:mb-0">
      <label className="text-muted-foreground mb-1 block text-xs font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

function previewFor(
  step: BuilderStep,
  t: ReturnType<typeof useTranslations>
): string {
  switch (step.step_type) {
    case 'send_message':
      return (step.step_config.text as string) || t('preview.noText');
    case 'send_buttons':
    case 'send_list':
      return (
        interactivePayloadPreviewText(asInteractive(step.step_config)) ||
        t('preview.noBody')
      );
    case 'send_template':
      return (
        (step.step_config.template_name as string) || t('preview.pickTemplate')
      );
    case 'wait': {
      const unit = step.step_config.unit as string | undefined;
      // Reusa os rótulos de unidade já traduzidos do editor do passo.
      const unitLabel = unit ? t(`config.units.${unit}`) : '';
      return `${step.step_config.amount ?? '?'} ${unitLabel}`.trim();
    }
    case 'condition': {
      const subject = step.step_config.subject as string | undefined;
      const subjectLabel = subject ? t(`config.subjects.${subject}`) : '?';
      return t('preview.whenSubject', { subject: subjectLabel });
    }
    case 'send_webhook':
      return (step.step_config.url as string) || t('preview.noUrl');
    default:
      return '';
  }
}

// ------------------------------------------------------------
// Tree mutation helpers
// ------------------------------------------------------------

function insertAt(
  steps: BuilderStep[],
  parent: ParentScope,
  index: number,
  node: BuilderStep
): BuilderStep[] {
  if (parent.kind === 'root') {
    const copy = [...steps];
    copy.splice(index, 0, node);
    return copy;
  }
  return steps.map((s) => {
    if (s.cid !== parent.parentCid || !s.branches) return s;
    const list = [...s.branches[parent.branch]];
    list.splice(index, 0, node);
    return { ...s, branches: { ...s.branches, [parent.branch]: list } };
  });
}

/**
 * Limpa todo `send_template` e `fallback_template` da árvore (SPEC 065,
 * achado de code review) — trocar o canal escolhido troca o WABA, e um
 * template já escolhido do canal ANTERIOR reproduz o `(#132001)` que o
 * filtro por canal existe para evitar (§2.E). Mesma cautela que o
 * assistente de disparo já toma em `handleChannelChange`
 * (`app/(dashboard)/broadcasts/new/page.tsx`): limpa sempre, sem tentar
 * adivinhar se o template continuaria válido — comparar contra a lista
 * do canal novo exigiria esperar ela carregar, e nesse meio-tempo a
 * automação ficaria salvável com um par (template, canal) incompatível.
 */
function clearTemplateSteps(steps: BuilderStep[]): {
  steps: BuilderStep[];
  cleared: boolean;
} {
  let cleared = false;

  function clearOne(cfg: Record<string, unknown>): Record<string, unknown> {
    if (!cfg.template_name) return cfg;
    cleared = true;
    return { ...cfg, template_name: '', language: 'en_US' };
  }

  function walk(list: BuilderStep[]): BuilderStep[] {
    return list.map((s) => {
      let step_config = s.step_config;
      if (s.step_type === 'send_template') {
        step_config = clearOne(step_config);
      } else if (
        (s.step_type === 'send_message' ||
          s.step_type === 'send_buttons' ||
          s.step_type === 'send_list') &&
        step_config.on_window_closed === 'fallback_template' &&
        step_config.fallback_template
      ) {
        const fallback = clearOne(
          step_config.fallback_template as Record<string, unknown>
        );
        if (fallback !== step_config.fallback_template) {
          step_config = { ...step_config, fallback_template: fallback };
        }
      }
      const branches = s.branches
        ? { yes: walk(s.branches.yes), no: walk(s.branches.no) }
        : s.branches;
      return step_config === s.step_config && branches === s.branches
        ? s
        : { ...s, step_config, branches };
    });
  }

  return { steps: walk(steps), cleared };
}

function mapAtPath(
  steps: BuilderStep[],
  path: StepPath,
  updater: (s: BuilderStep) => BuilderStep
): BuilderStep[] {
  if (path.length === 0) return steps;
  const head = path[0];
  const rest = path.slice(1);

  if (head.kind === 'root') {
    return steps.map((s, i) => {
      if (i !== head.index) return s;
      return rest.length === 0
        ? updater(s)
        : { ...s, branches: walkBranches(s.branches, rest, updater) };
    });
  }
  return steps.map((s) => {
    if (s.cid !== head.parentCid || !s.branches) return s;
    const bucket = s.branches[head.branch];
    const updated = bucket.map((child, i) => {
      if (i !== head.index) return child;
      return rest.length === 0
        ? updater(child)
        : { ...child, branches: walkBranches(child.branches, rest, updater) };
    });
    return { ...s, branches: { ...s.branches, [head.branch]: updated } };
  });
}

function walkBranches(
  branches: BuilderStep['branches'],
  path: StepPath,
  updater: (s: BuilderStep) => BuilderStep
): BuilderStep['branches'] {
  if (!branches) return branches;
  const head = path[0];
  if (head.kind !== 'branch') return branches;
  const bucket = branches[head.branch];
  const rest = path.slice(1);
  const updated = bucket.map((child, i) => {
    if (i !== head.index) return child;
    return rest.length === 0
      ? updater(child)
      : { ...child, branches: walkBranches(child.branches, rest, updater) };
  });
  return { ...branches, [head.branch]: updated };
}

function removeAt(steps: BuilderStep[], path: StepPath): BuilderStep[] {
  if (path.length === 0) return steps;
  const head = path[0];
  const rest = path.slice(1);
  if (head.kind === 'root') {
    if (rest.length === 0) return steps.filter((_, i) => i !== head.index);
    return steps.map((s, i) =>
      i !== head.index
        ? s
        : { ...s, branches: removeFromBranches(s.branches, rest) }
    );
  }
  return steps.map((s) => {
    if (s.cid !== head.parentCid || !s.branches) return s;
    const bucket = s.branches[head.branch];
    const next =
      rest.length === 0
        ? bucket.filter((_, i) => i !== head.index)
        : bucket.map((child, i) =>
            i !== head.index
              ? child
              : { ...child, branches: removeFromBranches(child.branches, rest) }
          );
    return { ...s, branches: { ...s.branches, [head.branch]: next } };
  });
}

function removeFromBranches(
  branches: BuilderStep['branches'],
  path: StepPath
): BuilderStep['branches'] {
  if (!branches) return branches;
  const head = path[0];
  if (head.kind !== 'branch') return branches;
  const rest = path.slice(1);
  const bucket = branches[head.branch];
  const next =
    rest.length === 0
      ? bucket.filter((_, i) => i !== head.index)
      : bucket.map((child, i) =>
          i !== head.index
            ? child
            : { ...child, branches: removeFromBranches(child.branches, rest) }
        );
  return { ...branches, [head.branch]: next };
}

function moveAt(
  steps: BuilderStep[],
  path: StepPath,
  direction: -1 | 1
): BuilderStep[] {
  if (path.length === 0) return steps;
  const head = path[0];
  const rest = path.slice(1);
  const swap = <T,>(arr: T[], i: number) => {
    const j = i + direction;
    if (j < 0 || j >= arr.length) return arr;
    const copy = [...arr];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };
  if (head.kind === 'root') {
    if (rest.length === 0) return swap(steps, head.index);
    return steps.map((s, i) =>
      i !== head.index
        ? s
        : { ...s, branches: moveInBranches(s.branches, rest, direction) }
    );
  }
  return steps.map((s) => {
    if (s.cid !== head.parentCid || !s.branches) return s;
    const bucket = s.branches[head.branch];
    const next = rest.length === 0 ? swap(bucket, head.index) : bucket;
    return { ...s, branches: { ...s.branches, [head.branch]: next } };
  });
}

function moveInBranches(
  branches: BuilderStep['branches'],
  path: StepPath,
  direction: -1 | 1
): BuilderStep['branches'] {
  if (!branches) return branches;
  const head = path[0];
  if (head.kind !== 'branch') return branches;
  const rest = path.slice(1);
  const bucket = branches[head.branch];
  const swap = <T,>(arr: T[], i: number) => {
    const j = i + direction;
    if (j < 0 || j >= arr.length) return arr;
    const copy = [...arr];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };
  const next = rest.length === 0 ? swap(bucket, head.index) : bucket;
  return { ...branches, [head.branch]: next };
}

// ------------------------------------------------------------
// Serialize builder tree → API payload (flattened shape)
// ------------------------------------------------------------

interface ApiStep {
  step_type: string;
  step_config: Record<string, unknown>;
  branches?: { yes?: ApiStep[]; no?: ApiStep[] };
}

export function toApiSteps(steps: BuilderStep[]): ApiStep[] {
  return steps.map((s) => ({
    step_type: s.step_type,
    step_config: s.step_config,
    branches: s.branches
      ? { yes: toApiSteps(s.branches.yes), no: toApiSteps(s.branches.no) }
      : undefined,
  }));
}

/**
 * Convert server-returned step tree (from loadStepsTree) into the
 * builder-local shape with client ids.
 */
export interface ServerStepNode {
  id: string;
  step_type: string;
  step_config: Record<string, unknown>;
  branches: { yes: ServerStepNode[]; no: ServerStepNode[] };
}

export function fromServerSteps(nodes: ServerStepNode[]): BuilderStep[] {
  return nodes.map((n) => ({
    cid: cid(),
    step_type: n.step_type as AutomationStepType,
    step_config: n.step_config ?? {},
    branches:
      n.step_type === 'condition'
        ? {
            yes: fromServerSteps(n.branches?.yes ?? []),
            no: fromServerSteps(n.branches?.no ?? []),
          }
        : undefined,
  }));
}
