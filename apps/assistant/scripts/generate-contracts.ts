// npm run contracts:generate — rewrites src/contracts/*.ts from contracts/assistant (ADR 0010).
import { writeFile } from 'node:fs/promises';
import { generate, generateSchemaModule, OUTPUT_DIR, SCHEMA_TARGETS, TARGETS } from './contractsCodegen.ts';

for (const target of TARGETS) {
  await writeFile(new URL(target.output, OUTPUT_DIR), await generate(target), 'utf8');
  process.stdout.write(`generated src/contracts/${target.output}\n`);
}
for (const target of SCHEMA_TARGETS) {
  await writeFile(new URL(target.output, OUTPUT_DIR), await generateSchemaModule(target), 'utf8');
  process.stdout.write(`generated src/contracts/${target.output}\n`);
}
