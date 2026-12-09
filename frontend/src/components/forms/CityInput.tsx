import { useId } from 'react';
import { Input } from '@/components/ui/Input';
import { findCountryByName } from '@/data/countries';
import { CITIES_BY_COUNTRY } from '@/data/cities';

export interface CityInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Nom du pays sélectionné : détermine les suggestions. */
  country?: string;
  label?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  disabled?: boolean;
  fieldClassName?: string;
}

/**
 * Ville avec suggestions dépendant du pays. Une saisie manuelle est toujours
 * acceptée : la liste ne remplace pas la donnée saisie par l'utilisateur.
 */
export function CityInput({
  value,
  onChange,
  country,
  label = 'Ville',
  required,
  error,
  hint,
  disabled,
  fieldClassName,
}: CityInputProps) {
  const listId = useId();
  const cities = CITIES_BY_COUNTRY[findCountryByName(country)?.code ?? ''] ?? [];

  return (
    <>
      <Input
        label={label}
        required={required}
        error={error}
        hint={hint}
        disabled={disabled}
        fieldClassName={fieldClassName}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="ex. Cotonou"
        list={cities.length > 0 ? listId : undefined}
        autoComplete="address-level2"
      />
      {cities.length > 0 ? (
        <datalist id={listId}>
          {cities.map((city) => (
            <option key={city} value={city} />
          ))}
        </datalist>
      ) : null}
    </>
  );
}
