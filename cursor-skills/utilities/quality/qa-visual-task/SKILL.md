---
name: qa-visual-task
description: QA visual conduzido pelo agente do Cursor, depois da PR aberta. Compara o preview com o briefing e imagens da task, documenta cada validação e publica o relatório na PR.
---

# QA Visual de Task

## Quando usar

- A PR já foi aberta e existe uma URL de preview.
- A task tem briefing, descrição ou anexos de imagem que servem de referência.

## Pré-requisitos

- Estar na branch `task_<número>`.
- Ter a `preview_url` e a `pull_request_url`.
- O Playwright MCP ou outro MCP de browser disponível no ambiente do agente.

## Fluxo

1. **Preparar** com `runrunit_qa_prepare`:
   - Envia `project_root`, `preview_url` e `pull_request_url`.
   - O MCP baixa as imagens anexadas da task e devolve o briefing.

2. **Montar o plano** com `runrunit_qa_plan`:
   - Cada item do `checklist` precisa de `id`, `criterio`, `tipo` (`visual`, `conteudo`, `funcional`) e `origem` (`briefing` ou `imagem`).
   - Itens sem origem são rejeitados para evitar validações fora do escopo.
   - O `roteiro` define a ordem: cada `passo` tem `url_ou_acao` e `item_ids`.

3. **Aprovar o plano**:
   - A resposta é `awaiting_approval`. Confirme com `approved: true` antes de executar.

4. **Executar e registrar** cada validação com `runrunit_qa_record_step`:
   - Para cada `item_id`, envie `status` (`ok`, `falha`, `bloqueado`), `resumo`, `esperado`, `encontrado`, `categoria`, `severidade` e `prints`.
   - Falhas visuais exigem pelo menos um print.
   - Use viewports 425px, 768px e 1440px para itens de UI.

5. **Publicar** com `runrunit_qa_publish`:
   - Quando todos os itens estiverem registrados, a `next_tool` aponta para `runrunit_qa_publish`.
   - Aprovação gera o comentário na PR e o relatório em uma branch `qa/task_<número>`.

## Categorias de falha

- `elemento_ausente`
- `cor`
- `espacamento`
- `posicionamento`
- `tipografia`
- `conteudo`
- `funcional`

## Quando houver falhas

- A `next_tool` aponta de volta para `runrunit_prepare_code_review`.
- Corrija o código, reabra o fluxo de code review e, quando aprovado, refaça o QA.
