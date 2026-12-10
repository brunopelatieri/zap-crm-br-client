'use client';

import { useTranslations } from 'next-intl';

import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

export interface PlanOption {
  code: string;
  name: string;
}

/**
 * Público de um documento (SPEC 091 §5.1): todo plano, ou só os marcados.
 * `value` é o que a API guarda em `audience`: `['all']` ou códigos de plano.
 */
export function AudiencePicker({
  value,
  plans,
  onChange,
}: {
  value: string[];
  plans: PlanOption[];
  onChange: (next: string[]) => void;
}) {
  const t = useTranslations('Platform.assistant.knowledge');
  const isAll = value.length === 1 && value[0] === 'all';
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Checkbox
          checked={isAll}
          onCheckedChange={(v) => onChange(v === true ? ['all'] : [])}
        />
        <Label className="font-normal">{t('audienceAll')}</Label>
      </div>
      {!isAll ? (
        <div className="border-border grid gap-1.5 rounded-md border p-2 sm:grid-cols-2">
          {plans.map((plan) => (
            <div key={plan.code} className="flex items-center gap-2">
              <Checkbox
                checked={value.includes(plan.code)}
                onCheckedChange={(v) =>
                  onChange(
                    v === true
                      ? [...value, plan.code]
                      : value.filter((c) => c !== plan.code)
                  )
                }
              />
              <Label className="text-xs font-normal">
                {plan.name} ({plan.code})
              </Label>
            </div>
          ))}
          {value.length === 0 ? (
            <p className="text-destructive text-xs sm:col-span-2">
              {t('audienceEmpty')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
