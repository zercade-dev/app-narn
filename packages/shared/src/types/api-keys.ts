/** What an API key may do besides reading. */
export const API_KEY_PERMISSIONS = ['translate', 'review', 'context', 'manage'] as const;
export type ApiKeyPermission = (typeof API_KEY_PERMISSIONS)[number];
