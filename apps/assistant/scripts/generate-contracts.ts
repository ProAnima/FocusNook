// npm run contracts:generate — rewrites src/contracts/*.ts from contracts/assistant (ADR 0010).
import { writeFile } from 'node:fs/promises';
import { generate, OUTPUT_DIR, TARGETS } from './contractsCodegen.ts';

for (const target of TARGETS) {
  await writeFile(new URL(target.output, OUTPUT_DIR), await generate(target), 'utf8');
  process.stdout.write(`generated src/contracts/${target.output}\n`);
}
