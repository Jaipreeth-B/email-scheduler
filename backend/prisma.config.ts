import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",

  migrations: {
    path: "prisma/migrations",
  },

  datasource: {
    // process.env (not env()) so `prisma generate` / `prisma validate` also
    // work without a DATABASE_URL, e.g. in `npm install`'s postinstall hook.
    // Migrate commands still need it and will say so if it's missing.
    url: process.env.DATABASE_URL,
  },
});
