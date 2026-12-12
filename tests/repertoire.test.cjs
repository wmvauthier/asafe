const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function app(saved = {}) {
  const storage = new Map(Object.entries(saved));
  const context = vm.createContext({
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    document: { addEventListener() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'mobile-ui.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'analytics.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'scale-export.js'), 'utf8'), context);
  const run = code => vm.runInContext(code, context);
  run(`
    today = () => new Date(2026, 10, 23);
    musicas = normalizeSongs([
      {id: 1, titulo: 'Primeira', artista: 'Banda', categorias: 'Adoração', level: {vocal: 'easy'}},
      {id: 2, titulo: 'Segunda', artista: 'Banda', categorias: 'Adoração; Esperança', level: {}},
      {id: 3, titulo: 'Terceira', artista: 'Banda', categorias: 'Esperança', level: {}},
      {id: 4, titulo: 'Quarta', artista: 'Banda', categorias: 'Natal', level: {}}
    ]);
    historico = normalizeHistory([
      {data: '28/09/2026', musicas: [1], integrantes: [], header: [], minister: []},
      {data: '29/11/2026', musicas: [2, 1], integrantes: [], header: [], minister: []},
      {data: '06/12/2026', musicas: [], integrantes: [], header: [], minister: []}
    ]);
    popularityCache = classifyPopularity();
  `);
  return { run, storage };
}

test('Histórico abre pelos dois menus e restaura a tela salva', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const menus = [...html.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/g)];
  assert.equal(menus.length, 2);
  for (const [, menu] of menus) assert.match(menu, /data-view="repertorio"[\s\S]+data-view="historico"[\s\S]+data-view="banda"/);
  const { run, storage } = app({ 'asafe:v2:active-view': 'historico' });
  run(`
    let opened = 0;
    document.getElementById = () => ({});
    document.querySelectorAll = () => [];
    document.body = {classList: {toggle() {}}};
    renderHistorico = () => opened++;
    setView(state.activeView, {silent: true});
  `);
  assert.equal(run('opened'), 1);
  assert.equal(storage.get('asafe:v2:active-view'), 'historico');
});

test('a saúde usa as faixas da sugestão e o ciclo previsto para o dia do culto', () => {
  const { run } = app();
  run(`
    musicas[0].intensidade = musicas[2].intensidade = 'alta';
    const h = repertoireHealth(historico[1], [1,3], analyzeSet(historico[1], [1,3]));
  `);
  assert.equal(run('h.total'), 2);
  assert.equal(run('h.intensity.alta'), 2);
  assert.equal(run('h.compared'), 1);
  assert.equal(run('h.repeated.join()'), 'Primeira');
  assert.equal(run('h.released.join()'), 'Primeira');
  assert.equal(run('h.unavailable.length'), 0);
  assert.equal(run('repertoireHealth(historico[2], [], {}).total'), 0);
});

test('a afinidade do repertório considera apenas os participantes ativos da escala', () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bia'}, {id:3,nome:'Caio',ativo:false}, {id:4,nome:'Dani'}];
    historico = normalizeHistory([
      {data:'09/08/2026',musicas:[1],integrantes:[2,3],header:[2,3]},
      {data:'11/10/2026',musicas:[1],integrantes:[2,3],header:[2,3]},
      {data:'29/11/2026',musicas:[1],integrantes:[1,3],minister:[2]},
    ]);
    const culto = historico[2];
    const report = repertoireHealth(culto, culto.musicas, analyzeSet(culto, culto.musicas));
  `);
  assert.deepEqual(JSON.parse(run('JSON.stringify([...report.affinity])')), [[1,.12],[2,1]]);
  assert.equal(run('repertoireHealth(culto, []).affinity.size'), 0);
});

test('a sinergia de cada faixa combina o histórico e as categorias com as demais faixas', () => {
  const { run } = app();
  run(`
    historico = normalizeHistory([
      {data:'09/08/2026',musicas:[2,1,1]},
      {data:'29/11/2026',musicas:[1,2,3,4]},
    ]);
    const culto = historico[1];
    const report = repertoireHealth(culto, culto.musicas);
  `);
  assert.deepEqual(JSON.parse(run('JSON.stringify([...report.synergy])')), [[1,28],[2,33],[3,5],[4,0]]);
  assert.equal(run('repertoireHealth(culto,[1]).synergy.size'), 0);
});

test('a cópia pede PNG durante o clique e recorre ao texto do rascunho quando a escrita falha', async () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'},{id:2,nome:'Caio',ativo:false}];
    musicas[0].referLink = 'referencia';
    const messages = [];
    let contents = '', pngRequested = false, finishImage;
    toast = message => messages.push(message);
    renderScaleImage = () => new Promise(resolve => { finishImage = resolve; });
    globalThis.ClipboardItem = class { constructor(items) { this.items = items; } };
    globalThis.navigator = {clipboard:{
      async write([item]) {
        pngRequested = true;
        await item.items['image/png'];
        throw new Error('PNG indisponível');
      },
      async writeText(text) { contents = text; },
    }};
    const pendingCopy = copyScale({...historico[1],header:[1],integrantes:[2],musicas:[1]},true);
  `);
  assert.equal(run('pngRequested'), true);
  run('finishImage("imagem")');
  await run('pendingCopy');
  assert.match(run('contents'), /Rascunho de escala/);
  assert.match(run('contents'), /Header: Ana/);
  assert.match(run('contents'), /Renovação: [0-9]+%/);
  assert.match(run('contents'), /Primeira .*\n   Categorias · Adoração\n   https:\/\/www\.youtube\.com\/watch\?v=referencia/);
  assert.doesNotMatch(run('contents'), /Segunda|Caio/);
  assert.equal(run('messages[0]'), 'Escala copiada como texto.');
});

test('filtrar o histórico preserva a execução anterior ao período e exclui hoje e o futuro', () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bia',ativo:false}];
    historico = normalizeHistory([
      {data:'01/11/2026', musicas:[1,2], integrantes:[1,2]},
      {data:'01/09/2026', musicas:[1], integrantes:[1]},
      {data:'23/11/2026', musicas:[3], integrantes:[1]},
      {data:'24/11/2026', musicas:[3], integrantes:[1]}
    ]);
    const records = historyRecords(historico, today());
    const filtered = historySlice(records, 1, new Date(2026,10,1), today());
    const report = summarizeHistory(filtered);
  `);
  assert.equal(run('records.length'), 2);
  assert.equal(run('filtered[0].tracks.length'), 2);
  assert.equal(run('filtered[0].tracks.filter(track => track.debut).length'), 1);
  assert.equal(run('report.delays[0].mean'), 4); // 61 dias desde 01/09, menos 57 até liberar.
  assert.equal(run('filtered[0].members.length'), 1);
  assert.equal(run('report.intensity.unset'), 2);
  assert.equal(run('historySlice(records,2,null,today()).length'), 0);
  assert.equal(run('computeSongMemberInsights(2,null,new Date(2026,10,1)).eventCount'), 0);
});

test('indicadores mensais usam apenas experiência anterior e dão o mesmo peso a cada culto', () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bia'}];
    historico = normalizeHistory([
      {data:'05/04/2026', musicas:[1], integrantes:[1]},
      {data:'07/06/2026', musicas:[1], integrantes:[1,2], header:[1]},
      {data:'21/06/2026', musicas:[2,3], integrantes:[1,2], header:[2]},
      {data:'02/08/2026', musicas:[1], integrantes:[2]}
    ]);
    const records = historyRecords(historico,today());
    const report = (member, catalog=records) => historyMetricReport(catalog,
      historySlice(catalog,Number(member),new Date(2026,5,1),today()),Number(member)).months;
    const ana = report('1'), bia = report('2'), team = report('');
  `);
  assert.equal(run('ana[0].values.familiarity'), 32);
  assert.equal(run('bia[0].values.familiarity'), 0);
  assert.equal(run('team[0].values.familiarity'), 17);
  assert.ok(run('ana[0].values.renewal < bia[0].values.renewal'));
  assert.equal(run('team[1].values.safety'), null);
  assert.equal(run('team[1].count'), 0);
  assert.equal(run('JSON.stringify(report("",records.slice(0,3))[0])'), run('JSON.stringify(team[0])'));
  assert.ok(run('Object.values(team[0].values).every(n => Number.isInteger(n) && n >= 0 && n <= 100)'));
  assert.equal(run('bia[2].values.renewal'), null);
});

test('a dificuldade dos instrumentos mede desafio e a diferença técnica afeta a segurança', () => {
  const { run } = app();
  run(`
    musicas[0].level = {vocal:'hard', teclado:'medium'};
    integrantes = [{id:1,nome:'Ana',function:[{vocal:'hard'}]},
      {id:2,nome:'Bia',function:[{vocal:'easy'}]},
      {id:3,nome:'Leo',function:[{teclado:'easy'}]},
      {id:4,nome:'Rui',function:[{baixo:'hard'}]}];
    const prev = normalizeHistory([{data:'01/09/2026',musicas:[1],integrantes:[1,2,3,4]}])[0];
    historico = [prev, ...normalizeHistory([{data:'08/11/2026',musicas:[1],integrantes:[1,2,3,4]}])];
    const records = historyRecords(historico,today());
    const metrics = id => historyMetricReport(records,records.slice(-1),id).average;
  `);
  assert.equal(run('metrics(1).challenge'), 100);
  assert.equal(run('metrics(2).challenge'), 100);
  assert.equal(run('metrics(3).challenge'), 60);
  assert.equal(run('metrics(4).challenge'), null);
  assert.ok(run('metrics(1).safety > metrics(2).safety'));
  assert.equal(run('repertoireDifficulty([musicas[0]],[integrantes[0]],true).gap'), 0);
});

test('a referência das setas usa cada culto do filtro, inclusive no mês mais recente', () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bia'}];
    const records = historyRecords(normalizeHistory([
      {data:'02/08/2026',musicas:[1],integrantes:[1]},
      {data:'09/08/2026',musicas:[2],integrantes:[1]},
      {data:'16/08/2026',musicas:[3],integrantes:[1]},
      {data:'01/11/2026',musicas:[1],integrantes:[1]},
      {data:'08/11/2026',musicas:[4],integrantes:[2]}
    ]),today());
    const filtered = (start,member) => historyMetricReport(records,
      historySlice(records,Number(member),start,today()),Number(member));
    const all = filtered(null,'1'), recent = filtered(new Date(2026,9,1),'1');
  `);
  assert.equal(run('all.months.length'), 4);
  assert.equal(run('all.months[1].values.familiarity'), null);
  const latest = run('all.months[3].values.familiarity');
  assert.ok(latest > 0);
  assert.equal(run('all.average.familiarity'), Math.round(latest / 4));
  assert.equal(run('recent.average.familiarity'), latest);
  assert.equal(run('filtered(null,"2").average.familiarity'), 0);
  assert.equal(run('filtered(today(),"1").average.familiarity'), null);
});

test('o destaque de cada indicador pertence ao participante com maior percentual no mês', () => {
  const { run } = app();
  run(`
    integrantes = [{id:5,nome:'Zeca',function:[{vocal:'easy'}]},{id:1,nome:'Ana',function:[{vocal:'easy'}]},{id:2,nome:'Bia',function:[{vocal:'easy'}]},
      {id:3,nome:'Inativo',ativo:false},{id:4,nome:'Ausente'}];
    const records = historyRecords(normalizeHistory([
      {data:'03/05/2026',musicas:[1],integrantes:[5,1,3,4]},
      {data:'07/06/2026',musicas:[1],integrantes:[5,1,2,3],header:[1]},
      {data:'21/06/2026',musicas:[2],integrantes:[5,1,2,3],header:[2]}
    ]),today());
    const month = {date:new Date(2026,5,1)};
    const leaders = memberMetricLeaders(records,records,month);
    const individual = memberMetricLeaders(records,records,month,2);
  `);
  assert.equal(run('leaders.length'), 4);
  assert.equal(run('leaders.find(row => row.metric.key === "familiarity").member.id'), 1);
  assert.equal(run('leaders.find(row => row.metric.key === "renewal").member.id'), 2);
  assert.ok(run('leaders.every(row => row.member.id === 1 || row.member.id === 2)'));
  assert.ok(run('individual.length === 4 && individual.every(row => row.member.id === 2)'));
  assert.equal(run('memberMetricLeaders(records,records,month,5).find(row => row.metric.key === "renewal").value'), null);
  assert.equal(run('memberMetricLeaders(records,records,month,3).length'), 0);
  assert.equal(run('memberMetricLeaders(records,records,month,4).length'), 0);
  run(`
    const debuts = historyRecords(normalizeHistory([
      {data:'07/06/2026',musicas:[1],integrantes:[1,5]},
      {data:'21/06/2026',musicas:[2],integrantes:[5]}
    ]),today());
  `);
  assert.equal(run('memberMetricLeaders(debuts,debuts,month).find(row => row.metric.key === "familiarity").member.id'), 5);
});

test('padrões contam as oportunidades de cada header, inclusive quando ele escolhe outra música', () => {
  const {run} = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bia'}, {id:3,nome:'Leo',ativo:false}];
    const day = offset => new Date(2026,0,1+offset);
    const event = (offset, musicas, header) => ({dataObj:day(offset), musicas, header, integrantes:[1,2,3]});
    const end = day(120);
    const records = historyRecords([
      event(119,[1],[1,2,3]), event(0,[1],[1]), event(56,[2],[1]),
      event(57,[1,1],[1,1,3]), event(114,[2],[1]), event(116,[2],[2]), event(120,[1],[1])
    ], end);
    const selected = historySlice(records, 1, day(55), end);
    const report = summarizeHistory(selected);
    const pairs = historyChoicePatterns(selected, 1);
    const delay = report.delays.find(row => row.song.id === 1);
  `);
  assert.equal(run('delay.mean'), 2.5);
  assert.equal(run('delay.returns'), 2);
  assert.equal(run('pairs.length'), 1);
  assert.deepEqual(JSON.parse(run('JSON.stringify([pairs[0].member.id,pairs[0].song.id,pairs[0].hits,pairs[0].chances])')), [1,1,2,3]);
  assert.equal(run('historyChoicePatterns(historySlice(records,2,null,end),2).length'), 0);
});

test('uma execução dentro do bloqueio reinicia o ciclo sem produzir uma espera negativa', () => {
  const {run} = app();
  run(`
    const dates = [0,56,113].map(offset => new Date(2026,0,1+offset));
    const records = historyRecords(dates.map(dataObj => ({dataObj, musicas:[1]})), today());
    const waits = summarizeHistory(records).delays;
  `);
  assert.equal(run('waits[0].returns'), 1);
  assert.equal(run('waits[0].mean'), 0);
  assert.equal(run('records[1].eligible.length'), 0);
});

test('o próximo culto e cultos com repertório definido aceitam rascunhos', () => {
  const { run } = app();
  assert.equal(run('getBuilderCultos().length'), 2);
  assert.equal(run('getBuilderCultos()[0].data'), '29/11/2026');
});

test('rascunhos antigos migram uma vez, preservam a ordem e não alteram o repertório publicado', () => {
  const legacyKey = 'asafe:v2:builder-drafts';
  const currentKey = 'asafe:v3:builder-drafts';
  const legacy = '{"29/11/2026":[80,54,4,51,3],"06/12/2026":[16]}';
  const { run, storage } = app({ [legacyKey]: legacy });
  assert.equal(run('JSON.stringify(getDraft("29/11/2026", historico[1]))'), '[71,45,3]');
  assert.equal(run('JSON.stringify(getDraft("06/12/2026", historico[1]))'), '[]');
  assert.deepEqual(JSON.parse(storage.get(currentKey)), { '29/11/2026': [71,45,3], '06/12/2026': [] });
  const reloaded = app(Object.fromEntries(storage));
  assert.equal(reloaded.run('JSON.stringify(getDraft("29/11/2026"))'), '[71,45,3]');
  run('setDraft("29/11/2026", [1,3])');
  assert.equal(run('JSON.stringify(historico[1].musicas)'), '[2,1]');
  assert.deepEqual(JSON.parse(storage.get(currentKey)), { '29/11/2026': [1,3], '06/12/2026': [] });
  assert.equal(storage.get(legacyKey), legacy);
});

test('rascunho inicial copia a escala sem compartilhar seu array', () => {
  const { run } = app();
  run('const draft = getDraft("29/11/2026", historico[1]); draft.reverse();');
  assert.equal(run('JSON.stringify(historico[1].musicas)'), '[2,1]');
});

test('agendamento e intervalo de 56 dias são avaliados no contexto do culto', () => {
  const { run } = app();
  assert.equal(run('getSongStatus(2).status'), 'future');
  assert.equal(run('getSongStatus(2, historico[1]).status'), 'available');
  assert.equal(run('getSongStatus(1, {dataObj: new Date(2026,10,23)}).status'), 'future');
  run('historico[1].musicas = [2]');
  assert.equal(run('getSongStatus(1).status'), 'recent');
  assert.equal(run('getSongStatus(1, {dataObj: new Date(2026,10,24)}).status'), 'available');
});

test('filtro de disponibilidade usa o culto durante a montagem', () => {
  const { run } = app();
  run('state.libraryStatus = "available"; state.builderCult = "29/11/2026";');
  assert.equal(run('getFilteredSongs().some(s => s.id === 2)'), false);
  run('ui.building = true');
  assert.equal(run('getFilteredSongs().some(s => s.id === 2)'), true);
});

test('categorias recusam trio sem pares compatíveis e aceitam categoria em comum', () => {
  const { run } = app();
  assert.equal(run('hasDisjointCategoryTriple([1,3,4])'), true);
  assert.equal(run('hasDisjointCategoryTriple([1,2,4])'), false);
});

test('reordenação persiste a ordem, respeita limites e preserva o histórico', () => {
  const { run } = app();
  run('state.builderCult = "29/11/2026"; refreshSelection = () => {}; moveDraftSong(2,1);');
  assert.equal(run('JSON.stringify(getDraft("29/11/2026"))'), '[1,2]');
  run('moveDraftSong(2,1);');
  assert.equal(run('JSON.stringify(getDraft("29/11/2026"))'), '[1,2]');
  assert.equal(run('JSON.stringify(historico[1].musicas)'), '[2,1]');
});

test('o catálogo mantém IDs consecutivos e os JSONs mantêm referências válidas', () => {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const songs = read('musicas.json'), members = read('integrantes/integrantes.json');
  const songIds = new Set(songs.map(s => s.id)), memberIds = new Set(members.map(m => m.id));
  assert.deepEqual([...songIds].sort((a, b) => a - b), songs.map((_, index) => index + 1));
  assert.equal(memberIds.size, members.length);
  for (const event of read('historico.json')) {
    for (const key of ['musicas','integrantes','header','minister']) {
      for (const id of event[key] || []) assert((key === 'musicas' ? songIds : memberIds).has(id), `${event.data}: ${key} ${id}`);
    }
  }
});

test('biblioteca ordena disponíveis por execuções, bloqueadas por última execução e agendadas por data', () => {
  const { run } = app();
  run(`
    musicas = normalizeSongs(Array.from({length: 8}, (_, i) => ({id: i+1, titulo: 'Música '+(i+1), categorias: 'Adoração'})));
    musicas[7].banned = true;
    historico = normalizeHistory([
      {data:'01/01/2026', musicas:[1,2]},
      {data:'01/02/2026', musicas:[1]},
      {data:'01/10/2026', musicas:[4]},
      {data:'20/11/2026', musicas:[5]},
      {data:'23/11/2026', musicas:[7]},
      {data:'29/11/2026', musicas:[6]}
    ]);
  `);
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[3,2,1,4,5,7,6,8]');
  run('state.libraryStatus = "recent"');
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[4,5]');
  run('state.libraryStatus = "future"');
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[7,6]');
});

test('contador respeita a fronteira inclusiva de 56 dias e a liberação no dia seguinte', () => {
  const { run } = app();
  run('historico[1].musicas = [2]');
  assert.equal(run('getSongReleaseInfo(1).days'), 1);
  assert.equal(run('getSongReleaseInfo(3)'), null);
  run('today = () => new Date(2026,10,24)');
  assert.equal(run('getSongStatus(1).status'), 'available');
  assert.equal(run('getSongReleaseInfo(1)'), null);
});

test('agendadas contam a espera mais o intervalo e usam a última reserva para liberação', () => {
  const { run } = app();
  assert.equal(run('getSongReleaseInfo(2).days'), 63); // 6 dias até 29/11 + 57.
  assert.equal(run('getSongReleaseInfo(2, historico[1])'), null); // Livre para este culto.
  run('historico[2].musicas = [2]');
  assert.equal(run('getSongReleaseInfo(2).days'), 70);
  run('today = () => new Date(2026,11,6)');
  assert.equal(run('getSongReleaseInfo(2).days'), 57);
  run('today = () => new Date(2027,1,1)');
  assert.equal(run('getSongStatus(2).status'), 'available');
  assert.equal(run('getSongReleaseInfo(2)'), null);
});

test('banimento permanente não promete data de liberação e empates são determinísticos', () => {
  const { run } = app();
  run('musicas[3].banned = true');
  assert.equal(run('getSongReleaseInfo(4)'), null);
  run('historico = []; musicas[0].titulo = "Zebra"; musicas[1].titulo = "Alfa";');
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[2,3,1,4]');
});

test('intensidade aceita Baixa/Média/Alta sem inferir a partir da dificuldade', () => {
  const { run } = app();
  assert.equal(run('normalizeIntensity("Média")'), 'media');
  assert.equal(run('normalizeIntensity(" ALTA ")'), 'alta');
  assert.equal(run('normalizeIntensity("baixa")'), 'baixa');
  assert.equal(run('normalizeIntensity("forte")'), null);
  assert.equal(run('musicas[0].intensidade'), null);
  assert.equal(run('normalizeSongs([{id: 9, intensidade: "Média"}])[0].intensidade'), 'media');
});

test('filtro de intensidade preserva a ordenação por ciclo e permite não informadas', () => {
  const { run } = app();
  run('musicas[0].intensidade = "alta"; musicas[2].intensidade = "alta"; state.libraryIntensity = "alta";');
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[3,1]');
  run('state.libraryIntensity = "unset"');
  assert.equal(run('JSON.stringify(getFilteredSongs().map(s=>s.id))'), '[4,2]');
});

test('insights contam participação e escolha separadamente, sem duplicar IDs ou incluir cultos futuros', () => {
  const { run } = app();
  run(`
    integrantes = [{id:1,nome:'Ana'}, {id:2,nome:'Bruno'}, {id:3,nome:'Clara'}, {id:4,nome:'Davi'}];
    historico = normalizeHistory([
      {data:'01/09/2026', musicas:[1,1], integrantes:[1,1,2,99], header:[2,2,3,99]},
      {data:'01/10/2026', musicas:[1], integrantes:[1], header:[3]},
      {data:'02/10/2026', musicas:[2], integrantes:[4], header:[4]},
      {data:'23/11/2026', musicas:[1], integrantes:[4], header:[4]},
      {data:'29/11/2026', musicas:[1], integrantes:[4], header:[4]}
    ]);
  `);
  assert.equal(run('computeSongMemberInsights(1).eventCount'), 2);
  assert.equal(run('JSON.stringify(computeSongMemberInsights(1).members.map(x=>[x.member.id,x.played,x.chosen]))'), '[[1,2,0],[2,1,1],[3,0,2],[4,0,0]]');
  assert.equal(run('rankSongMembers(computeSongMemberInsights(1),"played").most[0].member.nome'), 'Ana');
  assert.equal(run('rankSongMembers(computeSongMemberInsights(1),"played").least[0].member.nome'), 'Bruno');
  assert.equal(run('rankSongMembers(computeSongMemberInsights(1),"chosen").most[0].member.nome'), 'Clara');
  assert.equal(run('JSON.stringify(rankSongMembers(computeSongMemberInsights(1),"played").never.map(x=>x.member.id))'), '[3,4]');
  assert.equal(run('computeSongMemberInsights(999).eventCount'), 0);
});

test('thumbnails priorizam wide, rejeitam placeholder e aplicam zoom em imagens com tarja', () => {
  const { run } = app();
  run(`
    musicas[0].referLink = 'video';
    const img = {dataset:{artworkStep:'0'}, currentSrc:'https://img.youtube.com/vi/video/maxresdefault.jpg', naturalWidth:120, naturalHeight:90, style:{setProperty(key,value){this[key]=value}}};
    handleSongArtworkLoad(img,1);
  `);
  assert.match(run('img.src'), /mqdefault\.jpg$/);
  run('img.naturalWidth=480; img.naturalHeight=360; handleSongArtworkLoad(img,1);');
  assert.equal(run('img.style["--artwork-zoom"]'), '1.38');
  run('img.naturalWidth=1280; img.naturalHeight=720; handleSongArtworkLoad(img,1);');
  assert.equal(run('img.style["--artwork-zoom"]'), '1.12');
  run('fallbackSongArtwork(img,1); fallbackSongArtwork(img,1);');
  assert.match(run('img.src'), /^artistas\//);
});
