-- Estrutura do banco PostgreSQL do vera.finance — versão 1.
-- Roda sozinha na primeira conexão (src/config/bancoPostgres.js). Tudo aqui é idempotente
-- (IF NOT EXISTS): pode rodar de novo sem estragar nada. Mudança de estrutura = nova versão
-- no fim do arquivo, também idempotente, e o número novo em esquema_versao.

create table if not exists esquema_versao (
  versao integer primary key,
  aplicado_em timestamptz not null default now()
);

-- Uma linha por pessoa. O perfil fica inteiro em jsonb, como era no Firebase.
create table if not exists usuarios (
  uid text primary key,
  perfil jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Itens das coleções de cada pessoa (categorias, lancamentos, lista, metas, notas, fixos).
-- Uma tabela só, com a coluna colecao, porque todas têm o mesmo formato e são sempre lidas por
-- (pessoa, coleção): coleção nova não exige mudar o banco. O "on delete cascade" garante que
-- apagar a pessoa apaga tudo dela.
create table if not exists itens_usuario (
  usuario_id text not null references usuarios (uid) on delete cascade,
  colecao text not null,
  id text not null,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (usuario_id, colecao, id)
);

create table if not exists contas (
  chave text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists credenciais (
  chave text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists familias (
  id text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists mercados (
  id text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists regioes (
  chave text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists interessados (
  id text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists exclusoes (
  uid text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Base anônima de preços. As colunas geradas copiam campos do jsonb para consultas e índices
-- futuros (por produto, código de barras, mercado e data) sem mudar o formato gravado.
create table if not exists precos (
  id text primary key,
  dados jsonb not null,
  produto_key text generated always as (dados ->> 'produtoKey') stored,
  ean text generated always as (nullif(dados ->> 'ean', '')) stored,
  mercado_id text generated always as (dados ->> 'mercadoId') stored,
  data text generated always as (dados ->> 'data') stored,
  origem text generated always as (dados ->> 'origem') stored,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists precos_produto_key_idx on precos (produto_key);
create index if not exists precos_ean_idx on precos (ean) where ean is not null;
create index if not exists precos_mercado_data_idx on precos (mercado_id, data);
create index if not exists precos_origem_idx on precos (origem);

-- Reserva: qualquer caminho que não tenha tabela própria cai aqui, inteiro em jsonb,
-- para nenhum dado se perder. Caminhos de pessoa (usuarios/<uid>/...) também são apagados
-- junto com ela.
create table if not exists documentos (
  caminho text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

insert into esquema_versao (versao) values (1) on conflict (versao) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Versão 2: cada gravação numa ida só ao banco, e preços consultados pelo índice.
--
-- Antes, gravar era BEGIN → trava → (ler a linha) → garantir a pessoa → INSERT → COMMIT: cinco
-- idas e voltas, ~0,65 s com o banco a 130 ms. Agora o bancoPostgres.js manda tudo numa chamada
-- de vera_gravar, que roda numa transação só (a da própria consulta): trava os documentos, aplica
-- cada trecho no jsonb aqui dentro (mesma regra do banco em memória) e grava. As garantias são as
-- de antes: tudo ou nada, e duas escritas no mesmo documento nunca se perdem.

-- Colunas da chave de cada tabela (null: tabela desconhecida, recusada).
create or replace function vera_chaves(tabela text) returns text[]
language sql immutable as $$
  select case tabela
    when 'usuarios' then array['uid']
    when 'itens_usuario' then array['usuario_id', 'colecao', 'id']
    when 'contas' then array['chave']
    when 'credenciais' then array['chave']
    when 'regioes' then array['chave']
    when 'familias' then array['id']
    when 'mercados' then array['id']
    when 'precos' then array['id']
    when 'interessados' then array['id']
    when 'exclusoes' then array['uid']
    when 'documentos' then array['caminho']
  end
$$;

-- Grava "valor" no trecho "sub" de um documento, como o banco em memória (e o Firebase): cria os
-- objetos do meio, troca o que não for objeto por um objeto, apaga quando o valor é null e tira
-- os objetos e listas que ficam vazios no caminho. O valor já chega podado do JavaScript.
-- Numa lista, só um índice (0, 1, 2...) é posição: apagar fecha o buraco e um índice além do fim
-- vai para o fim, como a lista podada do JavaScript; outro nome não muda a lista.
create or replace function vera_definir(atual jsonb, sub text[], valor jsonb) returns jsonb
language plpgsql immutable as $$
declare
  parte text := sub[1];
  resto text[] := sub[2:];
  no jsonb := atual;
  filho jsonb;
  indice integer;
begin
  if coalesce(array_length(sub, 1), 0) = 0 then
    return valor;
  end if;
  if no is null or jsonb_typeof(no) not in ('object', 'array') then
    no := '{}'::jsonb;
  end if;
  if jsonb_typeof(no) = 'array' then
    if parte !~ '^(0|[1-9][0-9]{0,8})$' then
      return no;
    end if;
    indice := parte::integer;
    filho := case
      when coalesce(array_length(resto, 1), 0) = 0 then valor
      else vera_definir(no -> indice, resto, valor)
    end;
    if filho is null then
      no := no - indice;
    elsif indice < jsonb_array_length(no) then
      no := jsonb_set(no, array[parte], filho);
    else
      no := no || jsonb_build_array(filho);
    end if;
  else
    filho := case
      when coalesce(array_length(resto, 1), 0) = 0 then valor
      else vera_definir(no -> parte, resto, valor)
    end;
    if filho is null then
      no := no - parte;
    else
      no := no || jsonb_build_object(parte, filho);
    end if;
  end if;
  if no = '{}'::jsonb or no = '[]'::jsonb then
    return null;
  end if;
  return no;
end $$;

-- Aplica em ordem uma lista de [trecho, valor] num documento. null: o documento fica vazio.
create or replace function vera_aplicar_ops(base jsonb, ops jsonb) returns jsonb
language plpgsql immutable as $$
declare
  novo jsonb := nullif(base, 'null'::jsonb);
  op jsonb;
begin
  for op in select value from jsonb_array_elements(ops) loop
    novo := vera_definir(
      novo,
      array(select jsonb_array_elements_text(op -> 0)),
      nullif(op -> 1, 'null'::jsonb)
    );
  end loop;
  return novo;
end $$;

-- Limpa um galho acima das linhas: uma tabela da raiz, uma coleção de uma pessoa, uma pessoa
-- (o "on delete cascade" leva os itens), todas as pessoas ou a reserva inteira.
create or replace function vera_remover_galho(galho jsonb) returns void
language plpgsql as $$
declare
  nivel text := galho ->> 'nivel';
  tabela text := galho ->> 'tabela';
  prefixo text := 'usuarios/' || coalesce(galho ->> 'uid', '') || '/';
begin
  if nivel = 'tabela' then
    if vera_chaves(tabela) is null or tabela in ('usuarios', 'itens_usuario', 'documentos') then
      raise exception 'Tabela desconhecida: %', tabela;
    end if;
    execute format('delete from %I', tabela);
  elsif nivel = 'colecaoDoUsuario' then
    delete from itens_usuario
    where usuario_id = galho ->> 'uid' and colecao = galho ->> 'colecao';
  elsif nivel = 'usuario' then
    delete from usuarios where uid = galho ->> 'uid';
    delete from documentos where left(caminho, length(prefixo)) = prefixo;
  elsif nivel = 'usuarios' then
    delete from usuarios;
    delete from documentos where left(caminho, 9) = 'usuarios/';
  elsif nivel = 'documentos' then
    delete from documentos;
  else
    raise exception 'Galho desconhecido: %', nivel;
  end if;
end $$;

-- A gravação inteira. "travas": chaves de pg_advisory_xact_lock de cada documento escrito, já em
-- ordem crescente (duas gravações com documentos em comum não se travam). "lotes", em ordem:
--   {"galho": {...}}                       limpa um galho (vera_remover_galho);
--   {"tabela": t, "docs": [{"chaves": [...], "ler": bool, "ops": [[trecho, valor], ...]}]}
-- "ler" diz que a primeira operação é num trecho do documento e precisa do valor atual. A trava
-- vem antes da leitura: cada comando daqui de dentro vê o que as outras gravações já gravaram.
create or replace function vera_gravar(travas bigint[], lotes jsonb) returns void
language plpgsql as $$
declare
  trava bigint;
  lote jsonb;
  tabela text;
  coluna text;
  chaves text[];
  lista text;
  daLinha text;
  juncao text;
  novos text;
  resultado jsonb;
begin
  foreach trava in array coalesce(travas, '{}'::bigint[]) loop
    perform pg_advisory_xact_lock(trava);
  end loop;
  for lote in select value from jsonb_array_elements(lotes) loop
    if lote ? 'galho' then
      perform vera_remover_galho(lote -> 'galho');
      continue;
    end if;
    tabela := lote ->> 'tabela';
    chaves := vera_chaves(tabela);
    if chaves is null then
      raise exception 'Tabela desconhecida: %', tabela;
    end if;
    coluna := case when tabela = 'usuarios' then 'perfil' else 'dados' end;
    select string_agg(format('%I', c), ', ' order by n),
           string_agg(format('r -> ''c'' ->> %s', n - 1), ', ' order by n),
           string_agg(format('t.%I = x.doc -> ''chaves'' ->> %s', c, n - 1), ' and ' order by n)
      into lista, daLinha, juncao
      from unnest(chaves) with ordinality as u(c, n);
    -- Gravação inteira (uma operação, sem trecho): o valor é o que veio, sem passar pela função.
    novos := 'case when jsonb_array_length(x.doc -> ''ops'') = 1
                    and jsonb_array_length(x.doc -> ''ops'' -> 0 -> 0) = 0
               then nullif(x.doc -> ''ops'' -> 0 -> 1, ''null''::jsonb)
               else vera_aplicar_ops(%s, x.doc -> ''ops'') end';
    if jsonb_path_exists(lote, '$.docs[*] ? (@.ler == true)') then
      execute format(
        'select coalesce(jsonb_agg(jsonb_build_object(''c'', x.doc -> ''chaves'', ''v'', '
          || format(novos, 'case when (x.doc ->> ''ler'')::boolean then t.%I end')
          || ') order by x.n), ''[]'') from jsonb_array_elements($1) with ordinality as x(doc, n) '
          || 'left join %I t on %s',
        coluna, tabela, juncao
      ) into resultado using lote -> 'docs';
    else
      execute 'select coalesce(jsonb_agg(jsonb_build_object(''c'', x.doc -> ''chaves'', ''v'', '
          || format(novos, 'null')
          || ') order by x.n), ''[]'') from jsonb_array_elements($1) with ordinality as x(doc, n)'
        into resultado using lote -> 'docs';
    end if;

    -- Documentos que ficaram vazios saem (o perfil vazio vira null na linha da pessoa).
    if tabela = 'usuarios' then
      update usuarios set perfil = null, atualizado_em = now()
      where uid in (
        select r -> 'c' ->> 0 from jsonb_array_elements(resultado) r where r -> 'v' = 'null'
      );
    else
      execute format(
        'delete from %I where (%s) in (select %s from jsonb_array_elements($1) r '
          || 'where r -> ''v'' = ''null'')',
        tabela, lista, daLinha
      ) using resultado;
    end if;
    -- O item precisa da pessoa existindo (chave estrangeira).
    if tabela = 'itens_usuario' then
      insert into usuarios (uid)
      select distinct r -> 'c' ->> 0 from jsonb_array_elements(resultado) r
      where r -> 'v' <> 'null'
      order by 1
      on conflict (uid) do nothing;
    end if;
    execute format(
      'insert into %I (%s, %I) select %s, r -> ''v'' from jsonb_array_elements($1) r '
        || 'where r -> ''v'' <> ''null'' '
        || 'on conflict (%s) do update set %I = excluded.%I, atualizado_em = now()',
      tabela, lista, coluna, daLinha, lista, coluna, coluna
    ) using resultado;
  end loop;
end $$;

-- A dica de preço do painel e do sino (bancoPostgres.js, precosDaDica) lê só o mercado de sempre
-- e os preços recentes dos produtos dele nos mercados do raio, pelo índice precos_mercado_data_idx
-- da versão 1. Os convites de família (familiasComConvite) saem por este índice, sem ler todas as
-- famílias.
create index if not exists familias_convites_idx on familias using gin ((dados -> 'convitesEmails'));

insert into esquema_versao (versao) values (2) on conflict (versao) do nothing;
