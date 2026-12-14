import { createDataJudHandler } from './core.mjs';

Deno.serve(createDataJudHandler({
  env: {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    DATAJUD_API_KEY: Deno.env.get('DATAJUD_API_KEY')
  }
}));
