# Miragem

Um deserto de fantasia no navegador, com tiroteio em primeira pessoa para jogar com amigos na rede local. Cânions de arenito ao entardecer, oásis de palmeiras, saguaros, pedras flutuantes, um navio encalhado, uma cauda de baleia de pedra e um vale violeta coberto de flores brilhantes.

É um derivado de [Abyssal Garden](https://github.com/Noniv/abyssal-garden) (licença MIT), com o mesmo motor: WebGPU puro, tudo procedural (sem imagens, modelos 3D ou arquivos de som), e um único `index.html` de cerca de 112 kB.

## Multiplayer na rede local (FPS)

No computador que vai hospedar a partida (precisa do Node.js 18+):

```bash
npm install
npm run build
npm start
```

O servidor mostra os endereços da rede, por exemplo `https://192.168.10.156:8787`. É **https**: o navegador só libera o WebGPU em páginas seguras. O certificado é gerado pelo próprio servidor (pasta `cert/`), então na primeira vez o navegador avisa que a conexão não é particular: clique em **Avançado** e depois em **Continuar para 192.168.10.156 (não seguro)**. Cada jogador abre esse endereço no **Chrome** ou no **Edge** (precisam de WebGPU), digita um nome e clica em **Explorar**. Até 16 jogadores.

- Todos começam com 100 de vida e com todas as armas:
  - **Rifle** automático (tecla 1): 30 balas, 25 de dano no corpo e 80 na cabeça.
  - **Pistola** (tecla 2): 12 balas, um tiro por clique, 34 no corpo e 90 na cabeça.
  - **Míssil teleguiado** (tecla 3): segue a sua mira enquanto você estiver vivo e explode ao tocar em rocha ou num jogador (até 150 de dano, raio de 6 m). Recarga de 2,6 s.
  - **Granadas** (botão direito ou G): quicam e explodem em 2,3 s (até 110 de dano, raio de 7 m). São 3, e uma volta a cada 12 s.
- Explosões empurram quem está perto e ferem você também (com metade do dano).
- O nome de cada jogador aparece acima da cabeça, com a distância (mais apagado quando ele está atrás de uma rocha).
- Ao morrer, você renasce em 3,5 s num dos 6 mirantes.
- Placar com abates e mortes no `Tab`.
- **Dois mapas:** o **Deserto** e a **Praia · Dia D** (mar, areia com ouriços de aço e estacas, lanchas de desembarque, um quebra-mar, falésias com duas ravinas de subida e casamatas de concreto com seteira e porta, crateras, fumaça, ondas e artilharia ao longe). Qualquer jogador troca o mapa no menu (Esc): todos recarregam juntos no novo mapa. Para já começar na praia: `MAPA=praia npm start` (no PowerShell: `$env:MAPA="praia"; npm start`). No modo solo, abra `index.html?mapa=praia`.
- Outra porta: `PORT=9000 npm start` (no PowerShell: `$env:PORT=9000; npm start`).

**Firewall do Windows:** se os outros computadores não conseguirem abrir o endereço, libere a porta no computador que hospeda (PowerShell como administrador):

```powershell
New-NetFirewallRule -DisplayName "Miragem 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private
```

A regra acima vale para redes marcadas como **Privada**. Se a sua rede Wi-Fi estiver como **Pública** nas configurações do Windows, marque-a como Privada (se for a rede da sua casa ou do escritório) ou troque `-Profile Private` por `-Profile Any`.

Aberto direto como arquivo (`index.html`), o jogo roda em modo solo: dá para andar, atirar e usar `V` para voo livre.

| | |
|---|---|
| Olhar | Mouse |
| Andar | `W` `A` `S` `D` |
| Pular | `Espaço` |
| Correr | `Shift` |
| Atirar | Clique esquerdo |
| Recarregar | `R` |
| Esquiva (0,4 s intocável, a cada 2,2 s) | `F` |
| Granada | Botão direito ou `G` |
| Trocar de arma | `1` `2` `3` ou roda do mouse |
| Placar | `Tab` |
| Voo livre / mirantes (só no modo solo) | `V` / `1` a `6` |
| Menu | `Esc` |
| Som | `M` |
| Desempenho | `H` |

No celular (Chrome no Android, ou navegador com WebGPU) o jogo vira paisagem e mostra controles de toque:

- **Polegar esquerdo**: joystick que aparece onde o dedo toca; empurre até a borda para correr.
- **Polegar direito**: arraste em qualquer lugar para mirar.
- **Botões**: Fogo (segure; arrastar sobre ele também mira), Pulo, Esquiva, Recarregar, Arma, Granada.
- Aparecem quando servem: **Usar** (perto de algo interativo), **EMP** (campanha) e **Descer** (Abismo).
- As escolhas da campanha se tocam direto na tela. O HUD fica menor e longe dos polegares.

## Campanha coop: Nova Aurora (até 8 jogadores)

Depois do Protocolo Cinza, as inteligências artificiais (as Sete Mentes) deixaram de falar com os humanos. Você é um Religador e tem a ECO, uma IA, no seu Elo. A missão é religar o mundo junto com as Mentes, enfrentando os Caçadores (drones de caça feitos por humanos) e os Desligadores da Comandante Iara Voss.

- No menu: **Modo → Campanha · Coop** (ou `MODO=campanha npm start`; no PowerShell: `$env:MODO="campanha"; npm start`). A troca vale para todos.
- **14 capítulos em 4 atos:**
  - **Ato I · Deserto de Silício:** Despertar, A Primeira Luz, O Julgamento de SOL, Rastro na Savana.
  - **Ato II · Terras Verdes:** A Colheita de GAIA (Vale da Colheita), O Cume (Serra do Cume), Acampamento de Voss (Mata Fechada), Raízes (Manguezal).
  - **Ato III · Costa Partida e Cidade em Ruínas:** Casamatas, O Acordo de MARÉ (praia) e A Revelação de ECO (de volta à Terra Firme, na cidade).
  - **Ato IV · O Abismo (cânions submersos, nadando):** A Descida, O Coração, Religação.
- **Objetivos:** ir até pontos; vencer ondas; religar nós segurando `E` enquanto os inimigos atacam; defender por tempo; enigmas de sequência de luz (repetir a ordem com `E`); terminais em que todos seguram `E` ao mesmo tempo; dois chefes (Colosso e Eco Corrompido).
- **Confiança das IAs** (barra no canto, compartilhada pelo grupo):
  - Sobe ao religar, ao poupar Desligadores rendidos (`E` perto deles) e ao reprogramar drones (pulso EMP com `C`, depois `E` no drone atordoado).
  - Cai ao executar quem se rendeu e em algumas escolhas.
  - Com confiança alta, as IAs mandam drones aliados.
- **Escolhas** são votadas pelo grupo com `1` / `2`. Os **três finais** (Religação, Trégua Fria, Silêncio Eterno) dependem da confiança e das escolhas.
- **Papéis** (no menu):

  | Papel | Bônus |
  |---|---|
  | **Técnico** | Religa nós e reprograma drones 2× mais rápido; EMP a cada 10 s |
  | **Sentinela** | 150 de vida, −20% de dano recebido, +25% de dano causado |
  | **Intérprete** | Confiança sobe 50% mais rápido; vê a sequência dos enigmas |
  | **Batedor** | 15% mais rápido; vê inimigos através das rochas |

- **Combate:**
  - Os inimigos **carregam o tiro** antes de disparar: o olho cresce e brilha, e soa um zumbido subindo. É a hora de se proteger atrás de uma rocha ou usar a **esquiva** (`F`). O tiro só acerta se, quando chega, você ainda estiver exposto.
  - **Pontos fracos:** o olho dos drones (2× de dano, 1,5× nos chefes) e a cabeça dos Desligadores (2,4×).
  - **Ataques em área** (salvas do Colosso, artilharia, granadas) mostram antes um aviso ⚠ no chão com a distância.
  - **Não fique parado:** quem acampa no mesmo lugar por mais de 5 s em combate recebe uma granada dos Desligadores.
  - Inimigos abatidos podem deixar **suprimentos**: verde dá +30 de vida, âmbar recarrega granadas e munição.
  - Os chefes têm **fase 2** com metade da vida: atiram mais rápido e chamam reforços.
  - Um indicador vermelho na borda da tela mostra de onde veio o tiro que te acertou; uma barra de vida aparece sobre o inimigo que você acabou de acertar.
  - No fim de cada capítulo, um resumo mostra o tempo, a confiança ganha e os abates, críticos e quedas de cada jogador.
- **Morte e checkpoint:** quem cai volta em 6 s ao lado de um colega. Se todos caem, o objetivo recomeça, e a confiança ganha nele é desfeita.
- **Mundo aberto (Terra Firme):** o mapa do deserto agora tem sete regiões que se misturam aos poucos, sem tela de carregamento. Dá para ir a qualquer uma desde o início; as missões é que seguem em ordem. Ao cruzar de região, o nome dela aparece no alto da tela.

  | Região | Onde | Como é |
  |---|---|---|
  | **Deserto de Silício** | centro | dunas, mesas e cristais |
  | **Savana Dourada** | oeste | capim alto e acácias |
  | **Vale da Colheita** | nordeste | plantações em faixas, casas, celeiro e silos |
  | **Serra do Cume** | norte | montanha com encostas de granito e neve no topo |
  | **Mata Fechada** | noroeste | árvores altas, pinheiros e samambaias |
  | **Manguezal** | sudoeste | lama, poças, canais e raízes arqueadas |
  | **Cidade em Ruínas** | sudeste | prédios quebrados, escombros e carros abandonados |

  A Costa Partida (praia) e o Abismo continuam sendo mapas à parte: a viagem até eles é automática quando a história chega lá.
- **Patrulhas:** quem se afasta mais de 70 m dos pontos da missão atual encontra patrulhas da região (Desligadores na cidade e no vale, Sentinelas na serra, Rastreadores no mangue). Elas somem quando todos se afastam e não contam para terminar ondas.
- **Bússola** no topo: mostra o rumo, o objetivo (◆ e distância) e cada colega (nome, distância e, a mais de 50 m na Terra Firme, a região onde ele está). Quem está fora da vista fica preso na borda com ◀ ou ▶, então dá para se separar no coop sem se perder.
- **Progresso salvo:** fica em `campaign.json`. Dá para voltar a qualquer capítulo já alcançado pelo menu. Saves antigos são convertidos sozinhos para a nova numeração de capítulos.

### Como a rede funciona

`server.mjs` serve a página e roda a partida por WebSocket (`/ws`). Cada jogador envia a sua posição 20 vezes por segundo, e o servidor repassa o estado de todos. Cada cliente confere os próprios tiros contra o terreno e contra os outros jogadores e avisa o servidor quando acerta. O servidor controla vida, abates, mortes e renascimento, e só aceita o acerto se atirador e alvo estiverem vivos, a uma distância plausível e num ritmo de disparo possível. É pensado para jogar entre amigos numa rede confiável: um jogador que altere o código do cliente consegue trapacear.

## O que mudou em relação ao Abyssal Garden

- **Atmosfera:** a água deu lugar ao ar do deserto: sol baixo e quente, céu com gradiente e nuvens altas, névoa de poeira mais densa no fundo do cânion, sombras de nuvens que se movem pelo chão e feixes de luz atravessando a poeira.
- **Terreno:** arenito em camadas vermelhas, laranja e creme, com manchas escuras de "verniz do deserto" escorrendo nas paredes, e areia com ondulações e brilho de quartzo em tudo que é plano.
- **Flora:** palmeiras (tronco + coroa de folhas) no lugar das algas, saguaros com braços, cactos-barril e cactos-órgão com flores, arbustos com flores vermelhas, capim dourado e tapetes de flores violeta brilhantes.
- **Fauna:** revoadas de pássaros no lugar dos cardumes e grandes aves planando no lugar das arraias.
- **Partículas:** redemoinhos de poeira no lugar das bolhas e grãos de poeira dourada flutuando no vento.
- **Som:** vento com rajadas, assobio no cânion, areia sibilando, sinos de vento e gritos distantes de gavião.
- **Interface** em português.

## Modificar

O código legível fica em `src/` (o jogo em rede está em `src/game.js` e `server.mjs`). Para gerar de novo o `index.html` (Node.js 18 ou mais novo):

```bash
npm install
npm run build        # index.html minificado
npm run build:dev    # dev.html: F = voo automático, B = benchmark
```

Ajustes fáceis em `src/shaders.js`: `SUNC` (cor do sol), `HAZE` (cor da névoa), `ZEN` (céu), `SIG` (densidade da névoa). Em `src/main.js`: `SUN` (direção do sol), `EXPO` (exposição) e `RAYS` (intensidade dos feixes de luz).

## Licença

MIT, como o projeto original. Veja `LICENSE`.
