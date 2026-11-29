# Migração independente do catálogo oficial de vestuário

Candidata isolada. Não mesclar/publicar os endereços oficiais antes da homologação do login e do frete. O catálogo trial e o Supabase não são alterados.

- GitHub Pages: catalogo/ e catalogoadm/.
- Worker: https://km-camisetas-oficial.km-prospect-ai-app.workers.dev (candidata).
- D1: km-camisetas-oficial; banco independente; schema em d1-schema.sql.
- ADMIN_EMAIL e FIREBASE_API_KEY: bindings de ambiente; login direto no Firebase, token em memória, verificação no servidor. Nunca aceitar cabeçalhos de identidade vindos diretamente do cliente.
- Credenciais de frete GEOAPIFY_API_KEY, DELIVERY_ORIGIN_POSTCODE, DELIVERY_ORIGIN_ADDRESS, DELIVERY_ORIGIN_COORDINATES, DELIVERY_RULES_CONFIRMED devem ser recuperadas/configuradas de forma segura. Sem elas, cotação fica pendente.
- Backup original preservado; somente IDs órfãos das coleções são removidos da cópia ativa. Histórico financeiro e ambiente de testes intactos. Estatísticas antigas não foram incluídas no ZIP.
- Tamanhos de vestuário validados; nova sessão após recarregar. Controle de concorrência pela revisão e pelo etag do banco.
- Candidata não inclui o editor de todos os textos ou o agrupamento de variantes em um único cartão. Esses itens não devem ser anunciados como concluídos.
