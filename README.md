# sicad

## Consulta DataJud

A consulta fica no menu **Inteligência → Consulta DataJud** e está disponível aos perfis ADMIN e INTELIGÊNCIA. Informe o número CNJ válido, selecione o tribunal e consulte os metadados públicos. Cada tentativa aceita pelo backend é registrada em `sicad_audit`.

O acesso ao CNJ é feito pela Edge Function `consultar-datajud`; a chave pública vigente deve ficar somente nos secrets do Supabase. Obtenha a chave na [documentação oficial de acesso do DataJud](https://datajud-wiki.cnj.jus.br/api-publica/acesso/) e configure/deploye pelo Supabase CLI:

```powershell
supabase link --project-ref vkrkirientpljlxstafm
supabase secrets set DATAJUD_API_KEY="<chave vigente publicada pelo CNJ>" --project-ref vkrkirientpljlxstafm
supabase functions deploy consultar-datajud --project-ref vkrkirientpljlxstafm
```

A Edge Function verifica a sessão e o perfil no servidor. Não coloque a chave no `index.html`, em `inteligencia.js` ou em variáveis `VITE_`/públicas.

O DataJud não retorna um link oficial direto do portal do processo nos campos documentados; a interface não fabrica nem presume essa URL.