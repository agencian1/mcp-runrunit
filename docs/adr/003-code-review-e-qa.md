# ADR 0003: Code Review e QA automatizado

| Campo        | Valor                        |
| ------------ | ---------------------------- |
| Status       | Aceito                       |
| Data         | 14/12/2026                   |
| Responsáveis | Mantenedores do mcp-runrunit |

## Contexto

O fluxo de entrega hoje já tem branch, commit, checklist e PR. Faltavam duas etapas: revisão de código local antes de abrir a PR e QA visual depois da PR, ambos conduzidos pelo agente do Cursor. O MCP deve validar estrutura e guardar estado, mas não executa o trabalho cognitivo.

## Decisão

1. **Code review local.** Duas tools: `runrunit_prepare_code_review` lê o contexto e o diff, e `runrunit_record_code_review` grava os achados. O veredito é `approved` apenas quando não há achados `bloqueante` nem `importante`. A PR só abre se o HEAD atual coincidir com o HEAD aprovado.
2. **QA pós-PR.** Quatro tools: `runrunit_qa_prepare`, `runrunit_qa_plan`, `runrunit_qa_record_step`, `runrunit_qa_publish`. Cada item do checklist precisa de `origem` (`briefing` ou `imagem`). Falhas visuais exigem print.
3. **Armazenamento.** `.runrunit/` na raiz do projeto guarda reviews e QA, e é excluído automaticamente do commit-per-file.
4. **Publicação.** `runrunit_qa_publish` sobe arquivos para uma branch `qa/task_<n>` separada e comenta na PR. Falhas apontam de volta para o fluxo de code review.

## Consequências

- O desenvolvedor precisa passar por code review antes da PR.
- O QA tem rastro documentado e só valida o que vem do briefing ou das imagens da task.
- Se o QA encontrar falhas, o loop volta ao início.
