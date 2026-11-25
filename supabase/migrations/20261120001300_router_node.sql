-- ChatFlow — novo bloco "Várias palavras-chave" (uma saída por grupo de palavras).
alter type public.node_type add value if not exists 'router' after 'keyword';
