# Migração independente do catálogo oficial de vestuário

Candidata isolada. Não mesclar/publicar os endereços oficiais antes da homologação do login e do frete. O catálogo trial e o Supabase não são alterados.

- GitHub Pages: catalogo/ e catalogoadm/.
- Worker: https://km-camisetas-oficial.km-prospect-ai-app.workers.dev (candidata).
- D1: km-camisetas-oficial; banco independente; schema em d1-schema.sql.
- ADMIN_EMAIL e FIREBASE_API_KEY: bindings de ambiente; login direto no Firebase, token em memória, verificação no servidor. Nunca aceitar cabeçalhos de identidade vindos diretamente do cliente.
- Credenciais de frete GEOAPIFY_API_KEY, DELIVERY_ORIGIN_POSTCODE, DELIVERY_ORIGIN_ADDRESS, DELIVERY_ORIGIN_COORDINATES, DELIVERY_RULES_CONFIRMED devem ser recuperadas/configuradas de forma segura. Sem elas, cotação fica pendente.
- Backup original preservado; somente IDs órfãos das coleções são removidos da cópia ativa. Histórico financeiro e ambiente de testes intactos. Estatísticas antigas não foram incluídas no ZIP.
- Tamanhos de vestuário validados; nova sessão após recarregar. Controle de concorrência pela revisão e pelo etag do banco.
- Tamanhos padronizados de vestuário agrupados por marca/modelo, com preço e disponibilidade por tamanho; edição em lote, remoção explícita, seleção no cartão e no detalhe. Editor de textos digitáveis para título e abas, com limite de caracteres e texto de tamanhos de vestuário. Validação de texto simples no servidor e variantes únicas. Necessária homologação real antes da publicação.

Prévia temporária da vitrine: https://km-camisetas-oficial.km-prospect-ai-app.workers.dev/preview. Não enviar pedidos fictícios pelo WhatsApp. O endereço final da vitrine continua no GitHub Pages.
