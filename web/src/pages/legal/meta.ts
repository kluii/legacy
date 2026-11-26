import { useEffect, useState } from 'react';
import { api } from '../../api/client';

const configuredEmail = (import.meta.env.VITE_KLUI_CONTACT_EMAIL as string | undefined)?.trim();

/** Public contact address for this deployment, when the operator exposes one. */
export const contactEmail: string | null = configuredEmail ? configuredEmail : null;

/** Instance name from the public metadata endpoint; null until loaded. */
export function useInstanceName(): string | null {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .instanceName()
      .then((info) => {
        if (active) setName(info.name);
      })
      .catch(() => {
        // Public metadata is optional: the legal copy falls back to neutral wording.
      });
    return () => {
      active = false;
    };
  }, []);

  return name;
}
