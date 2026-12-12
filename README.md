# Projeto Asafe

Aplicação para organizar escalas e repertórios de uma banda/ministério de louvor, consultar o catálogo musical e acompanhar participação, preferências e títulos dos integrantes.

## Executar localmente

Não há instalação de dependências nem compilação. Na raiz do projeto:

```sh
python3 -m http.server 5502 --bind 127.0.0.1
```

Acesse <http://localhost:5502>. Também é possível usar o Live Server do VS Code, configurado na porta 5502. Use um servidor HTTP: abrir `index.html` via `file://` pode impedir o carregamento dos JSONs por `fetch`.

A aplicação pode ser hospedada em um servidor estático que preserve os caminhos relativos. As imagens e links do YouTube precisam de internet; a cópia para a área de transferência depende das permissões do navegador e de contexto seguro (HTTPS ou localhost).

## Arquitetura atual

HTML, CSS e JavaScript puro, executados no navegador. Não há backend, banco de dados, autenticação, framework, gerenciador de pacotes ou processo de build. A interface tem cinco destinos na mesma página, disponíveis na navegação inferior e no menu lateral.

```text
index.html + index.css + mobile-ui.css
        |
      app.js + mobile-ui.js <-- fetch -- musicas.json
        |                historico.json
        |                integrantes/integrantes.json
        v
Normalização -> estado em memória -> regras e estatísticas -> DOM
        |
        +-- localStorage: preferências, filtros e rascunhos
```

| Caminho | Responsabilidade |
| --- | --- |
| `index.html` | Estrutura, navegação desktop/mobile e pontos de montagem das telas |
| `app.js` | Inicialização, estado, regras de negócio, consultas e renderização |
| `index.css` | Estilos base e componentes de estatísticas/análises |
| `mobile-ui.css` | Hierarquia mobile-first, cards de músicas, navegação, montagem e detalhes; carregado após os estilos base |
| `mobile-ui.js` | Componentes de música, detalhes, resultados da busca, reordenação e navegação da banda |
| `analytics.js` | Saúde do repertório na Agenda, nas sugestões e na revisão. Análise por período e linha do tempo do Histórico |
| `scale-export.js` | Cópia da escala e do rascunho como imagem PNG ou texto |
| `musicas.json` | Catálogo musical compartilhado |
| `historico.json` | Eventos realizados e escalas futuras |
| `integrantes/integrantes.json` | Cadastro e habilidades dos integrantes; `ativo: false` desativa alguém do grupo e remove sua participação dos cálculos e telas |
| `artistas/` | Fotos dos artistas e imagem padrão |
| `integrantes/` | Fotos dos integrantes e imagem padrão |
| `docs/curadoria-musical.md` | Anotações humanas de curadoria, fora da execução |
| `.vscode/settings.json` | Porta do Live Server |
| `tests/repertoire.test.cjs` | Regressão das regras, persistência, reordenação e referências dos dados |

### Inicialização e estado

`DOMContentLoaded` chama `init()`, que carrega os três JSONs em paralelo com `Promise.all`. `normalizeSongs()` transforma categorias em arrays e prepara caminhos de imagens; `normalizeHistory()` converte datas e normaliza listas. Depois são calculadas categorias e popularidade, conectados os eventos e renderizadas as telas.

Os dados ficam nas variáveis globais `integrantes`, `musicas`, `historico` e `categorias`. `popularityCache` guarda a classificação calculada na inicialização. O objeto `state` concentra preferências e rascunhos; suas chaves de armazenamento usam o prefixo `asafe:v2:`.

As funções de renderização criam elementos com APIs do DOM e templates HTML. `escapeHTML()` e `escapeAttr()` são os helpers de escape disponíveis para valores interpolados. `app.js` mantém o domínio, o carregamento e a composição das telas; `mobile-ui.js` concentra os componentes da nova experiência. Os scripts ainda compartilham estado global e são carregados nessa ordem, sem módulos ES ou compilação. O objeto `ui` guarda apenas o estado transitório da interface (modo de montagem, etapa, filtros abertos e detalhes).

### Telas e fluxos

O **Histórico** abre com os indicadores mensais de segurança, familiaridade, desafio e renovação. Os filtros são período e participante. Na primeira visita, o período é de 90 dias. O navegador guarda a última escolha em `asafe:v2:history-period`, inclusive a opção **Todo o histórico**.

Cada culto com dados para o indicador tem o mesmo peso na média. Os badges comparam o último mês com cultos à média do período selecionado. A seta verde indica aumento, a vermelha indica queda e a horizontal indica estabilidade, em pontos percentuais. Meses sem cultos aparecem como lacunas e indicadores sem registro aparecem com um traço.

- **Renovação** combina a posição da música no catálogo por frequência histórica (75%) e o tempo desde a última execução (25%). O tempo começa a pontuar depois do intervalo de 56 dias e atinge o máximo aos 180 dias. Uma estreia recebe 100%. O indicador individual usa apenas os cultos em que a pessoa foi header e compara as músicas com o histórico da banda.
- **Desafio** mede a dificuldade cadastrada das músicas. Os níveis fácil, médio e difícil valem 20%, 60% e 100%. Por faixa, a média dos níveis vale 60% e o maior nível vale 40%. Na leitura individual, entram os instrumentos cadastrados para a pessoa. O histórico registra participação e os instrumentos cadastrados indicam as funções possíveis naquele culto.
- **Familiaridade** considera quantas pessoas da escala já tocaram as músicas e com que frequência. No histórico individual entram as participações anteriores daquela pessoa.
- **Segurança** combina familiaridade, adequação entre os níveis da escala e os exigidos pelas músicas, e dificuldade geral. A indisponibilidade na data do culto reduz a nota.

Em **Integrantes**, cada uma das quatro fotos corresponde ao maior percentual individual daquele indicador no mês exibido. Uma pessoa pode liderar mais de um indicador. Em caso de empate no percentual exibido, tem prioridade quem participou de mais cultos naquele mês, seguido pela ordem alfabética. Tocar na foto filtra o histórico pelo integrante.

Em **Histórico**, a espera média de cada música conta os dias entre a liberação (57º dia após a execução anterior) e o culto em que voltou ao repertório. A amostra inclui retornos ocorridos no período filtrado, inclusive quando a execução anterior foi antes desse período. Estreias e ciclos ainda em aberto ficam fora da média. Uma execução antecipada reinicia o intervalo.

As oportunidades contam cultos realizados com repertório registrado em que a música já havia liberado após uma execução conhecida e o integrante era header. Cada header recebe crédito pelo repertório do culto. A lista mostra pares com pelo menos duas escolhas elegíveis no período e apresenta escolhas sobre oportunidades, inclusive quando o header escolheu outras músicas. Essa disponibilidade é reconstruída pelo intervalo entre cultos, usando a data do culto como referência para a escolha. A linha do tempo começa com os três cultos mais recentes do filtro, com as capas do repertório e as fotos da escala ativa. **Ver cultos anteriores** carrega mais três por vez.

Em **Próximo**, na **Agenda** e no **Montador**, as bolinhas nas fotos indicam a afinidade média dos integrantes com o repertório. A bolinha no canto superior da capa indica a sinergia média da faixa com as demais, combinando execuções em conjunto e categorias em comum. As duas usam a mesma escala de cores. Vermelho até 30%, amarelo de 31% a 60% e verde acima de 60%. No montador, os indicadores acompanham o rascunho em **Selecionadas** e o repertório de cada opção em **Sugestões**.

- **Próximo:** data, análise compacta em quatro indicadores, faixa visual de até oito integrantes, repertório na ordem e ações de cópia/montagem.
- **Agenda:** cultos futuros com capa ampla, data, métricas e preview da equipe. A thumbnail combina execuções recentes e afinidade da escala. Ao expandir, aparecem as músicas com a sinergia na capa e a ação para abrir o rascunho.
- **Músicas:** catálogo independente do montador, com busca contínua, filtros recolhíveis e disponibilidade. A busca atualiza somente os resultados para preservar foco e digitação.
- **Banda:** reúne Wrapped, Afinidades e Títulos. Afinidades mostra todas as músicas em cards de duas colunas, ordenadas pela conexão média da equipe, com filtros por nível e exportação textual.

A montagem começa em um culto e oferece **Selecionadas**, **Adicionar** e **Sugestões**. O contexto da data acompanha a rolagem, e uma barra inferior com a contagem substitui a navegação mobile. É possível adicionar, remover, reordenar, aplicar uma sugestão e copiar o rascunho. Qualquer culto futuro pode ter um rascunho, inclusive o próximo e os que já possuem músicas. Se ainda não há rascunho salvo, ele começa com as músicas cadastradas no evento; o histórico original não é alterado.

Os cards de músicas separam identificação e contexto, com capa ampla na proporção 16:10 e mini badges. A capa/título abre os detalhes; o botão **Ouvir** existe somente no detalhamento. Os detalhes usam diálogo nativo em tela cheia no mobile, com disponibilidade contextual, categorias antes da intensidade, histórico e afinidade agrupada por fotos.

Os filtros usam as chaves `asafe:v2:`. A renumeração de dezembro de 2026 migra os rascunhos de `asafe:v2:builder-drafts` para `asafe:v3:builder-drafts`, preservando a ordem das faixas mantidas. Valores antigos de tela `wrapped`/`titulos` são encaminhados para a aba correspondente em Banda.

## Modelo de dados

Os relacionamentos usam IDs numéricos. Em caso de renumeração, atualize o catálogo, as referências de `historico.json` e os rascunhos salvos no navegador.

### Músicas (`musicas.json`)

Array de objetos com:

- `id`: identificador numérico único.
- `titulo` e `artista`: nomes exibidos.
- `referLink`: ID do vídeo no YouTube, não a URL completa.
- `categorias`: texto separado por ponto e vírgula; a normalização também aceita vírgulas ou array.
- `versiculos`: campo de texto disponível no cadastro.
- `level`: dificuldade por instrumento, com `easy`, `medium`, `hard` ou vazio.
- `intensidade`: `"baixa"`, `"media"`, `"alta"` ou `null` (não informada). Intensidade musical é independente da dificuldade técnica; não é inferida automaticamente.

O código também reconhece `banned: true` ou `ban: true`, mas o catálogo auditado não contém esses campos. As notas de curadoria não são importadas automaticamente.

### Informar intensidade

Edite o campo `intensidade` no objeto da música em `musicas.json`. Por exemplo, use `"intensidade": "media"` para Média. Os valores canônicos são `baixa`, `media` e `alta`; a leitura também normaliza maiúsculas e acentos. Campo ausente, vazio ou inválido é tratado como não informado. As músicas receberam `null` inicialmente, sem classificação automática.

Depois de salvar e recarregar a página, a intensidade aparece nos badges, na escala visual dos detalhes e no filtro da biblioteca. Não há edição de intensidade pela interface nem sobreposição no armazenamento do navegador. O filtro de intensidade preserva a ordenação do ciclo das músicas.

### Insights por integrante

A ficha da música compara **Tocaram** e **Escolheram**, usando apenas eventos anteriores a hoje em que a música está presente:

- Participação: integrante listado em `integrantes`.
- Escolha: integrante listado em `header`, mesmo quando não está na lista de participantes.
- Cada integrante conta no máximo uma vez por evento em cada métrica; IDs desconhecidos são ignorados.
- Rankings mostram até três integrantes em cada direção; os menores valores consideram apenas registros positivos. Quem tem zero fica em **Nunca tocaram/escolheram**.
- Empates são ordenados por nome, com acesso à lista completa. Se todos têm a mesma contagem, isso é indicado em vez de criar um grupo artificial de menos participações.
- Sem eventos passados, a ficha apresenta um estado vazio, sem ranking ou preferências presumidas.

As contagens dependem do preenchimento do histórico, não indicam oportunidade de participação ou preferência pessoal.

### Integrantes (`integrantes/integrantes.json`)

Array de objetos com `id`, `nome`, `icon`, `ativo` e `function`. `ativo: false` desativa o integrante: ele deixa de existir para afinidades, históricos, rankings, sugestões e escalas visuais, embora seus IDs permaneçam preservados no histórico. O campo `function` associa instrumentos a níveis técnicos; não confundir capacidades com o instrumento efetivamente tocado em cada evento.

### Eventos (`historico.json`)

Array de objetos com:

- `data`: formato `DD/MM/AAAA`.
- `integrantes`: IDs dos participantes.
- `musicas`: IDs das músicas; array vazio representa repertório ainda não definido.
- `header` e `minister`: IDs dos responsáveis nos respectivos papéis.
- `faltas`: presente em alguns registros, sem tratamento específico na aplicação atual.

O mesmo arquivo guarda passado e futuro. A aplicação separa os eventos pela data local do navegador, sem um campo explícito de conclusão. O Wrapped considera eventos anteriores a hoje e com músicas cadastradas.

Na auditoria de 23/11/2026 havia 80 músicas, 17 integrantes e 97 eventos, entre 02/02/2025 e 29/11/2026. Não foram encontrados IDs duplicados nos cadastros nem referências inexistentes em `musicas`, `integrantes`, `header` e `minister` dos eventos. Esses números são um retrato da auditoria, não limites do sistema.

## Persistência e manutenção dos dados

Os JSONs são a fonte compartilhada. Para cadastrar músicas, integrantes ou escalas, edite os respectivos arquivos e publique a versão atualizada no servidor estático.

O navegador salva apenas preferências e rascunhos no `localStorage`. Montar, limpar ou copiar um repertório não escreve em `historico.json`. Os rascunhos não são sincronizados entre dispositivos e podem ser perdidos ao limpar o armazenamento do navegador.

**Copiar Escala** e **Copiar rascunho** geram um PNG com as capas, as categorias das músicas, as fotos da escala e os indicadores do repertório exibido. A exportação usa as imagens locais dos artistas quando o YouTube bloqueia o acesso à capa. Se a área de transferência rejeitar a imagem, a cópia em texto inclui as categorias e os links do YouTube. Se a cópia automática falhar, o texto fica selecionado para cópia manual.

Antes de atualizar os dados:

1. Verifique JSON válido e IDs únicos.
2. Confira se cada ID referenciado existe no cadastro correspondente.
3. Use datas válidas em `DD/MM/AAAA` e listas de IDs numéricos.
4. Preserve fotos e caminhos esperados por `memberImg()` e pelo campo normalizado `_artistImage`, incluindo imagens padrão.
5. Confira as telas e o console após recarregar a aplicação.

## Ordenação da biblioteca e ciclo de liberação

Na aba **Músicas**, inclusive após aplicar busca/filtros:

1. **Disponíveis:** menor número de execuções primeiro (inéditas ficam no início).
2. **Bloqueadas pelo intervalo:** última execução mais antiga primeiro.
3. **Agendadas:** próximo agendamento mais próximo primeiro, incluindo hoje.
4. **Banidas permanentemente:** ao final, sem promessa de liberação.

Empates usam título e ID. Uma música recente que também está agendada pertence ao grupo Agendadas, conforme a prioridade de status existente. A montagem de repertório mantém a ordenação contextual por afinidade de categorias.

Dentro de cada grupo, a afinidade média dos integrantes desempata as músicas, da menor para a maior, para evitar que as mesmas escolhas permaneçam sempre no topo.

Cards bloqueados e agendados exibem **Libera em X dias**. A regra existente bloqueia até o 56º dia inclusive, portanto a liberação é no 57º dia após a execução. Para agendadas, a espera até o culto também entra na contagem; se houver várias reservas, a data de liberação considera a última delas. O badge usa dias de calendário e informa a data completa na descrição acessível. Trata-se de uma previsão baseada no histórico e nos agendamentos cadastrados; alterações nas escalas alteram essa previsão. As regras são recalculadas ao carregar a aplicação.

## Regras de repertório

- **Intervalo:** `COOLDOWN_DAYS = 56`; uma música tocada até 56 dias antes da data de referência é considerada recente.
- **Agendamento:** músicas programadas para outro culto futuro são identificadas como agendadas.
- **Banimento:** flags `banned`/`ban` excluem músicas das sugestões. A inclusão manual permite músicas indisponíveis com alerta, inclusive banidas; não é um bloqueio absoluto.
- **Categorias:** em qualquer trio do rascunho, pelo menos duas músicas devem compartilhar alguma categoria. A inclusão que viola a regra é recusada.
- **Popularidade:** ranking de execuções passadas, com desempate por título; `índice / total <= 0,15` define clássicas, até `0,6` comuns, e as demais raras. É posição relativa no catálogo, não um limiar fixo de execuções.
- **Análises:** segurança, familiaridade, desafio e renovação combinam dificuldade, habilidades dos participantes, exposições anteriores, popularidade e disponibilidade. São indicadores heurísticos, não medições objetivas.
- **Afinidade:** escolhas têm maior peso que participações; o peso decai continuamente até zero em 18 meses. Recorrência com escolhas dentro desse ciclo pode gerar Altíssima afinidade.
- **Sugestões:** até cinco trios distintos, nas estratégias Favoritas do Time, Fácil, Mediano, Desafiador e Renovação. A seleção considera também afinidade da escala, prioriza intensidade Alta e limita cada trio a uma música Alta.

As sugestões são calculadas localmente, sem IA ou API externa. Os principais pontos de entrada são `analyzeSet()`, `generateSuggestedPlaylists()`, `getSongStatus()`, `classifyPopularity()`, `computeWrapped()` e `computeTitleGallery()`.

## Limitações conhecidas

- A data é a chave do culto/rascunho (`cultKey()`); dois cultos no mesmo dia não são distinguidos.
- Não há validação formal de esquema de cada registro dos JSONs. O carregamento verifica o status HTTP e o formato de array; falhas exibem mensagem com opção de tentar novamente.
- Os cálculos fazem várias buscas e filtragens sobre arrays. O aumento do histórico pode exigir índices e cache por contexto.
- A data local do navegador separa passado e futuro. Os indicadores usam os cultos realizados antes da data analisada. Para repertórios futuros, a disponibilidade e o tempo desde a última execução são avaliados para a data prevista.
- O estado global e a concentração de responsabilidades dificultam manutenção isolada e testes.
- Os testes de domínio usam o executor nativo do Node.js; ainda não há configuração de integração contínua ou suíte permanente de navegador.

## Limpeza de legado

Na limpeza inicial, a entrada canônica foi consolidada em `index.html`, `app.js` e `index.css`. A implementação mobile-first acrescentou `mobile-ui.js` e `mobile-ui.css` a essa entrada.

Foram removidos `index.js`, `repertorio.css` e `tabs.css`, sem referências na entrada atual, e a implementação independente `wrapped.html`/`wrapped.js`/`wrapped.css`. Wrapped e Títulos continuam nas telas da aplicação principal; não se assume equivalência de todos os indicadores da versão antiga. O antigo endereço `wrapped.html` deixa de existir. O código removido permanece recuperável pelo histórico Git.

Também foram retiradas funções sem referências (`getOpenCultos`, `getNextScheduledAfter`, `memberFunctions`, `analysisChips`, `analysisCard`) e os estilos exclusivos dos componentes eliminados. Os dados e as regras ativas foram preservados.

O antigo `musicas_banidas.json` continha texto livre, não JSON. Suas anotações foram preservadas em [Curadoria musical](docs/curadoria-musical.md), sem convertê-las automaticamente em regras de bloqueio.

### Validação da limpeza

A sintaxe de `app.js` foi validada com `node --check`, e `git diff --check` não apontou erros. Uma comparação em Node entre a versão anterior e a versão limpa confirmou resultados idênticos para disponibilidade, popularidade, análises dos 97 eventos, sugestões dos três últimos eventos, Wrapped e títulos com os dados atuais. Os IDs e referências dos JSONs também foram conferidos. Essas verificações pontuais não constituem uma suíte permanente de testes nem cobrem todas as interações da interface.

## Interface mobile-first

A proposta visual foi implementada mantendo JavaScript puro e os dados existentes. A prioridade é ler e escolher músicas com contexto suficiente, sem comprimir título, imagem, status e ações na mesma linha.

### Convenções visuais

- Uma coluna no celular; listas da biblioteca e estatísticas passam a duas colunas a partir de 640 px.
- Navegação inferior com cinco destinos e barra lateral a partir de 980 px.
- Título da música em 16 px e artista/informações recorrentes em 14 px, com unidades relativas.
- Ações com altura mínima de 44 px, foco visível e textos explícitos.
- Detalhes ocupam a tela no celular e um diálogo central em telas maiores.
- Espaço inferior reservado para as barras fixas, incluindo a área segura do dispositivo.
- Análises, filtros e estatísticas secundárias são apresentados progressivamente.
- Badges de dificuldade resumem a média dos instrumentos: até 1,6 é Fácil; até 2,2 é Médio; acima disso é Difícil. Sem níveis cadastrados, o badge é omitido. Popularidade usa a classificação existente; zero execuções é exibido como Inédita. Esses rótulos não substituem o desafio calculado para a equipe.
- As thumbnails priorizam `maxresdefault.jpg` (wide), depois `mqdefault.jpg` e `hqdefault.jpg`, antes da foto local do artista e da imagem padrão. Resoluções indisponíveis que retornam placeholders pequenos também acionam fallback. Imagens do YouTube recebem zoom central de 1,12; variantes 4:3 recebem 1,38 para recortar tarjas embutidas. As fotos locais não recebem esse zoom. O recorte é aplicado às capas e aos detalhes, inclusive com movimento reduzido.
- O aviso de disponibilidade mostra somente o status e, quando aplicável, os dias restantes para liberação.
- Preferência por movimento reduzido respeitada.

### Evolução técnica

Os próximos passos estruturais são separar regras de domínio em módulos testáveis, criar IDs próprios para eventos, definir uma validação de esquema dos JSONs e decidir se haverá sincronização entre dispositivos. A nova interface não depende dessas decisões nem introduz backend, autenticação ou framework.

### Validação da interface

Execute os testes de domínio sem instalar dependências:

```sh
node --test tests/repertoire.test.cjs
node --check app.js
node --check mobile-ui.js
```

A validação em Chromium automatizado cobriu larguras de 320, 375, 390, 768 e 1280 px, busca sem perda de foco, filtros, abertura/fechamento de detalhes, inclusão, sugestões, reordenação, revisão, navegação e persistência após recarga. Também foram verificados texto a 200%, categorias completas, compatibilidade com rascunhos/telas salvos na versão anterior, cópia para a área de transferência, listas vazias e falha HTTP no carregamento. As referências externas do YouTube foram bloqueadas nesses testes, exercitando o fallback local das imagens. Esse teste com viewport emulado não substitui uma conferência em aparelhos físicos.
