---
status: Aceito
origem: docs/requisitos/requisitos.md, seção 9.2
---

# Backoffice próprio mínimo com carga inicial por planilha

A equipe de conteúdo é interna e pequena, de 5 a 10 pessoas (D-02), e todo curso passa por revisão antes de publicar (D-03 e P-05). Decidimos por um backoffice próprio mínimo (opção C), com a carga inicial de cursos por planilha (opção D).

## Consequências

- Quatro telas mínimas: lista de cursos, formulário do curso, editor de currículo e pré-visualização com aprovação. Mais um importador da planilha `.xlsx` do modelo (atualizado em 17/12/2026 pela #136, D7.2: no lugar do CSV).
- O fluxo editorial inclui o envio para revisão e a aprovação (RF-ADM-04 e 05).
- As categorias e os públicos entram por migration (atualizado em 17/12/2026 pela #136, D1.2: no lugar do seed, que recusa os ambientes hospedados).
