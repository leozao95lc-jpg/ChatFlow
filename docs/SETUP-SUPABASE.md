# Fase 2 — Configurar o Supabase e entrar no ChatFlow

Tempo estimado: 30 a 40 minutos. Todos os comandos são para o **PowerShell**, um por vez.

## 0. Trocar a versão do projeto

Pare o `npm run dev` (`Ctrl+C`) e feche a janela do `cloudflared`, se estiverem abertos.

```powershell
cd $HOME\Projetos
Rename-Item chatflow chatflow-anterior
Expand-Archive $HOME\Downloads\chatflow-fase2.zip -DestinationPath $HOME\Projetos
Copy-Item chatflow-anterior\.env.local chatflow\.env.local
cd chatflow
npm install
```

O `.env.local` antigo é reaproveitado (chave secreta da Meta, token de verificação e token de acesso).
Quando tudo estiver funcionando, a pasta `chatflow-anterior` pode ser apagada.

## 1. Criar o projeto no Supabase

1. Acesse https://supabase.com e crie a conta (pode entrar com o GitHub ou e-mail).
2. **New project**:
   - Name: `chatflow`
   - Database password: gere uma senha forte e **guarde-a** (gerenciador de senhas).
   - Region: **Central EU (Frankfurt)** ou **West EU (Ireland)**, as mais próximas de Valência.
   - Plano gratuito.
3. Espere o projeto terminar de criar (1 a 2 minutos).

## 2. Criar as tabelas (migrations)

As tabelas são criadas pelo comando `npm run migrar`, que aplica os arquivos de
`supabase\migrations` direto no banco, em ordem, cada um por inteiro ou nada.
(O editor SQL do painel não serve: ele recusa trechos válidos das funções de segurança.)

### 2.1 Pegar o endereço de conexão do banco

1. No painel do projeto, clique no botão **Connect** (no topo da página).
2. Na aba **Connection String**, escolha o tipo **URI** e procure o bloco **Session pooler**.
   Não use a "Direct connection": ela exige IPv6, que muitas redes domésticas não têm.
3. Copie o endereço. Ele tem este formato:

```
postgresql://postgres.abcdefghij:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

4. Troque `[YOUR-PASSWORD]` (inclusive os colchetes) pela senha do banco criada no passo 1.
   Se não lembrar a senha: **Project Settings → Database → Reset database password**.

Se a senha tiver caracteres como `@`, `#`, `/`, `?` ou `%`, a conexão falha. Nesse caso, gere uma
senha nova só com letras e números (o botão **Generate** do reset faz isso).

### 2.2 Gravar no `.env.local`

Cole o endereço completo, já com a senha, quando pedir:

```powershell
$v = Read-Host "Cole a URI do Session pooler"; if (Select-String -Path .env.local -Pattern '^SUPABASE_DB_URL=' -Quiet) { (Get-Content .env.local -Encoding UTF8) -replace '^SUPABASE_DB_URL=.*', "SUPABASE_DB_URL=$v" | Set-Content .env.local -Encoding UTF8 } else { Add-Content .env.local "SUPABASE_DB_URL=$v" -Encoding UTF8 }
```

### 2.3 Aplicar

```powershell
npm run migrar
```

O resultado esperado termina com:

```
Conferência: 18 tabelas, 18 com RLS, gatilho de cadastro: 1, função do dashboard: 1
Usuários sem espaço de trabalho: 0 | leitura liberada para usuários logados: sim
Tudo certo.
```

Se você já tinha rodado o primeiro arquivo pelo editor SQL, ele aparece como
"já existia" e é registrado; os outros dois são aplicados normalmente.
Rodar o comando de novo é seguro: ele só aplica o que falta.

| Mensagem | O que fazer |
|---|---|
| `Senha do banco incorreta` | Confira a senha na `SUPABASE_DB_URL` (sem os colchetes) |
| `Endereço do banco não encontrado` ou `Sem rota até o banco` | Use a URI do **Session pooler**, não a conexão direta |
| `Troque [YOUR-PASSWORD]...` | A senha não foi colocada no endereço |
| `Falhou em ...` | Nada daquela migration foi aplicado. Mande a mensagem completa |

## 3. Login: fechar o cadastro e criar seu usuário

O ChatFlow é de uso interno: ninguém se cadastra sozinho.

1. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up**. Mantenha **Email** ligado.
2. **Authentication → Users → Add user → Create new user**:
   - E-mail e senha (forte) que você vai usar no ChatFlow.
   - Marque **Auto Confirm User**.

Crie o usuário **depois** das migrations: é nesse momento que o banco cria seu perfil e seu
espaço de trabalho. Faça isso **só para você** (o proprietário).

**Demais pessoas da equipe:** no ChatFlow, em **Configurações → Equipe → Adicionar pessoa**. Assim elas
entram no seu espaço de trabalho, com o papel escolhido, e recebem uma senha provisória. Quem for criado
pelo painel do Supabase ganha um espaço próprio e vazio, sem ver nada da equipe.

## 4. Chaves do Supabase no `.env.local`

No painel: **Project Settings → API Keys** (a URL fica em **Project Settings → Data API**).

O Supabase mostra dois formatos de chave; os dois funcionam:
- novo: **Publishable key** (`sb_publishable_...`) e **Secret key** (`sb_secret_...`);
- antigo (aba *Legacy*): **anon** e **service_role**.

Rode cada linha e cole o valor quando pedir:

```powershell
$v = Read-Host "Cole a Project URL"; (Get-Content .env.local -Encoding UTF8) -replace '^NEXT_PUBLIC_SUPABASE_URL=.*', "NEXT_PUBLIC_SUPABASE_URL=$v" | Set-Content .env.local -Encoding UTF8
```

```powershell
$v = Read-Host "Cole a publishable (ou anon) key"; (Get-Content .env.local -Encoding UTF8) -replace '^NEXT_PUBLIC_SUPABASE_ANON_KEY=.*', "NEXT_PUBLIC_SUPABASE_ANON_KEY=$v" | Set-Content .env.local -Encoding UTF8
```

```powershell
$v = Read-Host "Cole a secret (ou service_role) key"; (Get-Content .env.local -Encoding UTF8) -replace '^SUPABASE_SERVICE_ROLE_KEY=.*', "SUPABASE_SERVICE_ROLE_KEY=$v" | Set-Content .env.local -Encoding UTF8
```

A **secret/service_role** ignora todas as regras de acesso: nunca envie em conversa nem print.

## 5. Gerar as chaves locais

```powershell
npm run chaves
```

Gera a chave que criptografa os tokens da Meta e o segredo da rota de consulta do Direct.
**Guarde uma cópia da `TOKEN_ENCRYPTION_KEY`** no gerenciador de senhas: sem ela, os tokens
salvos no banco não podem ser lidos (seria preciso conectar a conta de novo).

## 6. Entrar no ChatFlow

```powershell
npm run dev
```

Abra http://localhost:3000. Você cai na tela de login; entre com o usuário do passo 3.
O Dashboard aparece **zerado**: agora os números vêm do banco, e ainda não há dados.

## 7. Conectar a conta do Instagram

Com o `npm run dev` rodando, em **outra aba** do PowerShell, na pasta do projeto
(troque pelo e-mail do seu usuário do ChatFlow):

```powershell
npm run conectar -- seu@email.com
```

Deve aparecer a conta do Instagram e "Conta conectada e token salvo criptografado".
Depois, apague o token do `.env.local` (o app passa a usar o do banco):

```powershell
(Get-Content .env.local -Encoding UTF8) -replace '^INSTAGRAM_ACCESS_TOKEN=.*', 'INSTAGRAM_ACCESS_TOKEN=' | Set-Content .env.local -Encoding UTF8
```

Na tela **Conexão Instagram**, a conta aparece como **Ativa**.

## 8. Testar comentário e Direct gravando no banco

1. Abra o túnel (aba separada) e atualize a URL do webhook no painel da Meta, como no teste anterior:

```powershell
cloudflared tunnel --url http://localhost:3000
```

2. **Comentário**: pela segunda conta, comente num post. Em até 10 segundos aparece em
   **Conexão Instagram → Eventos recebidos**, origem *Webhook*.
3. **Direct**: pela segunda conta, mande uma mensagem. Depois rode:

```powershell
npm run meta consultar
```

   A mensagem aparece na tela com origem *Consulta*. Rodar de novo não duplica.

## 9. Consulta automática a cada minuto (opcional agora)

O Direct só é consultado sozinho quando o app tem um endereço público fixo, o que acontece na
Fase 9 (Vercel). Com o túnel dá para testar, mas o endereço muda a cada reinício e o agendamento
precisa ser refeito. Para ativar:

1. **Database → Extensions**: ative `pg_cron` e `pg_net`.
2. Veja o seu `CRON_SECRET`:

```powershell
Select-String -Path .env.local -Pattern "^CRON_SECRET"
```

3. No **SQL Editor**, troque os dois valores e rode:

```sql
-- Guarda o segredo no cofre do Supabase (não fica visível no agendamento)
select vault.create_secret('COLE_O_CRON_SECRET', 'chatflow_cron_secret');

select cron.schedule(
  'chatflow-poll-direct',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://SEU-ENDERECO/api/cron/poll-direct',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'chatflow_cron_secret')
    ),
    timeout_milliseconds := 30000
  );
  $$
);
```

Para parar: `select cron.unschedule('chatflow-poll-direct');`

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Tela de login diz "Supabase não configurado" | URL ou publishable key faltando no `.env.local`; reinicie o `npm run dev` |
| "E-mail ou senha incorretos" com a senha certa | Usuário criado sem **Auto Confirm User** |
| Erro "Usuário sem workspace" | Usuário criado antes das migrations: apague-o em Authentication → Users e crie de novo |
| `npm run conectar` diz que não há usuário | Use o e-mail exato do passo 3 |
| Webhook devolve 500 no painel da Meta | `SUPABASE_SERVICE_ROLE_KEY` errada ou faltando |
| Conta aparece como "Precisa reconectar" | Token expirado ou revogado: gere outro no painel da Meta, coloque no `.env.local` e rode `npm run conectar` de novo |
