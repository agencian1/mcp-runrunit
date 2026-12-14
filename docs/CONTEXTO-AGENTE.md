# Contexto para uso assertivo das tools MCP Runrun.it

Este documento define regras e convenções para que o agente (Cursor/IA) use as tools do MCP Runrun.it de forma **assertiva** e **inteligente**, reduzindo erros e escolhendo a tool correta em cada situação.

---

## 1. Visão geral

- Caminho do arquivo de índice da documentação dos endpoints: `docs/indíce.md` (relativo à raiz da pasta Cursor Plugin)
- Rules e code styles: `mcp-runrunit/docs/standard.md` Arquivo com regras de código padrão de nomenclatura, declaração de funções
- **Board Kanban padrão (coluna Task):** `board_id: 96356` (Ongoing). Necessário para a tool de sugestão de devs do MCP Sentinel.

---

## 2. Quando usar cada tool

### Tasks

| Intenção do usuário                                                  | Tool recomendada           | Observação                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listar tarefas (minhas, do projeto, fechadas etc.)                   | `runrunit_list_tasks`      | Use filtros: `project_id`, `is_closed`, `user_id`, `page`, `limit`.                                                                                                                                                                                                                    |
| Ver detalhes de **uma** tarefa                                       | `runrunit_get_task`        | Exige `id` (número). Preferir após listar quando precisar de detalhes.                                                                                                                                                                                                                 |
| Ver subtarefas de uma tarefa                                         | `runrunit_list_subtasks`   | Exige `task_id` (número).                                                                                                                                                                                                                                                              |
| **Criar** tarefa                                                     | `runrunit_create_task`     | Obrigatório: `title`, `type_id`. Opcional: `project_id`, `desired_date` (ISO), `assignments`.                                                                                                                                                                                          |
| **Alterar** tarefa (título, data, link da branch etc.)               | `runrunit_update_task`     | Exige `id` e `task` (objeto com apenas os campos a atualizar). Para mover entre colunas do board, use `runrunit_move_task_stage`.                                                                                                                                                      |
| **Mover** tarefa de etapa/coluna (Task, Ongoing, Manager Validation) | `runrunit_move_task_stage` | Exige `task_id`; use `board_stage_id` ou `board_stage_name`. **Regra:** tarefas só avançam; retorno permitido apenas para "Task" ou "Blocked Task" (impedimento/não finalizado). Para etapas que exigem "Link da branch", preencher antes com `runrunit_update_task` (link_da_branch). |
| **Excluir** tarefa                                                   | `runrunit_delete_task`     | Exige `id`. Operação irreversível; confirmar com o usuário se fizer sentido.                                                                                                                                                                                                           |

### Comments

| Intenção do usuário                                                 | Tool recomendada                   | Observação                                                                                                                        |
| ------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Ver comentários de uma tarefa                                       | `runrunit_list_task_comments`      | Exige `task_id`.                                                                                                                  |
| Ver um comentário específico                                        | `runrunit_get_comment`             | Exige `id` do comentário.                                                                                                         |
| **Criar** comentário em tarefa                                      | `runrunit_create_comment`          | Exige `task_id` e as seções `escopo`, `como_foi_feito`, `arquivos_configuracoes`, `como_validar` e `links`. A tool monta o texto. |
| **Criar** comentário na sessão externa (compartilhada com clientes) | `runrunit_create_external_comment` | Exige `task_id` e `text`. Envia `channel_name: "guest"` para a API.                                                               |
| **Editar** texto do comentário                                      | `runrunit_update_comment`          | Exige `id` e as mesmas cinco seções do template.                                                                                  |
| **Excluir** comentário                                              | `runrunit_delete_comment`          | Exige `id`.                                                                                                                       |
| Adicionar reação (emoji)                                            | `runrunit_comment_reaction`        | Exige `comment_id` e `emoji` (ex.: `"👍"`).                                                                                       |

### Code Review e QA

| Intenção do usuário          | Tool recomendada               | Observação                                                                                                 |
| ---------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Preparar revisão de código   | `runrunit_prepare_code_review` | Lê task, diff, arquivos alterados e checklist. Exige branch `task_[número]` e sem alterações pendentes.    |
| Registrar achados da revisão | `runrunit_record_code_review`  | Envia `findings`. `bloqueante`/`importante` reprovam; `sugestao` não. Grava `.runrunit/reviews/task_<n>/`. |
| Preparar QA visual           | `runrunit_qa_prepare`          | Baixa anexos de imagem da task. Exige `preview_url` e `pull_request_url`.                                  |
| Montar plano de QA           | `runrunit_qa_plan`             | Checklist com origem (`briefing` ou `imagem`) e roteiro. `awaiting_approval` antes de executar.            |
| Registrar passo do QA        | `runrunit_qa_record_step`      | Um item por chamada. Falha visual exige print.                                                             |
| Publicar relatório de QA     | `runrunit_qa_publish`          | Publica arquivos na branch `qa/task_<n>` e comenta na PR. `approved: true` para executar.                  |

### GitHub — commits, branches e PRs

Uma tool por skill em `cursor-skills/platforms/github/`. Nenhuma tool executa o passo da seguinte: use `next_tool` só se o pedido incluir esse passo.

**Aprovação:** `runrunit_create_task_branch`, `runrunit_commit_per_file` e `runrunit_create_pr_github` devolvem um plano (`status: "awaiting_approval"`) e não alteram o git enquanto `approved` não for `true`. Mostre o plano ao usuário e só então chame de novo com `approved: true` e o mesmo payload (em commits, a lista `commits` aprovada).

| Intenção                                          | Tool                             | Observação                                                                                                                                                                         |
| ------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escolher o passo (branch, mensagem, commit ou PR) | `runrunit_commits_branches_prs`  | `intent`: `branch`, `message`, `commit`, `branch_and_commit`, `pr`. Só roteia. `pr` aponta para o checklist, não para abrir a PR.                                                  |
| Criar branch `task_[número]`                      | `runrunit_create_task_branch`    | `project_root` obrigatório. `task_id` ou branch atual `task_[número]`. `includes_commit: true` só preenche `next_tool`.                                                            |
| Redigir a mensagem                                | `runrunit_format_commit_message` | Formato `[numero] - [tipo] - [descrição]`. Não commita. `called_from: "commit-per-file"` evita voltar para `runrunit_commit_per_file`.                                             |
| Um commit por arquivo                             | `runrunit_commit_per_file`       | Ordem de dependência. Ignora `.env`, chaves e `credentials.json`. Não abre PR. `includes_pr: true` aponta `next_tool` para `runrunit_check_pr`.                                    |
| Conferir o checklist                              | `runrunit_check_pr`              | Somente leitura. Fim da cadeia do fluxo (`next_tool` null). Não abre PR.                                                                                                           |
| Abrir a PR no GitHub                              | `runrunit_create_pr_github`      | Base `development` ou `homolog`. `main` e `master` são recusados. Exige `type` e `title_description`. Depois de executar, use `pull_request_url`, `branch` e `target_environment`. |

Depois da PR, a própria tool não comenta nem grava link: chame `runrunit_create_comment` e `runrunit_update_task` (`link_da_branch` com a URL da PR, `link_da_branch_relatorio` com a URL da branch). Evidências visuais seguem a skill `registrar-evidencias`.

### Sugestão de desenvolvedor (MCP Sentinel)

| Intenção do usuário                                                | Tool recomendada                                   | Observação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encontrar dev com fila mais livre / sugerir quem pode pegar tarefa | `runrunit_suggest_devs_with_free_queue` (Sentinel) | **Obrigatório** informar `board_id` e/ou `task_stage_ids` para identificar a coluna "Task" do Kanban. Usar `board_id: 96356` (Ongoing) se não houver outro definido. Por padrão inclui **todos** os devs elegíveis (incl. quem tem **zero** tarefas na coluna Task, que aparecem primeiro); o critério "menos tarefas" só ordena entre quem tem tarefas. Por padrão considera **somente desenvolvedores** (`only_developers: true`), excluindo Gestor, Social, Inovação e outras áreas não-dev. Opcionais: `team_id`, `tribe_id`, `squad_id`, `project_id`, `project_tag`, `limit` (1–10), `include_zero_tasks` (padrão true), `only_developers` (padrão true), `only_active_devs`. |

### Discord (histórico por projeto / 1 canal por cliente)

| Intenção do usuário                              | Tool recomendada                         | Observação                                                                                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enviar mensagem em um canal Discord              | `runrunit_discord_send_message`          | Exige `channel_id` e `content`. Opcional: `task_id`, `project_id` para contexto. Requer `BOT_RUNRUNIT_REPORT` no env.                                                                                 |
| Criar canal de texto no servidor Discord         | `runrunit_discord_create_channel`        | Exige `name`. Opcional: `guild_id` (ou use `DISCORD_GUILD_ID`), `parent_id` (categoria), `topic`.                                                                                                     |
| Listar canais do servidor Discord                | `runrunit_discord_list_channels`         | Opcional: `guild_id` (senão usa `DISCORD_GUILD_ID` ou resolve por `DISCORD_CHANNEL_ID`).                                                                                                              |
| Garantir canal por cliente (1 canal por cliente) | `runrunit_discord_get_or_create_channel` | Passar `client_id` e/ou `client_name` (Runrun.it). Retorna `channel_id` e `channel_name`; cria o canal se não existir. Usar antes de `runrunit_discord_send_message` para enviar no canal do cliente. |

**Regra – Categoria Tasks:** Na categoria **Tasks** do Discord, **só criar um novo canal se o projeto ainda não existir**. Sempre fazer a **busca por nome do projeto** (ex.: via `runrunit_discord_list_channels`, filtrar canais na categoria Tasks pelo nome do projeto). Se já existir canal com o nome do projeto, usar esse canal; caso contrário, criar o novo canal na categoria Tasks.

Variáveis de ambiente para Discord: `BOT_RUNRUNIT_REPORT` (token do bot), `DISCORD_CHANNEL_ID` (canal padrão), `DISCORD_GUILD_ID` (ID do servidor para listar/criar canais). Ver `.env.example`.

---

## 3. Parâmetros: tipos e formatos

- **IDs:** sempre **números** (`number`). Não enviar como string (ex.: `id: 123`, não `id: "123"`).
- **Datas:** sempre **ISO 8601** (ex.: `desired_date: "2025-03-15"` ou `"2025-03-15T14:00:00Z"`).
- **Lista de IDs em filtro:** em `runrunit_list_tasks`, o parâmetro `ids` é **string** com IDs separados por vírgula (ex.: `"1,2,3"`).
- **assignments (criar tarefa):** array de objetos `{ assignee_id: string, team_id?: number }`. `assignee_id` é obrigatório em cada item.
- **sort_dir:** apenas `"asc"` ou `"desc"`.
- **limit:** entre 1 e 100; usar paginação (`page`, `limit`) para listas grandes.

---

## 4. Fluxos recomendados

1. **Atualizar uma tarefa**
   - Se o usuário não informar o ID: usar `runrunit_list_tasks` com filtros (ex.: `project_id`, `is_closed: false`) e depois `runrunit_get_task(id)` se precisar confirmar o contexto.
   - Em `runrunit_update_task`, enviar em `task` **apenas os campos que mudam** (ex.: `{ title: "Novo título" }` ou `{ desired_date: "2025-03-20" }`).

2. **Criar comentário**
   - Garantir que `task_id` existe (ex.: usuário acabou de listar/abrir a tarefa, ou chamar antes `runrunit_get_task` para validar).

3. **Fluxo completo de entrega: code review, PR e QA**
   - **Ordem obrigatória:**
     1. Implementar e commitar um arquivo por vez com `runrunit_commit_per_file`.
     2. Preparar e registrar o code review com `runrunit_prepare_code_review` e `runrunit_record_code_review`. A PR só abre com revisão aprovada no HEAD atual.
     3. Abrir a PR com `runrunit_create_pr_github` (base `development` ou `homolog`).
     4. Capturar evidências com a skill [registrar-evidencias](skills/registrar-evidencias/SKILL.md) (URL antes e depois) quando houver UI.
     5. Com as evidências e a URL da PR, comentar na task com `runrunit_create_comment` preenchendo `escopo`, `como_foi_feito`, `arquivos_configuracoes`, `como_validar` (pelo menos dois passos) e `links` (URL da PR, preview e evidências em URLs cruas). Runrun.it não aceita Markdown. `url_antes` e `url_depois` são opcionais e a tool acrescenta `Antes:` e `Depois:` no final de Links.
     6. Atualizar a task com o link da branch: `runrunit_update_task(id, { task: { link_da_branch: "<url_da_pr>", link_da_branch_relatorio: "<url_da_branch>" } })`. O campo `link_da_branch` é mapeado para o custom field "Link da branch" (`custom_32`); `link_da_branch_relatorio` é mapeado para `custom_12` ao publicar o relatório do que foi feito. **Sempre** preencher com a URL obtida no passo 3.
     7. Quando a PR estiver publicada, executar o QA visual com `runrunit_qa_prepare`, `runrunit_qa_plan`, `runrunit_qa_record_step` e `runrunit_qa_publish`. Se houver falhas, volte ao passo 1.
     8. Mover a task para a etapa seguinte (ex.: Manager Validation) **depois** do link da branch e do QA: `runrunit_move_task_stage(task_id, { board_stage_name: "Manager Validation" })`. Etapas que exigem "Link da branch" só aceitam a mudança após o link estar preenchido.

4. **Evitar muitas chamadas**
   - Preferir `runrunit_list_tasks` com `limit` e filtros em vez de várias `runrunit_get_task` em sequência quando só precisar de resumo.
   - Para “listar e depois atualizar uma”, usar: `list_tasks` (ou `get_task` se já tiver o ID) → `update_task`.

---

## 5. Erros comuns e como evitar

| Situação                                                                         | Causa provável                                       | Ação                                                                                                                              |
| -------------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| "Missing RUNRUNIT_APP_KEY or RUNRUNIT_USER_TOKEN"                                | Credenciais não configuradas no cliente MCP.         | Orientar o usuário a configurar `env` no MCP (ex.: `.cursor/mcp.json`) com `RUNRUNIT_APP_KEY` e `RUNRUNIT_USER_TOKEN`.            |
| API retorna 4xx/5xx                                                              | ID inexistente, permissão, ou payload inválido.      | Verificar se `id`/`task_id`/`comment_id` existem; em update, enviar só campos suportados pela API.                                |
| Resposta vazia ou inesperada                                                     | Filtros muito restritivos ou recurso não encontrado. | Ajustar filtros em `list_tasks` ou confirmar com `get_task`/`get_comment` se o recurso existe.                                    |
| Rate limit (429)                                                                 | Muitas requisições em pouco tempo.                   | Reduzir chamadas; agrupar lógica; não fazer loops grandes sem necessidade.                                                        |
| TASK_STAGE_NOT_RESOLVED (Sentinel)                                               | Coluna "Task" não identificada na sugestão de devs.  | Informar `board_id` (ex.: `96356` para Ongoing) e/ou `task_stage_ids` ao chamar `runrunit_suggest_devs_with_free_queue`.          |
| "Missing BOT_RUNRUNIT_REPORT" / "Missing DISCORD_GUILD_ID or DISCORD_CHANNEL_ID" | Credenciais Discord não configuradas.                | Configurar no env do MCP: `BOT_RUNRUNIT_REPORT` (token do bot) e `DISCORD_GUILD_ID` ou `DISCORD_CHANNEL_ID` para o servidor alvo. |
| Discord rate limit (429)                                                         | Muitas requisições à API Discord.                    | Reduzir chamadas; aguardar o tempo indicado na mensagem de erro.                                                                  |

---

## 6. Glossário rápido (Runrun.it)

- **task:** tarefa no Runrun.it; tem `id`, `title`, `type_id`, `project_id`, `desired_date`, etc.
- **type_id:** tipo da tarefa (ex.: bug, feature); ID numérico definido no workspace.
- **project_id:** ID do projeto ao qual a tarefa pertence (opcional em criação).
- **assignments:** responsáveis pela tarefa; cada item tem `assignee_id` (e opcionalmente `team_id`).
- **is_closed:** tarefa entregue/fechada (true/false).
- **Comments:** comentários podem ser em uma **task** (`task_id`) ou em um **project** (API suporta `project_id` + `text`; a tool atual expõe apenas comentário em tarefa com `task_id` + `text`).
- **board_id:** ID do board Kanban no Runrun.it; usado pela tool de sugestão de devs (Sentinel) para localizar a coluna "Task". Ex.: `96356` (Ongoing).
- **task_stage_ids:** IDs dos estágios/colunas do Kanban que representam a coluna "Task". Se não informado, o Sentinel tenta inferir por nome (ex.: stage com "Task" no nome) quando `board_id` é informado.
- **custom_fields / link_da_branch:** A API usa chaves opacas (ex.: `custom_32`) para campos customizados. O MCP expõe o campo "Link da branch" (URL da PR) como **link_da_branch** em `runrunit_update_task`: ao enviar `task: { link_da_branch: "https://github.com/..." }`, o valor é gravado no custom field correspondente (ex.: `custom_32`).

---

## 7. Resumo para o agente

- **Sempre** usar IDs numéricos e datas em ISO 8601.
- **Escolher** a tool pelo verbo (listar → list*\*, ver um → get*\_, criar → create\_\_, alterar → update*\*, excluir → delete*\*).
- **Em updates**, enviar só os campos que mudam dentro de `task`.
- **Respeitar** rate limit: evitar muitas chamadas seguidas; usar filtros e paginação em listagens.
- **GitHub workflow:** apresentar o plano (`awaiting_approval`) e só repetir a tool com `approved: true` depois que o usuário aceitar. Não pular `next_tool` para commitar ou abrir PR se o pedido não incluir esse passo.
- Em caso de **erro da API**, informar ao usuário de forma clara e sugerir verificar ID, permissões e credenciais MCP.
- Para **sugerir dev com fila livre** (Sentinel), sempre passar `board_id` (ex.: `96356`) ou `task_stage_ids` para evitar erro TASK_STAGE_NOT_RESOLVED.
