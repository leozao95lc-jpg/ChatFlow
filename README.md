# ChatFlow

Plataforma própria de automação para Instagram (comentários, Direct, CRM e caixa de entrada),
para uso interno nas contas profissionais da equipe.

## Status

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Estrutura visual e navegação | Concluída |
| — | Teste de viabilidade da Meta | Concluído em 19/11/2026 |
| 2 | Banco de dados e autenticação (Supabase) | Concluída (validada em 19/11/2026) |
| 3 | CRM e caixa de entrada | Concluída (validada em 19/11/2026) |
| 4 | Editor visual de automações (React Flow) | Concluída (validada em 19/11/2026) |
| 5 | Motor de execução dos fluxos | Concluída (validada na Vercel em 19/11/2026) |
| 6 | Conectar conta pela tela | Concluída — cola o token do painel da Meta (sem login da Meta, que exigiria App Review) |
| 7 | Inteligência artificial (Anthropic API) | **Fora do escopo** — sem custo com API; bloco de IA desativado |
| 8 | Segurança, privacidade e saúde do sistema | **Concluída — aguardando validação** |
| 9 | Publicação na Vercel | Concluída (chatflow-seven-phi.vercel.app) |
| C1 | Fundamentos comerciais: Git, testes automáticos, publicação só com testes verdes, alerta por e-mail, backup semanal | **Concluída — aguardando validação** ([`docs/GITHUB.md`](docs/GITHUB.md)) |
| C2 | Multiempresa self-service: cadastro, planos por conta, limites, onboarding | Pendente |

### Decisões que vieram do teste da Meta
Detalhes em [`docs/TESTE-WEBHOOK-META.md`](docs/TESTE-WEBHOOK-META.md).
- Configuração da Meta: **API setup with Unified login** (token de usuário do sistema, `graph.facebook.com`).
- Sem App Review: comentários chegam por **webhook**; resposta privada funciona.
- O webhook de **mensagens** não é entregue: o Direct é lido por **consulta periódica** à API de
  conversas (`/api/cron/poll-direct`, a cada minuto). Webhook e consulta geram a mesma chave
  de evento, então a mesma mensagem nunca é gravada duas vezes.

### O que a Fase 2 entrega
- **Banco** (Supabase/PostgreSQL) com as 15 tabelas da especificação + `workspaces`,
  `workspace_members` e `account_credentials`, em migrations versionadas (`supabase/migrations`).
- **Isolamento**: tudo pertence a um espaço de trabalho; Row Level Security em todas as tabelas e
  chaves estrangeiras compostas impedem que um registro aponte para dados de outro espaço.
- **Papéis**: proprietário, administrador e atendente.
- **Login** por e-mail e senha (cadastro público desligado), com proteção de todas as páginas.
- **Tokens da Meta criptografados** (AES-256-GCM) numa tabela que só o servidor acessa.
- **Eventos persistidos** (`webhook_events`) com descarte de duplicados; o registro em memória
  da fase de teste foi removido.
- **Auditoria automática** de mudanças em contas, automações e equipe.
- **Telas com dados reais**: Dashboard, Relatórios, Conexão Instagram e Configurações.

### O que a Fase 3 entrega
- **Processamento dos eventos** no banco (`process_pending_events`), logo após o webhook e a cada consulta:
  - comentário → contato (origem "Comentário"), sem abrir conversa;
  - Direct → contato + conversa + mensagem; a mensagem do contato abre a janela de 24 h;
  - resposta da equipe pelo app do Instagram → registrada como "Equipe" e pausa a automação da conversa;
  - seguro para rodar em paralelo e sem duplicar; um evento com problema não trava os outros.
- **Contatos / CRM**: busca, filtros (status, origem, etiqueta), paginação, ficha com edição de nome,
  status e observações, etiquetas e histórico unificado (comentários + Direct).
- **Caixa de entrada**: lista com filtros (não lidas, minhas, com a equipe), histórico com quem respondeu,
  resposta manual pelo Direct **bloqueada fora da janela de 24 h**, assumir/devolver, pausar/retomar
  automação, ativar/desativar IA por conversa e responsável.

### O que a Fase 4 entrega
- **Editor visual** (React Flow) com os 12 blocos: Gatilho, Palavra-chave, Responder comentário, Mensagem,
  Pergunta, Botões, Condição, Espera, IA, Etiqueta, Transferir para humano e Encerrar. Adicionar, conectar,
  configurar, duplicar (Ctrl+D), excluir (Delete) e salvar (Ctrl+S).
- **Rascunho × versão publicada**: salvar não muda o que está no ar; publicar grava uma versão imutável
  (`automation_versions`). O motor da Fase 5 executa sempre a versão publicada.
- **Verificação em tempo real**, repetida no servidor antes de publicar: estrutura (gatilho, blocos soltos,
  laços), configuração de cada bloco e **regras da Meta** — uma única resposta privada por comentário
  até a pessoa responder, janela de 24 h do Direct somando as esperas, 7 dias para a resposta privada,
  limites de botões.
- **Testar**: simulação passo a passo, sem enviar nada, com escolhas para botões, perguntas e IA.
- **Modelo pronto** "Comentário QUERO → link no Direct", que não publica enquanto o link de exemplo não
  for trocado.

### O que a Fase 5 entrega
- **Motor de execução** (`src/lib/engine`): roda logo após o webhook (depois de responder à Meta) e a cada
  consulta periódica. Inicia automações pelos eventos novos, retoma quem respondeu a botões e perguntas e
  continua as esperas vencidas. Executa sempre a **versão publicada**.
- **Proteções**: modo de teste (padrão em toda automação: só responde a contas listadas), uma execução por
  evento, uma automação por evento, uma resposta privada por comentário (garantida pelo banco e liberada
  se a Meta recusar), janela de 24 h conferida no envio, nada é enviado em conversa com a equipe ou pausada,
  sem repetir para a mesma pessoa no mesmo post (24 h) ou no Direct (30 min), e pausa automática após
  5 falhas em 10 minutos.
- **Gatilho por publicação**: escolha de posts e Reels específicos pela lista vinda da API.
- **Execuções**: tela com o caminho de cada pessoa, passo a passo, e o motivo de falhas e ignoradas.
- **Conversa com a equipe**: assumir, pausar ou responder (pelo ChatFlow ou pelo app) segura a conversa com a
  equipe por 24 h; sem nova ação da equipe, ela volta sozinha para a automação. Bloqueios aparecem em Execuções.
- **Publicação**: roteiro em [`docs/DEPLOY-VERCEL.md`](docs/DEPLOY-VERCEL.md).

### O que a Fase 8 entrega
- **Exclusão de dados (LGPD / RGPD)**: na ficha do contato, proprietário ou administrador apaga ficha,
  etiquetas, conversa, mensagens, eventos brutos da Meta e histórico de automações, com confirmação digitada.
  A auditoria guarda só quantidades, sem dados pessoais (`delete_contact_data`).
- **Desconectar conta**: em Conexão Instagram; apaga o token e para tudo até `npm run conectar`.
- **Saúde do sistema** (`/saude`): consulta do Direct parada, fila de eventos travada, esperas atrasadas,
  falhas das últimas 24 h e automações pausadas pelo disjuntor.
- **Segurança**: cabeçalhos (anti-clickjacking, HSTS, nosniff), limite de tamanho no webhook, PostCSS corrigido
  (`npm audit` zerado), cadastro público desligado no Supabase (manual).
- **Limite de chamadas da Meta** (erro #4): o app em modo Desenvolvimento tem cota pequena. A consulta
  automática do Direct fica **desligada** (`DIRECT_AUTO_POLL`); o Direct entra pelo botão **"Buscar Direct
  agora"** na caixa de entrada. Comentários continuam chegando por webhook, sem gastar cota. Quando a Meta
  bloqueia, o ChatFlow pausa as chamadas (pausa crescente: 15, 30, 60, 120 min) e reenvia depois, na ordem de chegada, por até 24 h, sem falhar a execução nem pausar a automação.
  Direct automático para seguidores reais exige publicar o app e obter Advanced Access (análise da Meta).
- **Funil com cliques**: o botão de link aponta para `/l/<código>` no próprio ChatFlow, que conta o clique e
  redireciona. Um código por envio (sabe quem clicou e de qual publicação). Robôs de prévia (Instagram,
  Facebook, WhatsApp) não contam. Sem endereço público https, manda o link original.
- **Relatórios**: funil (comentários → pedidos → enviados → cliques), ranking por publicação com imagem
  (cache de 6 h, 1 chamada à Meta) e desempenho por automação; períodos de 7, 30 e 90 dias.
- **IA desativada**: telas de IA e base de conhecimento removidas; o editor não oferece mais o bloco e não
  publica fluxos com ele. Não há mais dados de demonstração no app.

## Rodando no Windows

Pré-requisitos: [Node.js LTS](https://nodejs.org) 20 ou superior e um projeto no Supabase.
Passo a passo completo: [`docs/SETUP-SUPABASE.md`](docs/SETUP-SUPABASE.md).

```powershell
npm install
npm run chaves   # gera TOKEN_ENCRYPTION_KEY e CRON_SECRET no .env.local
npm run dev
```

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento em http://localhost:3000 |
| `npm run migrar` | Aplica no Supabase as migrations que faltam (usa `SUPABASE_DB_URL`) |
| `npm run vercel:env` | Copia as variáveis de produção do `.env.local` para a Vercel |
| `npm run agendar -- <url>` | Agenda no Supabase a consulta a cada minuto (`status` e `parar` também) |
| `npm run conectar -- email` | Alternativa ao botão "Conectar conta" (usa o token do `.env.local`) |
| `npm run meta <comando>` | Utilitário da Meta: `conta`, `inscricao`, `comentarios`, `conversas`, `consultar`, `simular` |
| `npm run test` | Testes automatizados (Vitest) |
| `npm run test:db` | Migrations + testes SQL (isolamento e processamento) num Postgres local (Linux/macOS; exige `psql`) |
| `npm run lint` / `npm run build` | Qualidade e build de produção |

## Segurança

- Chaves só em variáveis de ambiente. Só `NEXT_PUBLIC_SUPABASE_URL` e a chave pública vão ao
  navegador; os dados ficam protegidos pelo RLS.
- `SUPABASE_SERVICE_ROLE_KEY` é usada apenas no webhook, na consulta periódica e nos scripts.
- Webhook: assinatura `X-Hub-Signature-256` validada com o corpo bruto; responde 500 se não
  conseguir gravar, para a Meta reenviar.
- Consulta periódica: exige `Authorization: Bearer <CRON_SECRET>` (mínimo de 32 caracteres).
- Tokens nunca vão na URL das chamadas à Meta nem aparecem em logs.
- Excluir um espaço de trabalho apaga em cascata todos os seus dados, inclusive tokens (base da LGPD).

## Estrutura

```
supabase/
  migrations/               # esquema, segurança (RLS, auditoria, cadastro) e indicadores
  tests/                    # testes de isolamento (SQL) e simulação mínima do Supabase
src/
  middleware.ts             # protege as páginas e renova a sessão
  app/
    login/                  # tela e ações de login/logout
    (app)/                  # área logada (AppShell)
    api/webhooks/meta/      # webhook da Meta
    api/cron/poll-direct/   # consulta periódica do Direct
  components/               # ui (padrão shadcn), layout, gráficos, formulários
  lib/
    supabase/               # clientes: sessão do usuário (RLS) e administrativo (service role)
    crypto/token.ts         # criptografia dos tokens
    meta/                   # assinatura, interpretação de eventos, Graph API, consulta do Direct
    events/store.ts         # gravação de eventos sem duplicidade
    metrics.ts              # indicadores (função dashboard_metrics no banco)
    workspace.ts            # usuário logado + espaço de trabalho ativo
scripts/                    # chaves, conectar conta, utilitário da Meta, teste do banco
docs/                       # roteiros (Supabase, teste da Meta)
```

## Padrão visual

| Token | Valor | Uso |
|---|---|---|
| `background` | `#0e0f13` | Fundo grafite |
| `surface` / `surface-2` / `surface-3` | `#15171c` / `#1c1f26` / `#252932` | Cards, campos, hover |
| `border` | `#2a2e38` | Bordas discretas |
| `primary` | `#8b5cf6` | Roxo — ação principal, item ativo |
| `accent` | `#3b82f6` | Azul — informação, série secundária |
| `success` / `warning` / `danger` | verde / âmbar / vermelho | Status |

Fonte Geist (local). Componentes em `src/components/ui` seguem o padrão shadcn/ui
(`npx shadcn@latest add <componente>` funciona).
