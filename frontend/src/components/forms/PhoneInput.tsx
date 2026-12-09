import { Input } from '@/components/ui/Input';
import { findCountryByName } from '@/data/countries';

export interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Nom du pays sélectionné : fixe l'indicatif proposé. */
  country?: string;
  label?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  disabled?: boolean;
  fieldClassName?: string;
}

/** Vrai si le numéro contient entre 6 et 15 chiffres. */
export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/** Sépare l'indicatif international du reste du numéro. */
function splitPhone(value: string, dial: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (dial && trimmed.startsWith(dial)) return trimmed.slice(dial.length).trim();
  const match = /^\+\d{1,4}\s*(.*)$/.exec(trimmed);
  return match ? match[1] : trimmed;
}

/**
 * Téléphone international : l'indicatif et le numéro sont enregistrés dans le
 * même champ, afin de ne jamais disperser l'information sur deux colonnes.
 */
export function PhoneInput({
  value,
  onChange,
  country,
  label = 'Téléphone',
  required,
  error,
  hint,
  disabled,
  fieldClassName,
}: PhoneInputProps) {
  const dial = findCountryByName(country)?.dial ?? '';
  const national = splitPhone(value, dial);

  return (
    <Input
      label={label}
      type="tel"
      inputMode="tel"
      required={required}
      error={error}
      hint={hint}
      disabled={disabled}
      fieldClassName={fieldClassName}
      value={national}
      onChange={(event) => {
        const digits = event.target.value.replace(/[^\d\s]/g, '');
        onChange(dial ? `${dial} ${digits}`.trim() : digits);
      }}
      placeholder="97 00 00 00"
      className={dial ? 'pl-14' : undefined}
      autoComplete="tel-national"
      leftIcon={dial ? <span className="text-xs font-medium text-slate-500">{dial}</span> : undefined}
    />
  );
}
