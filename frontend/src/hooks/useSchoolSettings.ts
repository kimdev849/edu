import { useEffect, useState } from 'react';
import type { SchoolIdentity } from '@/types';
import { settingsService } from '@/services/settings.service';

/** Charge l'identité de l'établissement nécessaire aux documents imprimés. */
export function useSchoolSettings(): SchoolIdentity | null {
  const [settings, setSettings] = useState<SchoolIdentity | null>(null);
  useEffect(() => {
    let active = true;
    settingsService
      .getIdentity()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return settings;
}
