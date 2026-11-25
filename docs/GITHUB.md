# GitHub: histórico, testes automáticos, publicação, alertas e backup

Depois deste roteiro:
- cada mudança fica no histórico (dá para voltar atrás);
- a cada envio para o GitHub, os testes rodam; **só se passarem**, as migrations são aplicadas e a
  Vercel recebe a versão nova (fim do `npx vercel --prod` manual);
- a cada 30 min o GitHub confere a Saúde do sistema e **manda e-mail** se algo estiver vermelho;
- todo domingo há um backup criptografado do banco, guardado por 30 dias.

Tudo no PowerShell, **um comando por vez**. Nunca cole tokens, senhas ou a URL do banco em prints.

---

## 1. Instalar e configurar o Git (uma vez)

```
winget install --id Git.Git -e
```
Feche e abra o PowerShell. Depois (troque pelo seu nome e e-mail do GitHub):
```
git config --global user.name "Seu Nome"
```
```
git config --global user.email "seu-email@exemplo.com"
```

## 2. Criar o repositório no GitHub

1. Crie uma conta em **github.com** (gratuita) e ative a verificação em duas etapas.
2. Clique em **New repository** → nome `chatflow` → **Private** → NÃO marque README/.gitignore → **Create**.

## 3. Pasta nova a partir do pacote (já vem com o histórico)

```
Expand-Archive $HOME\Downloads\chatflow-github.zip -DestinationPath $HOME\Projetos\chatflow-github -Force
```
```
Copy-Item $HOME\Projetos\chatflow\.env.local $HOME\Projetos\chatflow-github\chatflow\
```
```
Copy-Item -Recurse $HOME\Projetos\chatflow\.vercel $HOME\Projetos\chatflow-github\chatflow\
```
```
cd $HOME\Projetos\chatflow-github\chatflow
```
```
npm install
```
Confira que o `.env.local` **não** vai para o GitHub (a resposta deve ser vazia):
```
git status --short --ignored | Select-String "env.local"
```
> Se aparecer `!! .env.local`, está certo (o `!!` significa "ignorado"). Se aparecer sem `!!`, pare e me avise.

## 4. Enviar para o GitHub

Troque `SEU-USUARIO`:
```
git remote add origin https://github.com/SEU-USUARIO/chatflow.git
```
```
git push -u origin main
```
Na primeira vez abre o navegador para você autorizar o Git.

## 5. Segredos do GitHub

No repositório: **Settings → Secrets and variables → Actions → New repository secret**. Crie um por um:

| Nome | Valor | Onde pegar |
|---|---|---|
| `CHATFLOW_URL` | `https://chatflow-seven-phi.vercel.app` | — |
| `CRON_SECRET` | o mesmo do `.env.local` | `Select-String "^CRON_SECRET=" .env.local` |
| `SUPABASE_DB_URL` | a mesma do `.env.local` | `Select-String "^SUPABASE_DB_URL=" .env.local` |
| `BACKUP_PASSPHRASE` | senha nova do backup (abaixo) | gerar |
| `VERCEL_TOKEN` | token da Vercel | vercel.com → Account Settings → **Tokens** → Create |
| `VERCEL_ORG_ID` | `orgId` | `Get-Content .vercel\project.json` |
| `VERCEL_PROJECT_ID` | `projectId` | `Get-Content .vercel\project.json` |

Copie só o que vem **depois** do `=` (ou entre aspas, no `project.json`).

Senha do backup (gera 32 caracteres aleatórios):
```
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```
**Guarde essa senha num gerenciador de senhas.** Sem ela o backup não abre — nem você, nem eu.

Rode `cls` depois de copiar os valores.

## 6. Desligar a publicação automática da própria Vercel

Para só o GitHub (com testes) publicar: vercel.com → projeto **chatflow** → **Settings → Git**.
Se houver um repositório conectado, clique em **Disconnect**. (Se nunca conectou, nada a fazer.)

## 7. Testar

No GitHub, aba **Actions**:
1. **Verificação**: rodou sozinha no `git push`. Deve ficar verde nos dois passos (*testes* e
   *publicar*). Verde = publicado na Vercel.
2. **Alerta de saúde** → **Run workflow** → verde.
3. **Backup do banco** → **Run workflow** → verde; na página da execução aparece **backup-banco** em
   *Artifacts*.

Para o e-mail de alerta chegar: github.com → **Settings → Notifications → Actions** → marque
**Email** e "Only notify for failed workflows".

---

## Como as atualizações chegam daqui em diante

Em vez de zip, você recebe um arquivo `.patch`. Na pasta do projeto:
```
git am $HOME\Downloads\NOME-DO-ARQUIVO.patch
```
```
npm install
```
```
git push
```
O `git push` dispara testes → migrations → publicação. Acompanhe na aba **Actions**.

**Voltar uma versão:** Vercel → projeto → **Deployments** → na versão anterior, **⋮ → Promote to
Production**. (Migrations não voltam sozinhas: me chame.)

## Restaurar um backup (emergência)

1. Actions → **Backup do banco** → execução da data → baixe **backup-banco** e extraia o `.zip`.
2. Descriptografe (Git Bash, instalado junto com o Git):
   ```
   gpg --decrypt chatflow-AAAAMMDD.sql.gz.gpg > chatflow.sql.gz
   ```
3. Não restaure por cima do banco em uso sem ajuda: o arquivo tem todos os contatos e logins.
   Me chame com o arquivo descriptografado em mãos (sem enviar o conteúdo).
