import { useMutation } from '@tanstack/react-query';
import type { SchoolHoliday } from '@school/shared';
import { useState } from 'react';
import { FormDialog } from '../../components/ui/form-dialog';
import { FormField } from '../../components/ui/form-field';
import { Input } from '../../components/ui/input';
import { t } from '../../i18n/t';
import { errorMessage } from '../../lib/errors';
import { schoolApi } from '../../lib/settings-api';

export interface HolidayFormDialogProps {
  /** null = إضافة. */
  holiday: SchoolHoliday | null;
  onClose: () => void;
  onSaved: () => void;
}

export function HolidayFormDialog({ holiday, onClose, onSaved }: HolidayFormDialogProps) {
  const [name, setName] = useState(holiday?.name ?? '');
  const [startsOn, setStartsOn] = useState(holiday?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(holiday?.endsOn ?? '');
  const [touched, setTouched] = useState(false);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), startsOn, endsOn };
      return holiday ? schoolApi.updateHoliday(holiday.id, body) : schoolApi.createHoliday(body);
    },
    onSuccess: onSaved,
  });

  const nameError = name.trim() === '' ? t('common.required') : undefined;
  const startError = startsOn === '' ? t('common.required') : undefined;
  const endError =
    endsOn === ''
      ? t('common.required')
      : startsOn !== '' && endsOn < startsOn
        ? t('school.holidays.form.endBeforeStart')
        : undefined;

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(holiday ? 'school.holidays.form.editTitle' : 'school.holidays.form.addTitle')}
      submitLabel={t('school.holidays.form.submit')}
      loading={save.isPending}
      error={save.error ? errorMessage(save.error) : undefined}
      onSubmit={() => {
        setTouched(true);
        if (!nameError && !startError && !endError) save.mutate();
      }}
    >
      <FormField label={t('school.holidays.form.name')} error={touched ? nameError : undefined}>
        {(control) => (
          <Input
            {...control}
            value={name}
            maxLength={100}
            invalid={touched && !!nameError}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </FormField>
      <FormField
        label={t('school.holidays.form.startsOn')}
        error={touched ? startError : undefined}
      >
        {(control) => (
          <Input
            {...control}
            type="date"
            dir="ltr"
            value={startsOn}
            invalid={touched && !!startError}
            onChange={(event) => setStartsOn(event.target.value)}
            className="text-start"
          />
        )}
      </FormField>
      <FormField label={t('school.holidays.form.endsOn')} error={touched ? endError : undefined}>
        {(control) => (
          <Input
            {...control}
            type="date"
            dir="ltr"
            value={endsOn}
            invalid={touched && !!endError}
            onChange={(event) => setEndsOn(event.target.value)}
            className="text-start"
          />
        )}
      </FormField>
    </FormDialog>
  );
}
