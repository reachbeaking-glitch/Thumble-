/* =====================================================================
   GOLDEN THIMBLE — game engine
   Faithful to SportyBet / Evoplay "Thimbles":
     • 3 cups, ball(s) hidden, shuffle, pick one cup
     • 1-Ball mode : 33.33% win  -> 2.88x   (high risk)
     • 2-Ball mode : 66.67% win  -> 1.44x   (medium risk)
     • RTP 96%  (0.3333*2.88 = 0.9600 ; 0.6667*1.44 = 0.9600)
     • Provably-fair outcome via HMAC-SHA256(serverSeed, clientSeed:nonce)
   ===================================================================== */
(() => {
  'use strict';

  // ---- Config -------------------------------------------------------
  const MULT = { 1: 2.88, 2: 1.44 };      // payout by mode (# of balls)
  const STAKES = [1, 2, 5, 10, 25, 50, 100, 250, 500];
  const START_BALANCE = 1000;
  const SHUFFLE_SWAPS = 7;
  const SHUFFLE_STEP_MS = 340;
  const STORE_KEY = 'golden-thimble-v1';

  // ---- State --------------------------------------------------------
  const S = {
    balance: START_BALANCE,
    stake: 10,
    mode: 1,                 // 1 or 2 balls
    phase: 'idle',           // idle | showing | shuffling | pick | reveal
    balls: [],               // cup ids currently holding a ball
    cups: [],                // [{id, pos}] pos = screen slot 0..2
    history: [],             // 'win' | 'loss'
    sound: true,
    auto: { on: false, target: 0, done: 0 },  // target 0 = infinite
    fair: { serverSeed: '', serverHash: '', clientSeed: '', nonce: 0, outcome: '' },
  };

  // ---- DOM ----------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const el = {
    balance: $('balanceValue'), win: $('winValue'), history: $('historyStrip'),
    cups: $('cups'), status: $('status'), stakeValue: $('stakeValue'),
    stakeMinus: $('stakeMinus'), stakePlus: $('stakePlus'), quickChips: $('quickChips'),
    modes: $('modes'), gaugeFill: $('gaugeFill'), gaugeMult: $('gaugeMult'),
    autoBar: $('autoBar'), soundToggle: $('soundToggle'),
    betBtn: $('betBtn'), betLabel: $('betLabel'), betSub: $('betSub'),
    undoBtn: $('undoBtn'), clearBtn: $('clearBtn'), autoBtn: $('autoBtn'),
    fairToggle: $('fairToggle'), fairPanel: $('fairPanel'),
    fairHash: $('fairHash'), fairClient: $('fairClient'),
    fairNonce: $('fairNonce'), fairOutcome: $('fairOutcome'),
    table: $('table'),
  };

  // =====================================================================
  //  PROVABLY FAIR
  // =====================================================================
  const enc = new TextEncoder();
  const toHex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const randHex = (n) => {
    const a = new Uint8Array(n); crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  async function sha256(str) { return toHex(await crypto.subtle.digest('SHA-256', enc.encode(str))); }
  async function hmac256(key, msg) {
    const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return toHex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
  }
  async function newSeeds() {
    S.fair.serverSeed = randHex(32);
    S.fair.serverHash = await sha256(S.fair.serverSeed);
    S.fair.clientSeed = randHex(8);
    S.fair.nonce = 0;
    renderFair();
  }
  // Determine the empty cup (0..2) provably-fairly, then place balls.
  async function drawEmptyCup() {
    const digest = await hmac256(S.fair.serverSeed, `${S.fair.clientSeed}:${S.fair.nonce}`);
    S.fair.nonce++;
    const n = parseInt(digest.slice(0, 8), 16);       // 32-bit slice
    S.fair.outcome = digest.slice(0, 12);
    return n % 3;
  }

  // =====================================================================
  //  SOUND (tiny WebAudio blips — no assets needed)
  // =====================================================================
  let AC;
  function beep(freq, dur = 0.08, type = 'sine', gain = 0.05) {
    if (!S.sound) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.value = gain;
      o.connect(g); g.connect(AC.destination);
      const t = AC.currentTime;
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur);
    } catch (e) { /* audio not available */ }
  }
  const sfx = {
    click: () => beep(320, 0.05, 'triangle', 0.04),
    swap:  () => beep(180 + Math.random() * 120, 0.05, 'sine', 0.03),
    lift:  () => beep(520, 0.12, 'triangle', 0.05),
    win:   () => { beep(660, 0.1, 'square', 0.05); setTimeout(() => beep(880, 0.14, 'square', 0.05), 90); setTimeout(() => beep(1100, 0.18, 'square', 0.05), 200); },
    lose:  () => { beep(200, 0.18, 'sawtooth', 0.05); setTimeout(() => beep(140, 0.22, 'sawtooth', 0.04), 120); },
  };

  // =====================================================================
  //  CUP LAYOUT
  // =====================================================================
  function buildCups() {
    el.cups.innerHTML = '';
    S.cups = [0, 1, 2].map((id) => ({ id, pos: id }));
    S.cups.forEach((c) => {
      const d = document.createElement('div');
      d.className = 'cup';
      d.dataset.id = c.id;
      d.innerHTML = `
        <span class="ball" data-ball="${c.id}"></span>
        <div class="cup__body"><div class="cup__shape"></div></div>
        <div class="cup__glow"></div>`;
      d.addEventListener('click', () => onPick(c.id));
      d.addEventListener('pointerenter', () => { if (S.phase === 'pick') d.classList.add('is-hover'); });
      d.addEventListener('pointerleave', () => d.classList.remove('is-hover'));
      el.cups.appendChild(d);
    });
    layout();
  }
  function cupEl(id) { return el.cups.querySelector(`.cup[data-id="${id}"]`); }

  function slotX(pos) {
    const w = el.cups.clientWidth || 460;
    const cupW = window.innerWidth < 460 ? 92 : 108;
    const spread = Math.min((w - cupW) / 2 - 6, 165);
    return [-spread, 0, spread][pos];
  }
  function layout(animated = false) {
    S.cups.forEach((c) => {
      const d = cupEl(c.id);
      d.style.setProperty('--x', slotX(c.pos) + 'px');
      d.style.left = '50%';
      d.style.marginLeft = (window.innerWidth < 460 ? -46 : -54) + 'px';
      d.classList.toggle('is-shuffling', animated);
    });
  }
  window.addEventListener('resize', () => layout());

  // =====================================================================
  //  RENDER
  // =====================================================================
  const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function render() {
    el.balance.textContent = money(S.balance);
    el.stakeValue.textContent = S.stake >= 1000 ? (S.stake / 1000) + 'k' : S.stake;
    el.betSub.textContent = money(S.stake);
    // mode gauge
    const mult = MULT[S.mode];
    el.gaugeMult.textContent = mult.toFixed(2) + '×';
    // fill proportional to win-chance
    const chance = S.mode === 1 ? 1 / 3 : 2 / 3;
    el.gaugeFill.style.strokeDashoffset = 314 * (1 - chance);
    el.gaugeFill.style.stroke = S.mode === 1 ? 'var(--red)' : 'var(--green)';
    // quick chips active
    el.quickChips.querySelectorAll('.quickchips__chip').forEach((b) =>
      b.classList.toggle('is-active', +b.dataset.amt === S.stake));
    // modes active
    el.modes.querySelectorAll('.modes__btn').forEach((b) =>
      b.classList.toggle('is-active', +b.dataset.mode === S.mode));
    // autoplay
    el.autoBtn.classList.toggle('is-active', S.auto.on);
    // bet button label
    if (S.auto.on && S.phase !== 'idle') {
      el.betLabel.textContent = 'STOP';
    } else {
      el.betLabel.textContent = 'BET';
    }
  }

  function renderHistory(latest) {
    // keep last 9
    const hist = S.history.slice(-9);
    el.history.innerHTML = '';
    hist.forEach((r, i) => {
      const dot = document.createElement('span');
      dot.className = 'history__dot history__dot--' + r;
      if (latest && i === hist.length - 1) dot.classList.add('history__dot--new');
      el.history.appendChild(dot);
    });
  }

  function renderFair() {
    el.fairHash.textContent = S.fair.serverHash ? S.fair.serverHash.slice(0, 24) + '…' : '—';
    el.fairClient.textContent = S.fair.clientSeed || '—';
    el.fairNonce.textContent = S.fair.nonce;
    el.fairOutcome.textContent = S.fair.outcome || '—';
  }

  function setStatus(text, cls = '') {
    el.status.textContent = text;
    el.status.className = 'status' + (cls ? ' ' + cls : '');
  }

  // =====================================================================
  //  ROUND FLOW
  // =====================================================================
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function play() {
    if (S.phase !== 'idle') return;
    if (S.balance < S.stake) { setStatus('Insufficient balance', 'is-lose'); sfx.lose(); return; }

    // resume audio context on first user gesture
    if (AC && AC.state === 'suspended') AC.resume();

    // 1) take stake
    S.balance -= S.stake;
    el.win.textContent = '0.00';
    render();
    save();

    // 2) decide outcome (provably fair) -> empty cup + ball placement
    const empty = await drawEmptyCup();
    const ids = [0, 1, 2];
    S.balls = S.mode === 1
      ? [pickBallForSingle(empty)]          // 1 ball somewhere that is NOT necessarily empty
      : ids.filter((i) => i !== empty);     // 2 balls: everything except the empty cup
    renderFair();

    // 3) show the ball(s) under starting cups, then drop cups
    S.phase = 'showing';
    el.betBtn.classList.add('is-busy');
    setStatus(S.mode === 1 ? 'One ball… watch it!' : 'Two balls… watch them!');
    S.balls.forEach((id) => cupEl(id).querySelector('.ball').classList.add('is-shown'));
    await wait(900);
    S.balls.forEach((id) => cupEl(id).querySelector('.ball').classList.remove('is-shown'));
    await wait(250);

    // 4) shuffle
    S.phase = 'shuffling';
    setStatus('Shuffling…');
    await shuffle();

    // 5) let the player pick
    S.phase = 'pick';
    el.betBtn.classList.remove('is-busy');
    setStatus('Pick a cup', '');
  }

  // In single-ball mode, the "empty cup" draw picks the EMPTY slot too;
  // the ball goes to a fair random one of the remaining two so all three
  // cups stay equally likely (33.33%) across rounds.
  function pickBallForSingle(empty) {
    const others = [0, 1, 2].filter((i) => i !== empty);
    // second fair bit from the outcome digest
    const bit = parseInt(S.fair.outcome.slice(8, 12) || '0', 16) % 2;
    return others[bit];
  }

  async function shuffle() {
    layout(true);
    for (let s = 0; s < SHUFFLE_SWAPS; s++) {
      // pick two distinct screen slots to swap
      const a = Math.floor(Math.random() * 3);
      let b = Math.floor(Math.random() * 3);
      while (b === a) b = Math.floor(Math.random() * 3);
      const ca = S.cups.find((c) => c.pos === a);
      const cb = S.cups.find((c) => c.pos === b);
      [ca.pos, cb.pos] = [cb.pos, ca.pos];
      // slight lift on the moving cups for depth
      cupEl(ca.id).style.zIndex = 5; cupEl(cb.id).style.zIndex = 5;
      layout(true);
      sfx.swap();
      await wait(SHUFFLE_STEP_MS);
      cupEl(ca.id).style.zIndex = ''; cupEl(cb.id).style.zIndex = '';
    }
  }

  async function onPick(id) {
    if (S.phase !== 'pick') return;
    S.phase = 'reveal';
    const chosen = cupEl(id);
    chosen.classList.remove('is-hover');
    chosen.classList.add('is-chosen');
    sfx.lift();

    const won = S.balls.includes(id);

    // lift chosen cup first
    chosen.classList.add('is-lifted');
    if (won) cupEl(id).querySelector('.ball').classList.add('is-shown');
    await wait(500);

    // then reveal the rest
    S.cups.forEach((c) => {
      const d = cupEl(c.id);
      d.classList.add('is-lifted');
      if (S.balls.includes(c.id)) d.querySelector('.ball').classList.add('is-shown');
    });
    await wait(650);

    // settle
    let winAmount = 0;
    if (won) {
      winAmount = round2(S.stake * MULT[S.mode]);
      S.balance += winAmount;
      el.win.textContent = money(winAmount);
      setStatus(`YOU WIN  +${money(winAmount)}`, 'is-win');
      sfx.win(); burst();
    } else {
      setStatus('NO BALL — TRY AGAIN', 'is-lose');
      sfx.lose();
    }
    S.history.push(won ? 'win' : 'loss');
    renderHistory(true);
    render();
    save();

    await wait(won ? 1400 : 1100);
    resetCups();

    // autoplay continuation
    if (S.auto.on) {
      S.auto.done++;
      const reached = S.auto.target > 0 && S.auto.done >= S.auto.target;
      const broke = S.balance < S.stake;
      if (reached || broke) { stopAuto(); }
      else { setStatus(`Auto ${S.auto.done}${S.auto.target ? '/' + S.auto.target : ''}`); await wait(400); play(); }
    }
  }

  function resetCups() {
    S.phase = 'idle';
    S.cups.forEach((c) => {
      const d = cupEl(c.id);
      d.classList.remove('is-lifted', 'is-chosen', 'is-hover');
      d.querySelector('.ball').classList.remove('is-shown');
      c.pos = c.id;
    });
    layout(true);
    if (!S.auto.on) setStatus('Place your bet');
    render();
  }

  const round2 = (n) => Math.round(n * 100) / 100;

  // =====================================================================
  //  WIN BURST (confetti-ish gold coins)
  // =====================================================================
  function burst() {
    const rect = el.table.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    for (let i = 0; i < 22; i++) {
      const p = document.createElement('div');
      p.className = 'burst';
      const col = ['#e8b64a', '#ffe08a', '#57e07a', '#ff5a52'][i % 4];
      p.style.background = col;
      p.style.left = cx + 'px'; p.style.top = cy + 'px';
      document.body.appendChild(p);
      const ang = Math.random() * Math.PI * 2, dist = 60 + Math.random() * 160;
      const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist - 40;
      p.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px,${dy + 220}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.6,.3,1)' })
        .onfinish = () => p.remove();
    }
  }

  // =====================================================================
  //  CONTROLS
  // =====================================================================
  function setStake(v) {
    S.stake = Math.max(1, Math.min(v, 100000));
    render(); save();
  }
  function stepStake(dir) {
    const idx = STAKES.indexOf(S.stake);
    if (idx === -1) { setStake(dir > 0 ? S.stake * 2 : Math.ceil(S.stake / 2)); return; }
    const ni = Math.max(0, Math.min(STAKES.length - 1, idx + dir));
    setStake(STAKES[ni]);
  }
  function setMode(m) {
    if (S.phase !== 'idle') return;
    S.mode = m; sfx.click(); render(); save();
    setStatus(m === 1 ? 'High risk · 2.88× · 1 in 3' : 'Safer · 1.44× · 2 in 3');
    setTimeout(() => { if (S.phase === 'idle') setStatus('Place your bet'); }, 1400);
  }

  function startAuto() {
    S.auto.on = true; S.auto.done = 0;
    el.autoBtn.classList.add('is-active');
    render();
    if (S.phase === 'idle') play();
  }
  function stopAuto() {
    S.auto.on = false;
    el.autoBtn.classList.remove('is-active');
    el.autoBar.querySelectorAll('.autobar__cell').forEach((c) => c.classList.remove('is-active'));
    render();
    if (S.phase === 'idle') setStatus('Place your bet');
  }

  // =====================================================================
  //  PERSISTENCE
  // =====================================================================
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        balance: S.balance, stake: S.stake, mode: S.mode,
        history: S.history.slice(-9), sound: S.sound,
      }));
    } catch (e) {}
  }
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (typeof d.balance === 'number') S.balance = d.balance;
      if (typeof d.stake === 'number') S.stake = d.stake;
      if (d.mode === 1 || d.mode === 2) S.mode = d.mode;
      if (Array.isArray(d.history)) S.history = d.history;
      if (typeof d.sound === 'boolean') S.sound = d.sound;
    } catch (e) {}
  }

  // =====================================================================
  //  WIRE UP
  // =====================================================================
  function bind() {
    el.betBtn.addEventListener('click', () => {
      if (S.auto.on && S.phase !== 'idle') { stopAuto(); return; }
      sfx.click(); play();
    });
    el.stakeMinus.addEventListener('click', () => { sfx.click(); stepStake(-1); });
    el.stakePlus.addEventListener('click', () => { sfx.click(); stepStake(1); });
    el.quickChips.addEventListener('click', (e) => {
      const b = e.target.closest('.quickchips__chip'); if (!b) return;
      sfx.click(); setStake(+b.dataset.amt);
    });
    el.modes.addEventListener('click', (e) => {
      const b = e.target.closest('.modes__btn'); if (!b) return;
      setMode(+b.dataset.mode);
    });
    el.autoBar.addEventListener('click', (e) => {
      const c = e.target.closest('.autobar__cell'); if (!c) return;
      sfx.click();
      el.autoBar.querySelectorAll('.autobar__cell').forEach((x) => x.classList.remove('is-active'));
      c.classList.add('is-active');
      S.auto.target = +c.dataset.auto;
      startAuto();
    });
    el.autoBtn.addEventListener('click', () => {
      sfx.click();
      if (S.auto.on) stopAuto();
      else { S.auto.target = 0; startAuto(); }
    });
    el.soundToggle.addEventListener('change', (e) => { S.sound = e.target.checked; save(); if (S.sound) sfx.click(); });
    // "half stake" (undo icon repurposed as ½)
    el.undoBtn.addEventListener('click', () => { sfx.click(); setStake(Math.max(1, Math.floor(S.stake / 2))); });
    // reset balance + reveal server seed
    el.clearBtn.addEventListener('click', async () => {
      sfx.click();
      if (S.phase !== 'idle') return;
      const prev = S.fair.serverSeed;
      if (confirm(`Reset balance to ${money(START_BALANCE)}?\n\nPrevious server seed (verify past rounds):\n${prev}`)) {
        S.balance = START_BALANCE; S.history = []; el.win.textContent = '0.00';
        await newSeeds(); renderHistory(); render(); save();
        setStatus('Fresh table — good luck');
      }
    });
    el.fairToggle.addEventListener('click', () => {
      el.fairPanel.hidden = !el.fairPanel.hidden;
    });
    // keyboard: space = bet, 1/2 = mode
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') { e.preventDefault(); if (S.phase === 'idle') { sfx.click(); play(); } }
      if (e.key === '1') setMode(1);
      if (e.key === '2') setMode(2);
    });
  }

  // =====================================================================
  //  INIT
  // =====================================================================
  async function init() {
    load();
    el.soundToggle.checked = S.sound;
    buildCups();
    bind();
    await newSeeds();
    renderHistory();
    render();
    setStatus('Place your bet');
  }
  init();
})();
