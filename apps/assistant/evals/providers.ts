// Providers the certification run can reach (OpenAI-compatible endpoints, user keys).
export type EvalProvider = { readonly id: string; readonly baseUrl: string; readonly keyEnv: string };

export const PROVIDERS = {
  deepseek: { id: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', keyEnv: 'DEEPSEEK_API_KEY' },
  kimi: { id: 'kimi', baseUrl: 'https://api.moonshot.ai/v1', keyEnv: 'KIMI_API_KEY' },
} as const satisfies Record<string, EvalProvider>;
