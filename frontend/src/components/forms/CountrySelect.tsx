import { useId, useMemo, useState } from 'react';
import { Field } from '@/components/ui/Input';
import { COUNTRIES, findCountryByName } from '@/data/countries';
import { cn, normalize } from '@/utils/format';

export interface CountrySelectProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  disabled?: boolean;
  fieldClassName?: string;
  id?: string;
}

/**
 * Sélecteur de pays avec recherche. La valeur enregistrée reste le nom complet
 * du pays, pour rester compatible avec les données déjà saisies en texte libre.
 */
export function CountrySelect({
  value,
  onChange,
  label = 'Pays',
  required,
  error,
  hint,
  disabled,
  fieldClassName,
  id,
}: CountrySelectProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [open, setOpen] = useState(false);

  const selected = findCountryByName(value);
  const matches = useMemo(() => {
    const query = normalize(value.trim());
    const pool = query ? COUNTRIES.filter((country) => normalize(country.name).includes(query)) : COUNTRIES;
    return pool.slice(0, 40);
  }, [value]);

  return (
    <Field
      label={label}
      htmlFor={inputId}
      required={required}
      error={error}
      hint={hint}
      className={fieldClassName}
    >
      <div className="relative">
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${inputId}-list`}
          aria-autocomplete="list"
          aria-invalid={Boolean(error)}
          autoComplete="country-name"
          disabled={disabled}
          value={value}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          placeholder="Rechercher un pays…"
          className={cn(
            'h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-800 transition-colors focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:bg-slate-50',
            error
              ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-100'
              : 'border-line hover:border-slate-300 focus:border-royal-400 focus:ring-royal-100',
          )}
        />
        {selected && !open ? (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
            {selected.flag} {selected.dial}
          </span>
        ) : null}
        {open && matches.length > 0 ? (
          <ul
            id={`${inputId}-list`}
            role="listbox"
            className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-line bg-white py-1 shadow-lg"
          >
            {matches.map((country) => (
              <li key={country.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={country.name === value}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(country.name);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors',
                    country.name === value
                      ? 'bg-royal-50 text-royal-800'
                      : 'text-slate-700 hover:bg-slate-50',
                  )}
                >
                  <span className="truncate">
                    <span aria-hidden="true">{country.flag}</span> {country.name}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{country.dial}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}
