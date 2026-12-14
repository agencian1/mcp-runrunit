---
name: code-review-task
description: Revisão de código conduzida pelo agente do Cursor, integrada ao fluxo de entrega da task. Use para revisar o diff da task, registrar achados e liberar a abertura da PR.
---

# Code Review de Task

## Quando usar

- O desenvolvedor terminou as alterações e quer abrir a PR.
- A task exige validação de lógica, segurança, performance, acessibilidade ou padrões do projeto.

## Pré-requisito

- Estar na branch `task_<número>`.
- Todas as alterações devem estar commitadas.

## Fluxo

1. **Preparar a revisão** com `runrunit_prepare_code_review`:
   - Passa `project_root` e `task_id` (ou deixa o MCP inferir da branch).
   - Recebe o título/descrição da task, a lista de arquivos alterados, o diff e um checklist de categorias.

2. **Revisar o diff**:
   - Use o checklist: aderência ao briefing, lógica e bugs, segurança, performance, acessibilidade, padrões do projeto e testes.
   - Cite trechos específicos ao dar feedback.

3. **Registrar os achados** com `runrunit_record_code_review`:
   - Envie `findings` com `file`, `line`, `category`, `severity` (`bloqueante`, `importante` ou `sugestao`), `problema` e `ajuste`.
   - `bloqueante` ou `importante` reprovam a revisão e exigem correção.
   - `sugestao` não trava a PR.

4. **Se reprovado**:
   - A `next_tool` aponta para `runrunit_commit_per_file`.
   - Corrija os achados, commit e reexecute o fluxo de preparo e registro.
   - A partir da quinta rodada, escalone para o usuário.

5. **Se aprovado**:
   - A `next_tool` aponta para `runrunit_create_pr_github`.
   - A PR só pode ser aberta se a revisão aprovada corresponder ao HEAD atual.

## Exemplo de findings

```json
{
  "findings": [
    {
      "file": "src/checkout/Cart.tsx",
      "line": 42,
      "category": "seguranca",
      "severity": "importante",
      "problema": "Token do usuário é logado no console em caso de erro.",
      "ajuste": "Remova o console.log e envie apenas a mensagem de erro para o Sentry."
    }
  ]
}
```
