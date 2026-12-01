// Account balances before and after a run: the actual cost, where a price list is not
// machine-readable (Kimi). Prints numbers only.
const checks = [
  { id: 'deepseek', keyEnv: 'DEEPSEEK_API_KEY', url: 'https://api.deepseek.com/user/balance' },
  { id: 'kimi', keyEnv: 'KIMI_API_KEY', url: 'https://api.moonshot.ai/v1/users/me/balance' },
];
for (const check of checks) {
  const key = process.env[check.keyEnv];
  if (!key) continue;
  const response = await fetch(check.url, { headers: { authorization: `Bearer ${key}` }, redirect: 'error' });
  const body = (await response.json()) as {
    balance_infos?: { currency: string; total_balance: string }[];
    data?: { available_balance?: number };
  };
  const value = body.balance_infos?.map((b) => `${b.total_balance} ${b.currency}`).join(', ') ?? `${body.data?.available_balance ?? '?'}`;
  process.stdout.write(`${check.id} ${response.status} ${value}\n`);
}
