# Publicar o ChatFlow na Vercel

Depois disto o ChatFlow funciona 24 h por dia, sem o seu computador, num endereço fixo
(`https://....vercel.app`). Tempo estimado: 20 a 30 minutos. Comandos para o **PowerShell**,
um por vez, na pasta do projeto (`cd $HOME\Projetos\chatflow`).

## 0. Antes de começar

- Rode `npm run migrar` (o banco precisa estar na versão do código que vai ser publicado).
- Pare o `npm run dev` e feche o `cloudflared`: a partir de agora a Meta fala com a Vercel.

## 1. Conta e login na Vercel

1. Crie a conta em https://vercel.com/signup (plano **Hobby**, gratuito). Pode entrar com e-mail.
2. No PowerShell:

```powershell
npx vercel login
```

Escolha **Continue with Email** (ou o mesmo método da conta). Ele abre o navegador para confirmar.
Volte ao PowerShell quando aparecer "Congratulations".

## 2. Criar o projeto

```powershell
npx vercel link
```

Responda:

| Pergunta | Resposta |
|---|---|
| Set up "...chatflow"? | `y` |
| Which scope? | a sua conta (Enter) |
| Link to existing project? | `n` |
| What's your project's name? | `chatflow` |
| In which directory is your code located? | `./` (Enter) |
| Want to modify these settings? | `n` |

## 3. Enviar as variáveis de ambiente

```powershell
npm run vercel:env
```

Copia do `.env.local` para a Vercel só o que o app usa em produção (Supabase, chaves de
criptografia, Meta). O esperado é uma lista de `enviada` e, no fim, "variável(is) enviada(s)".

A `TOKEN_ENCRYPTION_KEY` vai **igual** à do seu computador: é ela que abre o token do Instagram
guardado no banco. Se um dia ela mudar, será preciso rodar `npm run conectar` de novo.

## 4. Publicar

```powershell
npx vercel --prod
```

Leva de 2 a 4 minutos. No fim aparece algo como:

```
✅  Production: https://chatflow-xxxx.vercel.app
🔗  Aliased: https://chatflow-seuusuario.vercel.app
```

Use o endereço da linha **Aliased** (é o fixo). Abra no navegador e entre com seu usuário.

## 5. Webhook da Meta no endereço novo

Painel da Meta → **Casos de uso → API do Instagram → Personalizar → API setup with Unified login →
3. Configurar webhooks**:

- URL de callback: `https://SEU-ENDERECO.vercel.app/api/webhooks/meta`
- Verificar token: o mesmo de antes (`Select-String -Path .env.local -Pattern "VERIFY_TOKEN"`)
- **Verificar e salvar**. Confira `comments` e `messages` com **Assinar** ligado.

## 6. Consulta a cada minuto (Direct, esperas e botões)

```powershell
npm run agendar -- https://SEU-ENDERECO.vercel.app
```

Se aparecer "Ative pg_cron e pg_net": no Supabase, **Database → Extensions**, procure `pg_cron`
e `pg_net`, ligue os dois e rode o comando de novo.

Depois de 2 minutos:

```powershell
npm run agendar -- status
```

O esperado nas "Últimas respostas do ChatFlow" é **HTTP 200**. Se aparecer HTTP 401, o
`CRON_SECRET` da Vercel e o do `.env.local` estão diferentes: rode `npm run vercel:env`,
`npx vercel --prod` e `npm run agendar -- https://...` de novo.

## 7. Teste final

1. Pela segunda conta, comente **QUERO** num post → link no Direct em segundos.
2. Pela segunda conta, mande um Direct → aparece na Caixa de entrada em até ~1 minuto.

## Atualizações futuras

Para cada versão nova do ChatFlow:

```powershell
npm run migrar
npx vercel --prod
```

Logs de erro do servidor: painel da Vercel → projeto `chatflow` → **Logs**.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Build falha na Vercel | Mande as últimas linhas do erro (painel da Vercel → Deployments → o que falhou) |
| Tela de login diz "Supabase não configurado" | Variáveis não chegaram antes do build: `npm run vercel:env` e `npx vercel --prod` de novo |
| Meta recusa a URL do webhook | Confira `META_WEBHOOK_VERIFY_TOKEN` na Vercel (Settings → Environment Variables) |
| Comentário não responde, mas aparece em Eventos | Veja **Execuções** da automação: o motivo fica registrado |
