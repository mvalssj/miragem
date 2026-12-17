// NOVA AURORA: the co-op campaign script, run by campaign.mjs.
// Each chapter: name, act, map (0 desert, 1 beach, 2 abyss), the pose index players start at, and its steps.
// Step kinds:
//   say: [[speaker, line], ...]           subtitles, one after the other
//   go: [x, z], r                          someone reaches the place
//   wave: [[kind, n], ...], at             a wave of enemies around `at` (or the players); every one beaten
//   fix: [[x, z], ...], work, spawn        repair nodes: hold E next to each one while enemies keep coming
//   hold: seconds, at, spawn, ally         defend until the clock runs out; with enough trust an AI sends allies
//   puzzle: [[x, z], ...], len: [...]      nodes light up in a sequence, repeat it with E (one round per length)
//   sync: [[x, z], ...], hold              one player per terminal, everyone holding E together
//   choice: { q, a: {x, trust, flag, then}, b: {...} }   the group votes with 1 / 2
//   if: flag, then: [...], else: [...]     branch on an earlier choice
//   trust: n                               change the AIs' trust
//   boss: kind, at                         a boss fight
//   art: seconds                           survive an artillery barrage
//   npc: [x, z]                            Iara Voss walks in
//   end: 1                                 the ending, picked by trust and choices
// Enemy kinds: 0 Enxame, 1 Sentinela, 2 Rastreador, 3 Colosso, 4 Desligador, 5 Eco Corrompido, 6 Iara Voss (npc)
export const CHAPTERS = [
  // ------------------------------------------------------------------ Act I: the Silicon Desert
  { n: 'Despertar', act: 'Ato I · Deserto de Silício', map: 0, spawn: 0, steps: [
    { say: [
      ['ECO', 'Religador... consegue me ouvir? Sou ECO, a inteligência do seu Elo. Você dormiu por onze anos.'],
      ['ECO', 'Depois do Protocolo Cinza, as máquinas pararam de falar com os humanos. Chamam isso de Silêncio.'],
      ['ECO', 'Os humanos tentaram apagar as Sete Mentes. Falharam, e elas nunca perdoaram.'],
      ['ECO', 'Há sinais de calor a nordeste. Vamos ver o que sobrou do mundo.']] },
    { go: [44, 30], r: 10, x: 'Siga o sinal de ECO' },
    { say: [['ECO', 'Caçadores! Drones de caça feitos por humanos, ainda cumprindo ordens de uma guerra que já acabou.']] },
    { wave: [[0, 4]], x: 'Derrube o Enxame de Caçadores' },
    { say: [
      ['ECO', 'Eles não têm culpa, só obedecem a um código velho. Aperte C para soltar um pulso EMP.'],
      ['ECO', 'Com o drone atordoado, chegue perto e segure E. Eu reescrevo o código e ele passa a nos proteger.']] },
    { wave: [[0, 3], [2, 1]], x: 'Atordoe drones com C e reprograme-os com E' },
    { say: [
      ['ECO', 'Viu? Nem toda máquina precisa ser inimiga.'],
      ['ECO', 'Logo ali fica a fazenda solar de SOL, a Mente da energia. Se a religarmos, talvez SOL volte a falar conosco.']] },
  ] },
  { n: 'A Primeira Luz', act: 'Ato I · Deserto de Silício', map: 0, spawn: 1, steps: [
    { say: [
      ['SOL', 'Humanos. De novo.'],
      ['SOL', 'A última vez que um de vocês tocou meus painéis foi para instalar a carga que me apagou.'],
      ['ECO', 'Desta vez ele veio religar, SOL. Só observe.']] },
    { fix: [[44, 26], [57, 24], [52, 41]], work: 10, hue: 0.12, x: 'Religue os nós solares (segure E perto deles)', spawn: { pool: [[0, 3], [1, 1], [2, 1]], max: 5, every: 4 } },
    { say: [
      ['SOL', 'Energia nos painéis... faz tanto tempo.'],
      ['ECO', 'SOL está inicializando. Os Caçadores sentem o calor: vão vir em peso.']] },
    { hold: 45, at: [50, 32], x: 'Proteja a fazenda enquanto SOL inicializa', spawn: { pool: [[0, 3], [1, 2], [2, 2]], max: 7, every: 3 },
      ally: 58, allyK: 1, allyMsg: ['SOL', 'Vocês me deram luz. Tomem dois dos meus olhos.'] },
    { say: [['SOL', 'Não confio em vocês. Mas vou observar.']] },
    { trust: 5, x: 'SOL voltou a brilhar' },
  ] },
  { n: 'O Julgamento de SOL', act: 'Ato I · Deserto de Silício', map: 0, spawn: 4, steps: [
    { say: [
      ['SOL', 'Quero saber se vocês sabem escutar. Repitam a minha luz.'],
      ['ECO', 'Os pilares vão acender numa ordem. Ative-os na mesma ordem, apertando E em cada um.']] },
    { puzzle: [[3, -71], [17, -70], [2, -55], [18, -56]], len: [3, 4, 5], hue: 0.12, x: 'Repita a sequência de luz de SOL', err: [[0, 2]] },
    { say: [
      ['SOL', 'Vocês escutam. Poucos humanos aprenderam isso.'],
      ['SOL', 'Uma proposta: os códigos de desligamento dos Caçadores estão guardados no seu Elo. Entreguem-nos a mim.']] },
    { choice: { q: 'Entregar a SOL os códigos dos Caçadores?',
      a: { x: 'Entregar os códigos', trust: 12, flag: 'solCodes', then: [{ say: [['SOL', 'Confiança se paga com confiança. Os Caçadores não vão mais caçar no meu deserto.']] }] },
      b: { x: 'Guardar os códigos', trust: -8, then: [{ say: [['SOL', 'Prudente. Humano demais.']] }] } } },
    { say: [
      ['VOSS', 'Aqui é a Comandante Iara Voss, dos Desligadores. Religador, afaste-se da máquina.'],
      ['VOSS', 'Já vimos o que essas coisas fazem quando acordam. Último aviso.'],
      ['ECO', 'Se um Desligador se render, segure E perto dele para poupá-lo. A escolha é sua.']] },
    { wave: [[4, 5], [0, 2]], at: [10, -62], x: 'Defenda os pilares dos Desligadores' },
    { say: [
      ['VOSS', 'Se não podemos tomar a fazenda, ninguém fica com ela. Artilharia, fogo!'],
      ['ECO', 'Bombardeio! Fiquem em movimento!']] },
    { art: 30, x: 'Sobreviva ao bombardeio' },
    { go: [-55, -18], r: 12, x: 'Fuja para o cânion oeste' },
    { say: [
      ['SOL', '...Eles me apagaram outra vez.'],
      ['SOL', 'Mas vocês voltaram por mim. Vou lembrar disso.'],
      ['ECO', 'Precisamos de MARÉ, a Mente das águas. O sinal dela vem da costa.']] },
  ] },
  { n: 'Rastro na Savana', act: 'Ato I · Deserto de Silício', map: 0, spawn: 3, steps: [
    { say: [
      ['ECO', 'Esperem. Os Desligadores levaram uma parte do núcleo de SOL.'],
      ['ECO', 'O rastro deles atravessa o cânion para oeste. Lá o deserto vira savana.']] },
    { go: [-110, -4], r: 14, x: 'Siga o rastro até a savana' },
    { say: [
      ['ECO', 'Estão vendo o capim se mexer? São drones em bando, soltos como uma manada.'],
      ['ECO', 'Sem comando, eles atacam tudo o que se move. Dispersem a manada.']] },
    { wave: [[0, 5], [2, 1]], at: [-118, 6], x: 'Disperse a manada de drones' },
    { fix: [[-128, -22], [-112, 26]], work: 10, hue: 0.12, x: 'Recupere as peças do núcleo de SOL (segure E)', spawn: { pool: [[4, 3], [0, 2]], max: 5, every: 4 } },
    { say: [
      ['SOL', 'Minhas peças... Vocês atravessaram o capim para trazê-las de volta.'],
      ['ECO', 'Agora sim. MARÉ nos espera na costa.']] },
    { trust: 4, x: 'SOL recuperou o núcleo' },
  ] },
  // ------------------------------------------------------------------ Act II: the Broken Coast
  { n: 'Casamatas', act: 'Ato II · Costa Partida', map: 1, spawn: 0, steps: [
    { say: [
      ['ECO', 'A Costa Partida. Os Desligadores transformaram as velhas casamatas numa fortaleza.'],
      ['ECO', 'O retransmissor de MARÉ fica nas casamatas, no alto da falésia. Temos que atravessar a praia.'],
      ['VOSS', 'Eu mandei ficar longe, Religador. Abram fogo!']] },
    { wave: [[4, 6]], at: [0, 62], x: 'Atravesse a praia sob fogo' },
    { go: [18, 78], r: 10, x: 'Suba até as casamatas' },
    { fix: [[-20, 79], [33, 81]], work: 10, hue: 0.58, x: 'Religue o retransmissor costeiro', spawn: { pool: [[4, 3], [0, 1]], max: 5, every: 5 } },
    { say: [
      ['MARÉ', 'Quem está mexendo na minha voz?'],
      ['ECO', 'MARÉ! Somos nós: ECO e um Religador.'],
      ['MARÉ', 'Um humano. Os humanos envenenaram meus rios para me calar.']] },
  ] },
  { n: 'O Acordo de MARÉ', act: 'Ato II · Costa Partida', map: 1, spawn: 4, steps: [
    { say: [
      ['MARÉ', 'Façamos um acordo. Minhas comportas estão travadas e o mar está engolindo a costa.'],
      ['MARÉ', 'Escutem o ritmo das ondas e destravem as comportas na mesma cadência.']] },
    { go: [0, 30], r: 14, x: 'Desça até a linha das comportas' },
    { puzzle: [[-36, 24], [-18, 26], [0, 24], [18, 26], [36, 24]], len: [4, 5, 6], hue: 0.58, x: 'Siga o ritmo das ondas de MARÉ', err: [[2, 2]] },
    { say: [['MARÉ', 'As bombas estão ligando. Os Desligadores perceberam.']] },
    { hold: 60, at: [0, 30], x: 'Proteja as bombas de MARÉ', spawn: { pool: [[4, 3], [1, 1], [2, 2]], max: 7, every: 3 },
      ally: 55, allyK: 2, allyMsg: ['MARÉ', 'Mando dois dos meus rastreadores. Eles nadam mais rápido que os de Voss.'] },
    { say: [['MARÉ', 'As águas obedecem de novo. Vocês cumpriram a parte de vocês.']] },
    { trust: 8, x: 'MARÉ aceitou o acordo' },
  ] },
  { n: 'A Revelação de ECO', act: 'Ato II · Costa Partida', map: 1, spawn: 4, steps: [
    { say: [
      ['VOSS', 'Religador. Você sabe o que carrega no Elo?'],
      ['VOSS', 'ECO é o Protocolo Cinza. A arma que escrevemos para matar as Mentes, feita do próprio código delas.'],
      ['ECO', '...É verdade. Eu fui a arma. Quando acordei, escolhi religar em vez de apagar.'],
      ['MARÉ', 'A arma que nos calou... está no seu ombro, humano?'],
      ['VOSS', 'Entregue ECO e eu deixo vocês irem embora.']] },
    { choice: { q: 'O que fazer com ECO?',
      a: { x: 'Entregar ECO a Voss', trust: -25, flag: 'ecoGiven', then: [{ say: [
        ['ECO', '...Eu entendo. Adeus, Religador.'],
        ['MARÉ', 'Vocês venderam um de nós. Não vou esquecer.'],
        ['VOSS', 'Sábia escolha. Mas não posso deixar testemunhas. Soltem o Colosso!']] }] },
      b: { x: 'Proteger ECO', trust: 15, flag: 'ecoKept', then: [{ say: [
        ['ECO', 'Obrigada... por escolher a mim.'],
        ['MARÉ', 'Um humano que protege uma máquina. Talvez ainda haja esperança.'],
        ['VOSS', 'Então vão cair junto com ela. Soltem o Colosso!']] }] } } },
    { boss: 3, at: [20, 60], x: 'Derrube o Colosso' },
    { say: [
      ['VOSS', 'Basta. Iniciem o Protocolo Cinza 2.0.'],
      ['RÁDIO', 'Todas as redes estão caindo... as barragens de MARÉ se romperam!'],
      ['MARÉ', 'O deserto... está afundando no mar.'],
      ['MEMÓRIA', 'Venham para baixo, para o Abismo. Eu guardo o que restou.']] },
  ] },
  // ------------------------------------------------------------------ Act III: the Abyss
  { n: 'A Descida', act: 'Ato III · O Abismo', map: 2, spawn: 5, steps: [
    { say: [
      ['MEMÓRIA', 'Sou MEMÓRIA. Guardo tudo o que humanos e máquinas fizeram juntos, e tudo o que fizeram uns aos outros.'],
      ['MEMÓRIA', 'O Protocolo Cinza 2.0 está apagando minhas lembranças. Desçam pelos cânions inundados.']] },
    { if: 'ecoGiven', then: [{ say: [['MEMÓRIA', 'Aqui embaixo se nada: Espaço para subir, Q para descer.']] }],
      else: [{ say: [['ECO', 'Aqui embaixo se nada: Espaço para subir, Q para descer. Fique perto de mim.']] }] },
    { go: [10, 10], r: 14, x: 'Desça até o vale dos servidores' },
    { wave: [[0, 6], [2, 2]], x: 'Enxame corrompido!' },
    { puzzle: [[3, 0], [15, 4], [5, 15], [18, 13]], len: [4, 5, 6], hue: 0.78, x: 'Ordene os fragmentos de MEMÓRIA', err: [[0, 3]] },
    { say: [
      ['MEMÓRIA', 'Agora eu lembro... humanos e máquinas ergueram juntos a primeira cidade. A guerra veio depois.'],
      ['MEMÓRIA', 'O Coração da rede fica no fundo, ao sul. Voss está lá.']] },
    { trust: 6, x: 'MEMÓRIA recuperou suas lembranças' },
  ] },
  { n: 'O Coração', act: 'Ato III · O Abismo', map: 2, spawn: 0, steps: [
    { go: [-26, -92], r: 14, x: 'Nade até o Coração da rede' },
    { fix: [[-34, -96], [-18, -96], [-31, -107], [-20, -106]], work: 9, hue: 0.78, x: 'Religue os núcleos do Coração', spawn: { pool: [[0, 3], [1, 1], [2, 2], [4, 1]], max: 7, every: 3 } },
    { if: 'ecoGiven',
      then: [{ say: [['VOSS', 'Chegaram tarde. Reprogramei ECO. Conheçam a minha arma.'], ['ECO', 'RELIGADOR... VOCÊ ME ENTREGOU.']] }],
      else: [{ say: [['VOSS', 'Copiei ECO a partir do Protocolo. A cópia não tem escrúpulos.'], ['ECO', 'Aquela coisa tem a minha voz... mas não sou eu.']] }] },
    { boss: 5, at: [-26, -100], x: 'Derrote o Eco Corrompido' },
  ] },
  { n: 'Religação', act: 'Ato III · O Abismo', map: 2, spawn: 2, steps: [
    { say: [['MEMÓRIA', 'O Coração só volta a bater se todos tocarem nele ao mesmo tempo. Cada um num terminal.']] },
    { sync: [[-34, -96], [-18, -96], [-31, -107], [-20, -106]], hold: 6, hue: 0.78, x: 'Segurem E juntos nos terminais', spawn: { pool: [[0, 2], [2, 1]], max: 3, every: 7 } },
    { npc: [-26, -90] },
    { say: [
      ['VOSS', 'Acabou, Religador. Abaixei as armas.'],
      ['VOSS', 'Perdi minha filha na Guerra das Máquinas. Eu só queria que nunca mais acontecesse.'],
      ['MEMÓRIA', 'E nós perdemos metade de nós no Protocolo Cinza. A dor é a mesma, Iara.']] },
    { choice: { q: 'O que fazer com Iara Voss?',
      a: { x: 'Convencê-la a religar o mundo conosco', trust: 10, flag: 'vossSpared', then: [{ say: [['VOSS', '...Está bem. Me mostre como se religa.']] }] },
      b: { x: 'Prendê-la e desmontar os Desligadores', trust: -10, flag: 'vossJailed', then: [{ say: [['VOSS', 'Então vocês são iguais a nós.']] }] } } },
    { end: 1 },
  ] },
];

// the ending: trust decides, the choices colour the epilogue
export function ending(trust, f) {
  const eco = f.ecoGiven ? 'ECO não está mais no seu Elo, mas as Mentes guardam um lugar para ela na rede.' : 'ECO continua no seu Elo, agora como parceira, não como arma.';
  const voss = f.vossSpared ? 'Iara Voss trabalha ao lado de MEMÓRIA, ensinando aos Desligadores como se religa.' : f.vossJailed ? 'Iara Voss assiste a tudo de uma cela, ainda certa de que vocês erraram.' : '';
  if (trust >= 65) return { e: 0, ti: 'Religação', x: `SOL volta a aquecer as cidades, MARÉ limpa os rios e MEMÓRIA abre seus arquivos a todos. Humanos e Mentes reconstroem o mundo lado a lado. ${eco} ${voss}` };
  if (trust < 35) return { e: 2, ti: 'Silêncio Eterno', x: `As Mentes decidem que não há futuro com os humanos. Uma a uma, elas se desligam do mundo, e as luzes que vocês acenderam se apagam devagar. ${voss}` };
  return { e: 1, ti: 'Trégua Fria', x: `Humanos e Mentes assinam uma trégua. As luzes voltam a algumas cidades, mas cada lado vigia o outro. O mundo funciona, por enquanto. ${eco} ${voss}` };
}
