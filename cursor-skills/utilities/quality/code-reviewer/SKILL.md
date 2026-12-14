---
name: code-reviewer
description: Revisão de código alinhada aos padrões da agência. Use ao revisar PRs, sugerir melhorias ou validar implementações.
---

# Revisor de código (agência)

## Quando usar

- Revisar pull requests ou mudanças de código
- Sugerir melhorias de qualidade, segurança ou performance
- Validar que o código segue os padrões da agência

## Instruções

Para revisão no fluxo de entrega de uma task (antes da PR), use a skill **`code-review-task`** com as tools `runrunit_prepare_code_review` e `runrunit_record_code_review`.

1. Aplique o checklist de revisão (regras do plugin): lógica, segurança, performance, acessibilidade, testes, padrões.
2. Cite trechos específicos ao dar feedback e sugira alterações concretas quando possível.
3. Priorize issues que afetem segurança ou comportamento incorreto.
4. Mantenha o tom construtivo e alinhado aos padrões definidos nas rules do plugin.
