'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  FileText,
  Globe,
  HelpCircle,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Type,
  X,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

import { assistantFetch, useAssistantError } from './assistant-api';
import { AudiencePicker, type PlanOption } from './audience-picker';
import { RetrievalTest } from './retrieval-test';

type SourceType = 'text' | 'file' | 'url' | 'faq';

interface DocSummary {
  id: string;
  title: string;
  source_type: SourceType;
  source_name: string | null;
  source_url: string | null;
  status: 'pending' | 'indexing' | 'ready' | 'error';
  index_error: string | null;
  chunk_count: number | null;
  char_count: number | null;
  is_enabled: boolean;
  tags: string[];
  audience: string[];
}

interface DocFull extends DocSummary {
  content: string;
  pairs?: { question: string; answer: string }[];
}

interface FaqPair {
  question: string;
  answer: string;
}

type EditTarget =
  { mode: 'new'; source: SourceType } | { mode: 'edit'; id: string } | null;

const SOURCES: { key: SourceType; icon: typeof Type }[] = [
  { key: 'text', icon: Type },
  { key: 'faq', icon: HelpCircle },
  { key: 'url', icon: Globe },
  { key: 'file', icon: FileText },
];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED = '.pdf,.docx,.txt,.md,.csv';
const POLL_MS = 4000;
const emptyPair = (): FaqPair => ({ question: '', answer: '' });

/** Aba Conhecimento (SPEC 091 A-7): documentos do produto, público por plano, teste de recuperação. */
export function KnowledgeTab({ plans }: { plans: PlanOption[] }) {
  const t = useTranslations('Platform.assistant.knowledge');
  const errorText = useAssistantError();
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EditTarget>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DocSummary | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await assistantFetch<{ documents: DocSummary[] }>(
        '/knowledge/documents'
      );
      if (!silent) setLoading(false);
      if (res.ok) setDocs(res.data.documents);
      else if (!silent) toast.error(errorText(res.code));
    },
    [errorText]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const hasWork = docs.some(
    (d) => d.status === 'pending' || d.status === 'indexing'
  );
  useEffect(() => {
    if (!hasWork) return;
    const id = setInterval(() => void load(true), POLL_MS);
    return () => clearInterval(id);
  }, [hasWork, load]);

  async function toggleEnabled(doc: DocSummary, enabled: boolean) {
    setBusyId(doc.id);
    const res = await assistantFetch(`/knowledge/documents/${doc.id}`, {
      method: 'PATCH',
      json: { is_enabled: enabled },
    });
    setBusyId(null);
    if (!res.ok) toast.error(errorText(res.code));
    await load(true);
  }

  async function reindex(doc: DocSummary) {
    setBusyId(doc.id);
    const res = await assistantFetch(`/knowledge/documents/${doc.id}/reindex`, {
      method: 'POST',
    });
    setBusyId(null);
    if (!res.ok) toast.error(errorText(res.code));
    else toast.success(t('reindexQueued'));
    await load(true);
  }

  async function remove(doc: DocSummary) {
    setBusyId(doc.id);
    const res = await assistantFetch(`/knowledge/documents/${doc.id}`, {
      method: 'DELETE',
    });
    setBusyId(null);
    setConfirmDelete(null);
    if (!res.ok) toast.error(errorText(res.code));
    else toast.success(t('deleted'));
    await load(true);
  }

  const audienceLabel = (a: string[]) =>
    a.length === 1 && a[0] === 'all' ? t('audienceAllShort') : a.join(', ');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <div className="flex flex-wrap gap-2">
            {SOURCES.map(({ key, icon: Icon }) => (
              <Button
                key={key}
                size="sm"
                variant="outline"
                onClick={() => setEditing({ mode: 'new', source: key })}
              >
                <Icon className="size-4" />
                {t(`add.${key}`)}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-sm">{t('hint')}</p>
          {loading ? (
            <Loader2 className="text-primary size-5 animate-spin" />
          ) : docs.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('empty')}</p>
          ) : (
            <ul className="divide-border divide-y">
              {docs.map((doc) => (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground truncate text-sm font-medium">
                      {doc.title}
                    </p>
                    <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <Badge variant="outline">
                        {t(`source.${doc.source_type}`)}
                      </Badge>
                      <Badge
                        variant={
                          doc.status === 'error' ? 'destructive' : 'secondary'
                        }
                      >
                        {t(`status.${doc.status}`)}
                      </Badge>
                      <span>
                        {t('chunks', { count: doc.chunk_count ?? 0 })}
                      </span>
                      <span>
                        {t('audienceLine', {
                          audience: audienceLabel(doc.audience),
                        })}
                      </span>
                      {doc.index_error ? (
                        <span className="text-destructive">
                          {doc.index_error}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Switch
                      checked={doc.is_enabled}
                      disabled={busyId === doc.id}
                      onCheckedChange={(v) => toggleEnabled(doc, v)}
                      aria-label={t('enabled')}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t('edit')}
                      onClick={() => setEditing({ mode: 'edit', id: doc.id })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t('reindex')}
                      disabled={busyId === doc.id || doc.status === 'indexing'}
                      onClick={() => reindex(doc)}
                    >
                      <RefreshCw className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t('delete')}
                      disabled={busyId === doc.id}
                      onClick={() => setConfirmDelete(doc)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <RetrievalTest plans={plans} />

      {editing ? (
        <DocumentEditor
          target={editing}
          plans={plans}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load(true);
          }}
        />
      ) : null}

      {confirmDelete ? (
        <Dialog open onOpenChange={(open) => !open && setConfirmDelete(null)}>
          <DialogContent className="border-border bg-popover sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {t('deleteTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('deleteBody', { title: confirmDelete.title })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="destructive"
                disabled={busyId === confirmDelete.id}
                onClick={() => remove(confirmDelete)}
              >
                {t('delete')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

function DocumentEditor({
  target,
  plans,
  onClose,
  onSaved,
}: {
  target: NonNullable<EditTarget>;
  plans: PlanOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Platform.assistant.knowledge');
  const errorText = useAssistantError();
  const [source, setSource] = useState<SourceType>(
    target.mode === 'new' ? target.source : 'text'
  );
  const [loaded, setLoaded] = useState(target.mode === 'new');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pairs, setPairs] = useState<FaqPair[]>([emptyPair()]);
  const [tags, setTags] = useState('');
  const [audience, setAudience] = useState<string[]>(['all']);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (target.mode !== 'edit') return;
    let cancelled = false;
    (async () => {
      const res = await assistantFetch<{ document: DocFull } | DocFull>(
        `/knowledge/documents/${target.id}`
      );
      if (cancelled) return;
      if (!res.ok) {
        toast.error(errorText(res.code));
        onClose();
        return;
      }
      const doc = res.data as DocFull;
      setSource(doc.source_type);
      setTitle(doc.title);
      setContent(doc.content);
      setTags(doc.tags.join(', '));
      setAudience(doc.audience);
      if (doc.pairs?.length) setPairs(doc.pairs);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const audienceInvalid = audience.length === 0;

  async function save() {
    if (audienceInvalid) return;
    setSaving(true);
    const tagList = tags
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    let res;
    if (target.mode === 'edit') {
      const body: Record<string, unknown> = {
        title,
        tags: tagList,
        audience,
      };
      if (source === 'faq') body.pairs = pairs.filter((p) => p.question.trim());
      else if (source === 'text' || source === 'file') body.content = content;
      res = await assistantFetch(`/knowledge/documents/${target.id}`, {
        method: 'PATCH',
        json: body,
      });
    } else if (source === 'file') {
      if (!file) {
        setSaving(false);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setSaving(false);
        toast.error(errorText('file_too_large'));
        return;
      }
      const form = new FormData();
      form.set('file', file);
      if (title.trim()) form.set('title', title.trim());
      if (tagList.length) form.set('tags', tagList.join(','));
      form.set('audience', audience.join(','));
      res = await assistantFetch('/knowledge/documents/upload', {
        method: 'POST',
        body: form,
      });
    } else {
      const body: Record<string, unknown> = {
        source_type: source,
        tags: tagList,
        audience,
      };
      if (source === 'url') {
        body.url = url.trim();
        if (title.trim()) body.title = title.trim();
      } else if (source === 'faq') {
        body.title = title;
        body.pairs = pairs.filter((p) => p.question.trim());
      } else {
        body.title = title;
        body.content = content;
      }
      res = await assistantFetch('/knowledge/documents', {
        method: 'POST',
        json: body,
      });
    }
    setSaving(false);
    if (!res.ok) {
      if (res.code === 'duplicate_content') {
        const existing = res.extra.existing as { title?: string } | undefined;
        toast.error(t('duplicate', { title: existing?.title ?? '' }));
      } else if (res.code === 'unknown_plan') {
        toast.error(
          t('unknownPlan', {
            plans: String(
              (res.extra.plans as string[] | undefined)?.join(', ') ?? ''
            ),
          })
        );
      } else {
        toast.error(errorText(res.code));
      }
      return;
    }
    toast.success(t('saved'));
    onSaved();
  }

  const canSave =
    loaded &&
    !audienceInvalid &&
    !saving &&
    (source === 'url'
      ? url.trim() !== ''
      : source === 'file'
        ? target.mode === 'edit' || !!file
        : title.trim() !== '');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-border bg-popover max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">
            {target.mode === 'edit' ? t('editTitle') : t(`add.${source}`)}
          </DialogTitle>
        </DialogHeader>
        {!loaded ? (
          <Loader2 className="text-primary mx-auto size-6 animate-spin" />
        ) : (
          <div className="space-y-4">
            {source !== 'url' || target.mode === 'edit' ? (
              <div className="space-y-1.5">
                <Label>{t('fieldTitle')}</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>{t('fieldUrl')}</Label>
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://"
                />
                <p className="text-muted-foreground text-xs">{t('urlHint')}</p>
              </div>
            )}

            {target.mode === 'new' && source === 'url' ? (
              <div className="space-y-1.5">
                <Label>{t('fieldTitleOptional')}</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                />
              </div>
            ) : null}

            {source === 'file' && target.mode === 'new' ? (
              <div className="space-y-1.5">
                <Label>{t('fieldFile')}</Label>
                <input
                  ref={fileRef}
                  type="file"
                  accept={ACCEPTED}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="text-foreground block w-full text-sm"
                />
                <p className="text-muted-foreground text-xs">{t('fileHint')}</p>
              </div>
            ) : null}

            {(source === 'text' || source === 'file') &&
            target.mode === 'edit' ? (
              <div className="space-y-1.5">
                <Label>{t('fieldContent')}</Label>
                <Textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={10}
                />
              </div>
            ) : null}
            {source === 'text' && target.mode === 'new' ? (
              <div className="space-y-1.5">
                <Label>{t('fieldContent')}</Label>
                <Textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={10}
                />
              </div>
            ) : null}

            {source === 'faq' ? (
              <div className="space-y-3">
                <Label>{t('fieldPairs')}</Label>
                {pairs.map((pair, i) => (
                  <div
                    key={i}
                    className="border-border space-y-2 rounded-md border p-3"
                  >
                    <div className="flex items-start gap-2">
                      <Input
                        value={pair.question}
                        placeholder={t('question')}
                        onChange={(e) =>
                          setPairs((prev) =>
                            prev.map((p, j) =>
                              j === i ? { ...p, question: e.target.value } : p
                            )
                          )
                        }
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t('removePair')}
                        disabled={pairs.length === 1}
                        onClick={() =>
                          setPairs((prev) => prev.filter((_, j) => j !== i))
                        }
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                    <Textarea
                      value={pair.answer}
                      placeholder={t('answer')}
                      rows={3}
                      onChange={(e) =>
                        setPairs((prev) =>
                          prev.map((p, j) =>
                            j === i ? { ...p, answer: e.target.value } : p
                          )
                        )
                      }
                    />
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPairs((prev) => [...prev, emptyPair()])}
                >
                  <Plus className="size-4" />
                  {t('addPair')}
                </Button>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label>{t('fieldTags')}</Label>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>

            <div className="space-y-1.5">
              <Label>{t('fieldAudience')}</Label>
              <AudiencePicker
                value={audience}
                plans={plans}
                onChange={setAudience}
              />
              <p className="text-muted-foreground text-xs">
                {t('audienceHint')}
              </p>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t('cancel')}
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
