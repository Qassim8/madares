import type { RoleView } from '@school/shared';
import { cn } from '../../lib/utils';

export interface RoleCheckboxesProps {
  roles: readonly RoleView[];
  selected: ReadonlySet<string>;
  onToggle: (roleId: string) => void;
  legend: string;
}

/** اختيار أدوار بمربعات اختيار أصلية (لوحة مفاتيح وقارئ شاشة). نطاق المدرسة كلها فقط. */
export function RoleCheckboxes({ roles, selected, onToggle, legend }: RoleCheckboxesProps) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium text-text">{legend}</legend>
      {roles.map((role) => (
        <label
          key={role.id}
          className={cn(
            'flex cursor-pointer items-start gap-2 rounded-control border border-border p-2.5 text-sm',
            selected.has(role.id) && 'border-primary bg-primary-soft',
          )}
        >
          <input
            type="checkbox"
            checked={selected.has(role.id)}
            onChange={() => onToggle(role.id)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="min-w-0">
            <span className="block font-medium">{role.name}</span>
            {role.description && (
              <span className="block text-xs text-muted">{role.description}</span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
