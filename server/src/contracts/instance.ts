/**
 * Public instance metadata (integration extension): the SPA shows
 * KLUI_INSTANCE_NAME on the landing page without exposing any account data.
 */
import { z } from 'zod/v4';
import { type ContractRoute } from './common.js';

export const instanceSchema = z.object({
  name: z.string().describe('display name from KLUI_INSTANCE_NAME (default "Klui")'),
});

export const INSTANCE_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/instance',
    summary: 'Public instance name for the landing page: {name}. No credential required.',
    tag: 'me',
    minLevel: 'public',
    okStatus: 200,
    okSchema: instanceSchema,
  },
];
