# Teste de viabilidade — webhook da Meta

**Pergunta que o teste responde:** sem App Review, o ChatFlow consegue receber e responder
interações de seguidores comuns nas nossas próprias contas?

Tempo estimado: 1 a 2 horas de configuração.

## O que a documentação já diz (antes de testar)

- O app precisa estar em modo **Live (Ativo)** para a Meta enviar qualquer webhook.
- O webhook de **comentários** exige **Advanced Access** (App Review + verificação da empresa).
  Ou seja: a expectativa é o teste B falhar. O teste C verifica o plano alternativo.
- Para **mensagens**, a documentação é ambígua. É o que o teste A resolve.

## Você vai precisar de

- Conta **A**: Instagram profissional de vocês, **pública** (a que será automatizada).
- Conta **B**: qualquer outro Instagram que **não** tenha função no app (simula o seguidor comum).
- Conta no Facebook para entrar em https://developers.facebook.com.

## Passo 1 — Túnel público (o servidor roda no seu PC)

1. Baixe o `cloudflared` para Windows: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
2. Em um PowerShell, na pasta do projeto: `npm run dev`
3. Em outro PowerShell: `cloudflared tunnel --url http://localhost:3000`
4. Copie o endereço `https://....trycloudflare.com` que aparecer. Ele muda toda vez que o túnel
   reinicia — se reiniciar, atualize a URL no painel da Meta.

## Passo 2 — Criar o app na Meta

1. developers.facebook.com → **Meus apps** → **Criar app**.
2. Caso de uso: o que menciona **Instagram** (mensagens e conteúdo). Tipo: Empresa.
3. No app, abra **Instagram → Configuração da API com login do Instagram**.
4. Anote o **ID do app do Instagram** e a **Chave secreta do app do Instagram**
   (não confundir com o ID/segredo do app da Meta, no topo da página).

## Passo 3 — `.env.local`

Copie `.env.example` para `.env.local` e preencha:

```
INSTAGRAM_APP_ID=...
INSTAGRAM_APP_SECRET=...            # chave secreta do app do Instagram
META_WEBHOOK_VERIFY_TOKEN=...       # invente um texto longo
INSTAGRAM_ACCESS_TOKEN=...          # passo 4
```

Reinicie o `npm run dev` depois de salvar. Confira com `npm run meta -- simular`:
deve responder `200 EVENT_RECEIVED` e o evento simulado aparece em
http://localhost:3000/conexao-instagram.

## Passo 4 — Token e conta

1. Na mesma tela do painel, seção **Gerar tokens de acesso**: adicione a conta **A**,
   aceite o convite (no Instagram de A: Configurações → Apps e sites → Convites de testador)
   e clique em **Gerar token**. Cole em `INSTAGRAM_ACCESS_TOKEN`.
2. `npm run meta -- conta` → deve mostrar o @ da conta A.
3. No celular, logado em A: Configurações → Mensagens e respostas a stories →
   Controles de mensagens → **Permitir acesso às mensagens** (ferramentas conectadas). Ligue.

## Passo 5 — Webhook

1. No painel, seção **Configurar webhooks**:
   - URL de callback: `https://SEU-ENDERECO.trycloudflare.com/api/webhooks/meta`
   - Token de verificação: o mesmo valor de `META_WEBHOOK_VERIFY_TOKEN`
   - Salve. Na tela de diagnóstico deve aparecer "URL verificada pela Meta".
2. Assine os campos **comments** e **messages**.
3. `npm run meta -- inscrever` e depois `npm run meta -- inscricao` (deve listar os dois campos).
4. No painel, use o botão **Testar** do campo `messages` → deve aparecer um evento na tela.
5. Coloque o app em modo **Ativo/Live** (topo do painel). Ele pede uma URL de política de
   privacidade; para o teste, qualquer página pública de vocês serve.

## Passo 6 — Os quatro testes

Faça cada um com a conta **B** (sem função no app) e anote o resultado.

| # | Ação | Onde olhar | Resultado |
|---|---|---|---|
| A | B envia um Direct para A | Tela de diagnóstico: evento "Mensagem" | ☐ chegou ☐ não chegou |
| B | B comenta em um post/Reel de A | Tela de diagnóstico: evento "Comentário" | ☐ chegou ☐ não chegou |
| C | Depois do comentário: `npm run meta -- comentarios` | Terminal: o comentário de B aparece com @ e texto? | ☐ sim ☐ não |
| D | `npm run meta -- responder <id do comentário de B> "Teste"` | B recebeu a mensagem no Direct? | ☐ sim ☐ erro: ____ |

Espere até 2 minutos por evento. Se A não chegar, repita com uma conta que **tenha** função
de testador no app: se essa chegar e a de B não, a causa é o nível de acesso, não a configuração.

## Como ler o resultado

| Resultado | Significado | Caminho |
|---|---|---|
| A ✔ e B ✔ | Tudo funciona sem revisão | Segue o plano original |
| A ✔, B ✘, C ✔, D ✔ | Direct por webhook; comentários por consulta periódica | Segue sem App Review; comentários com atraso de ~1 min |
| A ✔, B ✘, C ✘ ou D ✘ | Só Direct funciona | Automação de comentários depende de App Review |
| A ✘ | Nada chega de seguidor comum | App Review + verificação da empresa antes de qualquer uso real |

Me envie a tabela preenchida (e a mensagem de erro, se houver) para decidirmos a Fase 2.

## Segurança

- `.env.local` nunca vai para o Git. Não envie o token nem o segredo em conversa ou print.
- O token do painel é só para este teste; depois, apague-o do `.env.local`.
- A tela de diagnóstico só abre em `localhost`; pelo endereço público ela responde 404.

## Resultado (19/11/2026)

Configuração usada: **API setup with Unified login** (a opção "login do Instagram" não existe mais
para apps novos), app **não publicado**, token de usuário do sistema, chamadas em `graph.facebook.com`.
O seguidor de teste era uma conta sem função no app.

| # | Teste | Resultado |
|---|---|---|
| A | Direct do seguidor chega por webhook | ✘ não chegou (nem o "Testar" do painel chegou) |
| B | Comentário chega por webhook | ✔ chegou |
| C | Comentários lidos pela API | ✔ |
| D | Resposta privada ao comentário | ✔ chegou ao seguidor |
| — | Direct lido pela API (`conversas`) | ✔ mensagens do seguidor aparecem |

Inscrição da conta confirmada em `comments` e `messages`.

**Decisão:** seguir sem App Review.
- Comentários: webhook em tempo real.
- Direct: consulta periódica à API de conversas (a cada ~1 min), com o webhook de `messages`
  já preparado para assumir se a Meta passar a entregar (ex.: após publicar o app).
- Vercel Hobby só agenda tarefas uma vez por dia; o agendamento de 1 minuto fica no Supabase
  (`pg_cron` + `pg_net` chamando uma rota protegida do app).
