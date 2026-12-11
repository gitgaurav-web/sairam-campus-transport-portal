/**
 * Auto-select Prisma datasource provider from DATABASE_URL before `prisma generate` / `prisma db push`.
 * - If DATABASE_URL starts with postgres:// or postgresql:// (e.g. Supabase / Neon), uses "postgresql".
 * - Otherwise uses "sqlite" (e.g. file:./dev.db locally).
 */
const fs = require('fs');
const path = require('path');

const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
const dbUrl = (process.env.DATABASE_URL || '').trim();
const isPostgres = /^postgres(ql)?:\/\//i.test(dbUrl);
const targetProvider = isPostgres ? 'postgresql' : 'sqlite';

let content = fs.readFileSync(schemaPath, 'utf8');
const updated = content.replace(
  /provider\s*=\s*"(sqlite|postgresql)"/,
  `provider = "${targetProvider}"`
);

if (updated !== content) {
  fs.writeFileSync(schemaPath, updated, 'utf8');
  console.log(`[prepare-prisma] Switched Prisma datasource provider to "${targetProvider}"`);
} else {
  console.log(`[prepare-prisma] Prisma datasource provider is already "${targetProvider}"`);
}
