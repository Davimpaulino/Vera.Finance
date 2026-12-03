import { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Chip,
  HeroNumber,
  Icon,
  IconButton,
  Input,
  ListRow,
  Logo,
  Meter,
  MoneyInput,
  SegmentedControl,
  Select,
  StatCard,
  Switch
} from '../../components/ds/index.js';
import { FundoVivo } from '../../components/app/FundoVivo.jsx';
import { useUi } from '../../context/UiContext.jsx';
import { MOLAS, anim, mola } from '../../lib/mola.js';
import { cx } from '../../lib/cx.js';
import './css/catalogo.css';

// Catálogo das peças do sistema de design, para conferir o visual nos dois temas. Fica fora do
// menu, do sitemap e do Google (noindex em lib/paginas.js) e não precisa de login. O tema e o
// "Reduzir transparência" daqui valem só nesta página: o catálogo tem data-theme próprio.

const CORES = [
  ['Superfícies', ['--app', '--afundado', '--card', '--campo', '--tecla', '--vidro-solido']],
  ['Texto', ['--t1', '--t2', '--t3', '--t-reserva']],
  ['Acento', ['--acento', '--acento-hover', '--acento-vivo', '--acento-txt', '--ponto-logo']],
  ['Dados e estados', ['--dado', '--ok', '--ok-f', '--atn', '--atn-f', '--ruim', '--ruim-f']],
  [
    'Categorias',
    [
      '--cat-mercado',
      '--cat-restaurante',
      '--cat-casa',
      '--cat-transporte',
      '--cat-contas',
      '--cat-lazer',
      '--cat-saude',
      '--cat-compras',
      '--cat-guardar'
    ]
  ],
  ['Fundo vivo', ['--aur-a', '--aur-b', '--aur-c', '--aur-d']]
];

const TAMANHOS = [
  ['--fs-display', 'Display', 'Até dia 28'],
  ['--fs-title', 'Título', 'Lista de compras'],
  ['--fs-lead', 'Destaque', 'Sobram R$ 1.284,90 até o fim do ciclo'],
  ['--fs-body', 'Texto', 'O mercado perto de você está 12% mais barato nesta semana.'],
  ['--fs-meta', 'Apoio', 'Atualizado há 3 minutos'],
  ['--fs-caption', 'Legenda', 'CICLO DE 5 A 4']
];

const MOLAS_DO_CATALOGO = ['rapida', 'padrao', 'viva', 'suave', 'lenta'];

function Secao({ titulo, children, className }) {
  const id = useId();
  return (
    <section className={cx('catalogo__secao', className)} aria-labelledby={id}>
      <h2 id={id} className="catalogo__h2">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** As amostras de cor com o valor que o tema atual dá a cada token. */
function Cores({ tema }) {
  const ref = useRef(null);
  const [valores, setValores] = useState({});
  useLayoutEffect(() => {
    const estilo = getComputedStyle(ref.current);
    setValores(
      Object.fromEntries(
        CORES.flatMap(([, nomes]) => nomes).map(nome => [
          nome,
          estilo.getPropertyValue(nome).trim()
        ])
      )
    );
  }, [tema]);
  return (
    <div ref={ref} className="catalogo__cores">
      {CORES.map(([grupo, nomes]) => (
        <div key={grupo} className="catalogo__grupo">
          <h3 className="catalogo__h3">{grupo}</h3>
          <ul className="catalogo__amostras">
            {nomes.map(nome => (
              <li key={nome} className="catalogo__amostra">
                <span className="catalogo__cor" style={{ background: `var(${nome})` }} />
                <span className="catalogo__nome">{nome}</span>
                <code className="catalogo__valor">{valores[nome] || ''}</code>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Uma bolinha por mola: anda de um lado ao outro com anim() (lib/mola.js). */
function Molas() {
  const trilhos = useRef({});
  const [lado, setLado] = useState(false);
  const animar = () => {
    const destino = !lado;
    setLado(destino);
    MOLAS_DO_CATALOGO.forEach(tipo => {
      const trilho = trilhos.current[tipo];
      const bola = trilho?.firstElementChild;
      if (!bola) return;
      const fim = trilho.clientWidth - bola.offsetWidth;
      const [de, para] = destino ? [0, fim] : [fim, 0];
      const posicao = x => ({ transform: `translateX(${x}px)` });
      anim(bola, [posicao(de), posicao(para)], tipo);
    });
  };
  return (
    <div className="vera-stack vera-stack--16">
      <div className="catalogo__molas">
        {MOLAS_DO_CATALOGO.map(tipo => (
          <div key={tipo} className="catalogo__mola">
            <span className="catalogo__mola-nome">
              {tipo}{' '}
              <span className="catalogo__mola-conta">
                k {MOLAS[tipo][0]} · c {MOLAS[tipo][1]}
              </span>
            </span>
            <span
              className="catalogo__trilho"
              ref={el => {
                trilhos.current[tipo] = el;
              }}
            >
              <span className="catalogo__bola" />
            </span>
            <span className="catalogo__mola-conta">{mola(...MOLAS[tipo]).duration} ms</span>
          </div>
        ))}
      </div>
      <div>
        <Button variant="secondary" icon="repeat" onClick={animar}>
          Soltar as molas
        </Button>
      </div>
    </div>
  );
}

export default function Catalogo() {
  const ui = useUi();
  const [tema, setTema] = useState(() => ui?.theme || 'tinta');
  const [semVidro, setSemVidro] = useState(() => Boolean(ui?.semVidro));
  const [periodo, setPeriodo] = useState('mes');
  const [lembrar, setLembrar] = useState(true);
  const [avisar, setAvisar] = useState(false);
  const [raio, setRaio] = useState('5');
  const [filtro, setFiltro] = useState('mercado');

  return (
    <div data-theme={tema} className={cx('catalogo vera-vivo', semVidro && 'sem-vidro')}>
      <FundoVivo />
      <header className="catalogo__topo vera-vidro--barra">
        <Logo size="lg" />
        <span className="catalogo__marca">Catálogo de componentes</span>
        <div className="catalogo__controles">
          <SegmentedControl
            size="sm"
            options={[
              { value: 'tinta', label: 'Tinta' },
              { value: 'papel', label: 'Papel' }
            ]}
            value={tema}
            onChange={setTema}
          />
          <Switch checked={semVidro} onChange={() => setSemVidro(v => !v)}>
            Reduzir transparência
          </Switch>
        </div>
      </header>

      <main className="catalogo__corpo">
        <div className="catalogo__abertura">
          <h1 className="catalogo__h1">Base do redesenho</h1>
          <p className="catalogo__lead">
            Paleta Brasa, Inter nos textos e valores, vidro sobre o fundo vivo e molas. Tudo aqui é
            o mesmo CSS do app.
          </p>
        </div>

        <Secao titulo="Cores">
          <Card>
            <Cores tema={tema} />
          </Card>
        </Secao>

        <Secao titulo="Tipografia">
          <Card gap={14}>
            {TAMANHOS.map(([token, nome, exemplo]) => (
              <div key={token} className="catalogo__tipo">
                <span className="catalogo__tipo-nome">
                  {nome} <code>{token}</code>
                </span>
                <span className="catalogo__tipo-exemplo" style={{ fontSize: `var(${token})` }}>
                  {exemplo}
                </span>
              </div>
            ))}
            <div className="catalogo__tipo">
              <span className="catalogo__tipo-nome">Valores (algarismos tabulares)</span>
              <span className="catalogo__numeros vera-num">
                <span>R$ 1.111,11</span>
                <span>R$ 8.888,88</span>
              </span>
            </div>
            <div className="catalogo__tipo">
              <span className="catalogo__tipo-nome">Marca (Syne, só no logo)</span>
              <Logo size="xl" />
            </div>
          </Card>
        </Secao>

        <Secao titulo="Vidro">
          <div className="catalogo__vidros">
            <div className="catalogo__nivel">
              <h3 className="catalogo__h3">Barra</h3>
              <div className="vera-vidro--barra catalogo__barra">
                <IconButton icon="menu" label="Abrir menu" variant="ghost" size="sm" />
                <span className="catalogo__barra-titulo">Painel</span>
                <span className="catalogo__barra-apoio">sexta, 3 de dezembro</span>
                <IconButton icon="bell" label="Notificações" variant="ghost" size="sm" />
              </div>
            </div>
            <div className="catalogo__nivel">
              <h3 className="catalogo__h3">Card</h3>
              <Card gap={10}>
                <span className="vera-t-label">Disponível no ciclo</span>
                <HeroNumber size="sm" value="R$ 1.284" sub="dura até dia 28" />
                <p className="catalogo__apoio">
                  Texto apagado sobre o vidro, no pior ponto da aurora.
                </p>
              </Card>
            </div>
            <div className="catalogo__nivel">
              <h3 className="catalogo__h3">Campo</h3>
              <Card gap={10}>
                <label className="vera-vidro--campo catalogo__campo">
                  <Icon name="search" size={16} />
                  <input aria-label="Buscar produto" placeholder="Buscar produto" />
                </label>
                <span className="catalogo__apoio">Campo de vidro dentro de um card de vidro.</span>
              </Card>
            </div>
            <div className="catalogo__nivel">
              <h3 className="catalogo__h3">Acento</h3>
              <button type="button" className="vera-vidro--acento catalogo__acento">
                <Icon name="plus" size={18} />
                Novo gasto
              </button>
            </div>
          </div>
        </Secao>

        <Secao titulo="Botões">
          <Card gap={16}>
            <div className="catalogo__linha">
              <Button>Primário</Button>
              <Button variant="secondary">Secundário</Button>
              <Button variant="ghost">Fantasma</Button>
              <Button variant="danger" icon="trash-2">
                Apagar
              </Button>
            </div>
            <div className="catalogo__linha">
              <Button size="sm">Pequeno</Button>
              <Button size="lg" iconRight="arrow-right">
                Grande
              </Button>
              <Button loading loadingLabel="Salvando">
                Salvar
              </Button>
              <Button disabled>Desligado</Button>
            </div>
            <div className="catalogo__linha">
              <IconButton icon="plus" label="Adicionar" />
              <IconButton icon="pencil" label="Editar" variant="outline" />
              <IconButton icon="settings" label="Ajustes" variant="ghost" />
              <IconButton icon="sparkles" label="Destaque" variant="accent" />
              <Chip
                selected={filtro === 'mercado'}
                icon="shopping-basket"
                onClick={() => setFiltro('mercado')}
              >
                Mercado
              </Chip>
              <Chip selected={filtro === 'casa'} icon="house" onClick={() => setFiltro('casa')}>
                Casa
              </Chip>
            </div>
          </Card>
        </Secao>

        <Secao titulo="Campos">
          <Card gap={16}>
            <div className="catalogo__grade">
              <Input label="Nome do gasto" placeholder="Ex.: feira" hint="Aparece no extrato." />
              <Input
                label="E-mail"
                defaultValue="voce@exemplo"
                error="Falta o domínio do e-mail."
              />
              <MoneyInput label="Valor" defaultValue="84,90" />
              <Select
                label="Raio de busca"
                value={raio}
                onChange={e => setRaio(e.target.value)}
                options={[
                  { value: '2', label: '2 km' },
                  { value: '5', label: '5 km' },
                  { value: '10', label: '10 km' }
                ]}
              />
            </div>
            <Checkbox
              checked={lembrar}
              onChange={() => setLembrar(v => !v)}
              description="Lança todo mês no mesmo dia."
            >
              Gasto que se repete
            </Checkbox>
            <Switch
              checked={avisar}
              onChange={() => setAvisar(v => !v)}
              description="Um aviso quando a categoria passar de 80%."
            >
              Avisar perto do limite
            </Switch>
          </Card>
        </Secao>

        <Secao titulo="Controle segmentado">
          <Card gap={12}>
            <SegmentedControl
              options={[
                { value: 'semana', label: 'Semana' },
                { value: 'mes', label: 'Mês' },
                { value: 'ano', label: 'Ano' }
              ]}
              value={periodo}
              onChange={setPeriodo}
            />
          </Card>
        </Secao>

        <Secao titulo="Folha">
          <div
            className="vera-vidro--folha catalogo__folha"
            role="group"
            aria-labelledby="catalogo-folha"
          >
            <span className="catalogo__alca" aria-hidden="true" />
            <div className="catalogo__folha-cab">
              <h3 id="catalogo-folha" className="catalogo__folha-titulo">
                Novo gasto
              </h3>
              <IconButton icon="x" label="Fechar" variant="ghost" size="sm" />
            </div>
            <div className="vera-stack vera-stack--14">
              <MoneyInput label="Quanto foi" defaultValue="32,50" />
              <p className="catalogo__apoio">
                Folha de vidro denso: o texto apagado vira --t2 aqui dentro.
              </p>
              <Button block>Lançar</Button>
            </div>
          </div>
        </Secao>

        <Secao titulo="Avisos">
          <div className="vera-stack vera-stack--12">
            <div className="vera-vidro--folha catalogo__aviso" role="status">
              <span className="catalogo__aviso-icone">
                <Icon name="check" size={14} />
              </span>
              Gasto lançado
              <button type="button" className="catalogo__desfazer">
                Desfazer
              </button>
            </div>
            <Callout title="Limite perto do fim">
              Mercado já usou 86% do que você separou.
            </Callout>
            <Callout tone="success" title="Meta alcançada">
              A reserva chegou a R$ 2.000,00.
            </Callout>
            <Callout tone="info">Preços de 3 redes na sua região.</Callout>
            <Callout tone="accent" title="vera+">Notas ilimitadas e modo família.</Callout>
            <Callout tone="danger" title="Não deu para salvar">
              Confira a conexão e tente de novo.
            </Callout>
          </div>
        </Secao>

        <Secao titulo="Cards">
          <div className="catalogo__cards">
            <StatCard
              icon="wallet"
              label="Entrou no ciclo"
              value="R$ 5.200,00"
              delta="+4%"
              deltaTone="success"
              deltaDirection="up"
            />
            <StatCard icon="receipt-text" label="Saiu no ciclo" value="R$ 3.915,10" tone="danger" />
            <Card gap={12}>
              <Meter label="Mercado" amount="R$ 860 de R$ 1.000" value={86} tone="warning" />
              <Meter label="Transporte" amount="R$ 210 de R$ 400" value={52} />
              <div className="catalogo__linha">
                <Badge tone="success">em dia</Badge>
                <Badge tone="warning">perto do limite</Badge>
                <Badge tone="danger">passou</Badge>
                <Badge tone="data">projeção</Badge>
                <Badge tone="accent">vera+</Badge>
              </div>
            </Card>
            <Card padding="none">
              <ListRow
                icon="shopping-basket"
                title="Feira do sábado"
                meta="Mercado · hoje"
                value="R$ 84,90"
              />
              <ListRow
                icon="train-front"
                title="Recarga do cartão"
                meta="Transporte · ontem"
                value="R$ 50,00"
              />
              <ListRow
                icon="wallet"
                title="Salário"
                meta="Entrada · dia 5"
                value="+R$ 5.200,00"
                valueTone="success"
                last
              />
            </Card>
          </div>
        </Secao>

        <Secao titulo="Molas">
          <Card gap={14}>
            <p className="catalogo__apoio">
              Cada mola vira uma curva linear() do CSS. Com &quot;reduzir movimento&quot; no
              sistema, a bolinha pula direto para o fim.
            </p>
            <Molas />
          </Card>
        </Secao>
      </main>
    </div>
  );
}
