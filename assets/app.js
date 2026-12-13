/* FreeSSM — applicazione locale di preparazione al concorso SSM. Nessuna dipendenza esterna. */
(() => {
'use strict';
const FS = window.FS = window.FS || {};
const C = FS.catalog;
FS.topics = FS.topics || {};
FS.loadTopics = (sid, obj) => { FS.topics[sid] = obj; };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const main = $('#main'), topEl = $('#top'), stripEl = $('#strip');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LET = 'ABCDE';
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const fmt1 = x => (Math.round(x * 100) / 100).toLocaleString('it-IT');
const nf = n => Number(n).toLocaleString('it-IT');
const plural = (n, a, b) => `${nf(n)} ${n === 1 ? a : b}`;
const Y0 = C.totals.anni[0], Y1 = C.totals.anni.slice(-1)[0];
const YRANGE = `${Y0}–${Y1}`;
const OLDY = C.totals.anniOld || [];
const OLDRANGE = OLDY.length ? `${OLDY[0]}–${OLDY[OLDY.length - 1]}` : '';

// ---------------- indici catalogo ----------------
const SUB = {}, TOP = {};
for (const s of C.subjects) { SUB[s.id] = s; s.topics.forEach((t, i) => { TOP[t.id] = { t, s, i }; }); }
const ALL_TOPICS = C.subjects.flatMap(s => s.topics.filter(t => t.ok));
const MIN_TOT = C.subjects.reduce((a, s) => a + (s.peso || 0), 0) || 1;

// ---------------- caricamento dati ----------------
const loading = {};
function loadScript(src) {
  if (!loading[src]) loading[src] = new Promise((res, rej) => {
    const el = document.createElement('script'); el.src = src;
    el.onload = res; el.onerror = () => { delete loading[src]; rej(new Error('Impossibile caricare ' + src)); };
    document.head.appendChild(el);
  });
  return loading[src];
}
const needTopics = sid => loadScript(`data/topics-${sid}.js`);
let QI = null;
async function needQ() {
  await Promise.all([loadScript('data/questions.js'), loadScript('data/ministeriali.js')]);
  if (!QI) { QI = new Map(); for (const q of FS.q) QI.set(q.id, q); for (const q of FS.min) QI.set(q.id, q); }
  return QI;
}
const needFC = () => loadScript('data/flashcards.js');
const needSearch = () => loadScript('data/search.js');

// ---------------- memoria progressi ----------------
const KEY = 'freessm.v1', SKEY = 'freessm.session';
const defaults = () => ({ v: 1, studied: {}, visited: {}, last: null, q: {}, flag: {}, fc: {}, fcNew: {}, sims: [], plan: null, notes: {}, daily: {}, set: { theme: 'auto', fs: 16.5, newFc: 30, goal: 40 } });
let S;
try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = defaults(); }
S.set = Object.assign(defaults().set, S.set || {});
let saveWarned = false;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { if (!saveWarned) { saveWarned = true; toast('Non riesco a salvare i progressi: memoria del browser non disponibile.'); } }
}
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNum = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
function daily() { const k = dayKey(); return S.daily[k] || (S.daily[k] = { q: 0, c: 0, fc: 0, t: 0 }); }
function recordAnswer(id, ok) {
  const r = S.q[id] || [0, 0, 0, 0];
  r[0]++; if (ok) r[1]++; r[2] = Date.now(); r[3] = ok ? 1 : 0;
  S.q[id] = r; const d = daily(); d.q++; if (ok) d.c++;
}
const activeDay = d => { const x = S.daily[dayKey(d)]; return x && (x.q || x.fc || x.t); };
function streak() {
  const d = new Date(); let n = 0;
  if (!activeDay(d)) d.setDate(d.getDate() - 1);
  while (activeDay(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------------- utilità UI ----------------
let toastT;
function toast(msg) {
  let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}
function applySettings() {
  if (S.set.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.set.theme;
  document.documentElement.style.setProperty('--fs-read', S.set.fs + 'px');
}
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(arr, r = Math.random) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const perm = n => shuffle([...Array(n).keys()]);
function subjStats(sid) {
  const s = SUB[sid]; const done = s.topics.filter(t => t.ok);
  const studied = done.filter(t => S.studied[t.id]).length;
  let a = 0, c = 0;
  for (const [id, r] of Object.entries(S.q)) { if (qSubject(id) === sid) { a += r[0]; c += r[1]; } }
  return { studied, total: done.length, a, c };
}
function qSubject(id) {
  if (id[0] !== 'm') return id.split('-')[0];
  if (QI) { const q = QI.get(id); return q ? q.s : null; }
  return null;
}
const hbar = (p, cls = '') => `<span class="hb ${cls}"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></span>`;
function topicLink(id) { const x = TOP[id]; return x ? `<a href="#/t/${id}">${esc(x.s.breve)} ${x.t.n} · ${esc(x.t.titolo)}</a>` : ''; }
function fmtDate(ts) { return new Date(ts).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }); }
function fmtDur(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); }
const panel = (title, body, aside = '') => `<div class="panel"><div class="hd"><b>${title}</b>${aside ? `<span>${aside}</span>` : ''}</div>${body}</div>`;
function ytab(my) {
  const mx = Math.max(0, ...my);
  const cls = v => !v ? 'z' : v >= Math.max(3, Math.ceil(mx * 0.75)) ? 'h' : '';
  return `<table class="ytab"><tr>${C.totals.anni.map(y => `<td>${String(y).slice(2)}</td>`).join('')}</tr><tr>${C.totals.anni.map((y, i) => `<td class="${cls(my[i] || 0)}" title="${y}: ${my[i] || 0}">${my[i] || '·'}</td>`).join('')}</tr></table>`;
}
function examDays() { if (!S.plan?.exam) return null; const d = dayNum(new Date(S.plan.exam + 'T12:00:00')) - dayNum(); return d >= 0 ? d : null; }
const examYear = () => new Date().getFullYear() + (new Date().getMonth() > 6 ? 1 : 0);
function totals() {
  const ans = Object.values(S.q);
  return { a: ans.reduce((x, r) => x + r[0], 0), c: ans.reduce((x, r) => x + r[1], 0), err: ans.filter(r => r[3] === 0).length, studied: ALL_TOPICS.filter(t => S.studied[t.id]).length, due: Object.values(S.fc).filter(x => x.d <= dayNum()).length };
}

// ---------------- barra in alto e riga di stato ----------------
function renderTop(route) {
  const tab = route.split('/')[0];
  const area = { '': 'home', materie: 'materie', m: 'materie', t: 'materie', r: 'materie', cerca: 'materie', quiz: 'quiz', sessione: loadSession()?.kind === 'sim' ? 'sim' : 'quiz', simulazioni: 'sim', prove: 'sim', risultato: 'sim', flashcard: 'fc', errori: 'err', statistiche: 'stat', piano: 'piano', concorso: 'concorso', fonti: 'fonti', impostazioni: 'imp' }[tab] || 'home';
  const T = totals();
  const on = k => area === k ? ' class="on"' : '';
  topEl.innerHTML = `<a class="brand" href="#/">FreeSSM</a>
    <nav class="tabs"><a href="#/"${on('home')}>Panoramica</a><a href="#/materie"${on('materie')}>Materie</a><a href="#/quiz"${on('quiz')}>Quiz</a><a href="#/simulazioni"${on('sim')}>Simulazioni</a><a href="#/flashcard"${on('fc')}>Flashcard${T.due ? ` <span class="n">${T.due}</span>` : ''}</a><a href="#/errori"${on('err')}>Errori${T.err ? ` <span class="n">${T.err}</span>` : ''}</a><a href="#/statistiche"${on('stat')}>Statistiche</a><a href="#/piano"${on('piano')}>Piano</a></nav>
    <div class="right"><input class="search" id="q-search" type="search" placeholder="Cerca negli appunti" value="${esc(route.startsWith('cerca/') ? decodeURIComponent(route.slice(6)) : '')}">
      <div class="more"><a href="#/concorso"${on('concorso')}>Il concorso</a><a href="#/fonti"${on('fonti')}>Fonti</a><a href="#/impostazioni"${on('imp')}>Impostazioni</a></div></div>`;
  const inp = $('#q-search');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && inp.value.trim()) location.hash = '#/cerca/' + encodeURIComponent(inp.value.trim()); });
  const ed = examDays(), d = daily(), st = streak();
  stripEl.innerHTML = `
    <span>${ed != null ? `Concorso SSM: <b>${new Date(S.plan.exam + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}</b> · mancano <b>${plural(ed, 'giorno', 'giorni')}</b>` : `Concorso <b>SSM ${examYear()}</b> · data non ancora fissata · <a href="#/piano">imposta la data</a>`}</span>
    <span>Argomenti letti <b>${T.studied} / ${ALL_TOPICS.length}</b></span>
    <span>Quiz oggi <b>${d.q} / ${S.set.goal}</b></span>
    <span>Corrette <b>${T.a ? pct(T.c, T.a) + '%' : '—'}</b>${T.a ? ` su ${nf(T.a)}` : ''}</span>
    <span>Flashcard da ripassare <b>${T.due}</b></span>
    <span>Giorni di fila <b>${st}</b></span>`;
}

// ---------------- router ----------------
let timer = null, keyHandler = null;
function route() {
  clearInterval(timer); timer = null; keyHandler = null;
  main.onclick = null; main.onchange = null;
  const h = decodeURI(location.hash.replace(/^#\/?/, ''));
  const [p0, p1, p2] = h.split('/');
  renderTop(h);
  window.scrollTo(0, 0);
  const views = {
    '': viewHome, materie: viewSubjects, m: () => viewSubject(p1), t: () => viewTopic(p1, p2), r: () => viewRipasso(p1),
    quiz: viewQuizBuilder, sessione: viewSession, simulazioni: viewSims, risultato: () => viewResult(p1),
    flashcard: () => viewFlash(p1), prove: () => viewOldYear(p1), errori: viewErrors, statistiche: viewStats, piano: viewPlan,
    concorso: viewExamInfo, fonti: viewSources, impostazioni: viewSettings, cerca: () => viewSearch(h.slice(6))
  };
  const v = views[p0] || viewHome;
  Promise.resolve(v()).catch(err => { page(`<div class="ph"><h1>Errore</h1><p class="sub">${esc(err.message)}</p></div>`); console.error(err); });
}
window.addEventListener('hashchange', route);
document.addEventListener('keydown', e => {
  if (keyHandler && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) keyHandler(e);
});
function page(html, cls = '') { main.innerHTML = `<div class="page ${cls}">${html}</div>`; }
const head = (title, sub = '', crumb = '') => `<div class="ph">${crumb ? `<div class="crumb">${crumb}</div>` : ''}<h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>`;

// ---------------- tabella materie (panoramica e «Materie») ----------------
let SORT = 'peso';
function subjectsTable(full) {
  const rows = C.subjects.map(s => ({ s, ...subjStats(s.id) }));
  const key = { nome: r => r.s.breve, top: r => -r.total, letti: r => -pct(r.studied, r.total), risp: r => -r.a, corr: r => r.a ? -r.c / r.a : 1, peso: r => -r.s.peso, ordine: r => C.subjects.indexOf(r.s) }[SORT] || (r => -r.s.peso);
  rows.sort((a, b) => { const x = key(a), y = key(b); return typeof x === 'string' ? x.localeCompare(y) : x - y; });
  const th = (k, l, cls = '') => `<th class="sort ${cls} ${SORT === k ? 'on' : ''}" data-sort="${k}">${l}</th>`;
  const mx = Math.max(...C.subjects.map(s => s.peso || 0));
  return `<table class="t"><thead><tr>${th('nome', 'Materia')}${th('top', 'Argomenti', 'num')}${th('letti', 'Letti', 'num')}${th('risp', 'Risposte', 'num hide-s')}${th('corr', 'Corrette', 'num')}${th('peso', `Domande SSM ${YRANGE}`, 'num')}<th class="hide-s">Peso nella prova</th>${full ? '<th class="hide-s">PDF</th>' : ''}</tr></thead><tbody>
    ${rows.map(r => `<tr class="click" data-href="#/m/${r.s.id}"><td class="n"><a href="#/m/${r.s.id}">${esc(full ? r.s.nome : r.s.breve)}</a></td><td class="num">${r.total}</td><td class="num">${r.studied}</td><td class="num hide-s">${nf(r.a)}</td><td class="num">${r.a ? pct(r.c, r.a) + '%' : '—'}</td><td class="num">${r.s.peso}</td>
      <td class="hide-s"><div class="hbw">${hbar(100 * r.s.peso / mx)}<span class="v">${(100 * r.s.peso / MIN_TOT).toFixed(1).replace('.', ',')}%</span></div></td>
      ${full ? `<td class="hide-s nowrap"><a href="${r.s.manuale}" target="_blank" onclick="event.stopPropagation()">Manuale</a> · <a href="${r.s.eserciziario}" target="_blank" onclick="event.stopPropagation()">Eserciziario</a></td>` : ''}</tr>`).join('')}
  </tbody></table>`;
}
function tableClicks(e, redraw) {
  const s = e.target.closest('th[data-sort]'); if (s) { SORT = s.dataset.sort; redraw(); return true; }
  const r = e.target.closest('tr[data-href]'); if (r && !e.target.closest('a,button')) { location.hash = r.dataset.href; return true; }
  return false;
}

// ---------------- PANORAMICA ----------------
function days7() {
  const days = [...Array(7).keys()].reverse().map(k => { const d = new Date(); d.setDate(d.getDate() - k); const x = S.daily[dayKey(d)] || {}; return { d, v: (x.q || 0) + (x.fc || 0) }; });
  const mx = Math.max(10, ...days.map(x => x.v));
  return `<div class="days">${days.map((x, i) => `<div class="${i === 6 ? 'today' : ''}" title="${x.v} attività"><span>${x.v || ''}</span><i class="${x.v ? '' : 'z'}" style="height:${Math.max(3, 52 * x.v / mx)}px"></i>${x.d.toLocaleDateString('it-IT', { weekday: 'short' }).replace('.', '')}</div>`).join('')}</div>`;
}
function bestOf(y) { const done = S.sims.filter(h => h.meta === 'y' + y); return done.length ? Math.max(...done.map(d => d.score)) : null; }
function bestOld(y, k) { const done = S.sims.filter(h => h.meta === `o${y}-${k}`); return done.length ? done.reduce((b, d) => (d.score / d.n > b.score / b.n ? d : b)) : null; }
function viewHome() {
  const T = totals(), d = daily();
  const sess = loadSession();
  const last = S.last && TOP[S.last] ? TOP[S.last] : null;
  const planned = planNext();
  let next;
  if (sess && !sess.done) next = `<div class="next"><div><div class="k">Sessione in corso</div><div class="t"><a href="#/sessione">${esc(sess.title)}</a></div><div class="k">Domanda ${sess.cur + 1} di ${sess.items.length}</div></div><div class="acts"><a class="btn pri" href="#/sessione">Riprendi</a></div></div>`;
  else {
    const x = last || planned || TOP[[...C.subjects].sort((a, b) => b.peso - a.peso)[0].topics[0].id];
    const k = last ? 'Riprendi da dove eri' : planned ? 'Prossimo argomento del piano' : 'Per iniziare: la materia più chiesta';
    next = `<div class="next"><div><div class="k">${k}</div><div class="t"><a href="#/t/${x.t.id}">${esc(x.s.breve)} ${x.t.n} · ${esc(x.t.titolo)}</a></div><div class="k">circa ${Math.max(3, Math.round(x.t.words / 180))} minuti · ${x.t.nq} quiz · ${plural(x.t.nmin || 0, 'domanda', 'domande')} SSM ${YRANGE}</div></div>
      <div class="acts"><button class="btn" data-quiz="${x.t.id}">Quiz</button><a class="btn pri" href="#/t/${x.t.id}">Apri appunti</a></div></div>`;
  }
  const plan = planForToday();
  const draw = () => page(`
    <div class="cols2"><div>
      <div class="panel">${next}</div>
      ${panel('Materie', subjectsTable(false), 'clic sull\'intestazione per ordinare')}
      <p class="note">${C.totals.done} argomenti · ${nf(C.totals.words)} parole di appunti · ${nf(C.totals.questions)} quiz con spiegazione · ${nf(C.totals.ministeriali)} domande ministeriali ${YRANGE} · ${nf(C.totals.flashcards)} flashcard · PDF di ogni argomento e materia.</p>
    </div><div>
      ${panel('Oggi', `<div class="kv"><div><div class="k">Quiz</div><div class="v">${d.q}<span class="muted" style="font-size:15px;font-weight:400"> / ${S.set.goal}</span></div></div><div><div class="k">Flashcard da fare</div><div class="v">${T.due}</div></div><div><div class="k">Errori</div><div class="v">${T.err}</div></div></div>
        ${plan ? `<div style="border-top:1px solid var(--line2)">${plan}</div>` : `<div class="empty" style="border-top:1px solid var(--line2)">Nessun piano di studio. <a href="#/piano">Crea il piano</a>: indichi la data del concorso e le ore al giorno, FreeSSM distribuisce i ${ALL_TOPICS.length} argomenti.</div>`}`)}
      ${panel('Allenamento', `<table class="t"><tbody>
        <tr><td>20 domande miste<div class="small muted">spiegazione dopo ogni risposta</div></td><td class="r"><button class="btn sm" data-act="quick20">Avvia</button></td></tr>
        <tr><td>20 domande ministeriali<div class="small muted">dalle prove ${YRANGE}</div></td><td class="r"><button class="btn sm" data-act="quickMin">Avvia</button></td></tr>
        <tr><td>Simulazione della settimana<div class="small muted">140 quesiti · 210 minuti</div></td><td class="r"><a class="btn sm" href="#/simulazioni">Apri</a></td></tr>
        <tr><td>Errori da ripassare <span class="muted">(${T.err})</span></td><td class="r"><a class="btn sm" href="#/errori">Apri</a></td></tr>
        <tr><td>Flashcard di oggi <span class="muted">(${T.due})</span></td><td class="r"><a class="btn sm" href="#/flashcard">Apri</a></td></tr></tbody></table>`)}
      ${panel('Prove ufficiali', `<table class="t"><thead><tr><th>Prova</th><th class="num">Miglior punteggio</th><th></th></tr></thead><tbody>${C.totals.anni.slice().reverse().map(y => { const b = bestOf(y); return `<tr><td class="n">SSM ${y}</td><td class="num">${b != null ? `<b>${fmt1(b)}</b>` : '<span class="muted">non svolta</span>'}</td><td class="r"><button class="btn sm" data-year="${y}">Simula</button></td></tr>`; }).join('')}</tbody></table>`, '140 quesiti · 210 minuti')}
      ${panel('Ultimi 7 giorni', days7(), 'domande e flashcard')}
    </div></div>`);
  draw();
  main.onclick = async e => {
    if (tableClicks(e, draw)) return;
    const y = e.target.closest('[data-year]');
    if (y) { await needQ(); return startYear(+y.dataset.year, 'exam'); }
    const qz = e.target.closest('[data-quiz]');
    if (qz) { await needQ(); return startTopicQuiz(qz.dataset.quiz, false); }
    const b = e.target.closest('[data-act]'); if (!b) return;
    await needQ();
    if (b.dataset.act === 'quick20') startSession({ kind: 'quiz', mode: 'train', title: '20 domande miste', ids: pick({ src: 'both', subs: null, filter: 'all', n: 20 }) });
    if (b.dataset.act === 'quickMin') startSession({ kind: 'quiz', mode: 'train', title: '20 domande ministeriali', ids: pick({ src: 'min', subs: null, filter: 'all', n: 20 }) });
  };
}

// ---------------- MATERIE ----------------
function viewSubjects() {
  const draw = () => page(head('Materie', `${C.subjects.length} materie e ${C.totals.topics} argomenti. «Domande SSM» conta le domande delle prove ufficiali ${YRANGE} che riguardano ogni materia; il peso è la loro quota sul totale.`) + panel('Tutte le materie', subjectsTable(true), 'clic sull\'intestazione per ordinare'));
  draw();
  main.onclick = e => tableClicks(e, draw);
}

async function viewSubject(sid) {
  const s = SUB[sid]; if (!s) return viewSubjects();
  const st = subjStats(sid);
  const nq = s.topics.reduce((a, t) => a + t.nq, 0);
  const mxT = Math.max(1, ...s.topics.map(x => x.nmin || 0));
  const rows = s.topics.map(t => {
    if (!t.ok) return `<tr><td class="ix">${t.n}</td><td class="muted">${esc(t.titolo)} <span class="tag">in preparazione</span></td><td></td><td></td><td class="num">${t.nmin || ''}</td><td></td><td></td><td></td></tr>`;
    let a = 0, c = 0;
    for (const [id, r] of Object.entries(S.q)) if (id.startsWith(t.id + '-')) { a += r[0]; c += r[1]; }
    return `<tr class="click" data-href="#/t/${t.id}"><td class="ix">${t.n}</td><td class="n"><a href="#/t/${t.id}">${esc(t.titolo)}</a>${t.extra ? ' <span class="tag">integrazione</span>' : ''}</td>
      <td class="num hide-s">${Math.max(3, Math.round(t.words / 180))} min</td><td class="num">${t.nq}</td><td class="num">${t.nmin ? `<b>${t.nmin}</b>` : '<span class="muted">0</span>'}</td>
      <td class="num">${a ? pct(c, a) + '%' : '—'}</td><td>${S.studied[t.id] ? '<span class="yes">✓ letto</span>' : ''}</td>
      <td class="hide-s"><a href="${t.pdf}" target="_blank" onclick="event.stopPropagation()">PDF</a></td></tr>`;
  }).join('');
  page(`<div class="shead"><div>${head(esc(s.nome), `${st.total} argomenti · ${nf(nq)} quiz FreeSSM · ${s.peso} domande nelle prove ${YRANGE} (${(100 * s.peso / MIN_TOT).toFixed(1).replace('.', ',')}% del totale)`, '<a href="#/materie">Materie</a>')}</div>
      <div class="acts" style="margin-bottom:16px"><button class="btn pri" data-act="quiz">Quiz sulla materia</button><button class="btn" data-act="min">Solo ministeriali</button><a class="btn" href="#/r/${sid}">Ripasso lampo</a><a class="btn" href="#/flashcard/${sid}">Flashcard</a><a class="btn" href="${s.manuale}" target="_blank">Manuale PDF</a><a class="btn" href="${s.eserciziario}" target="_blank">Eserciziario PDF</a></div></div>
    <div class="cols-eq">
      ${panel('Domande SSM per anno', `${ytab(s.my || [])}<div class="pad small muted">In media ${fmt1(s.peso / C.totals.anni.length)} domande per prova. In rosso gli anni con più domande.</div>`, `${s.peso} in totale`)}
      ${panel('Argomenti più chiesti', `<table class="t"><tbody>${s.topics.filter(t => t.nmin).sort((a, b) => b.nmin - a.nmin).slice(0, 6).map(t => `<tr class="click" data-href="#/t/${t.id}"><td class="ix">${t.n}</td><td><a href="#/t/${t.id}" style="color:var(--fg)">${esc(t.titolo)}</a></td><td style="width:110px">${hbar(100 * t.nmin / mxT)}</td><td class="num"><b>${t.nmin}</b></td></tr>`).join('')}</tbody></table>`)}
    </div>
    <div class="panel"><div class="kv"><div><div class="k">Argomenti letti</div><div class="v">${st.studied} / ${st.total}</div></div><div><div class="k">Risposte date</div><div class="v">${nf(st.a)}</div></div><div><div class="k">Corrette</div><div class="v">${st.a ? pct(st.c, st.a) + '%' : '—'}</div></div><div><div class="k">Flashcard</div><div class="v">${nf(s.topics.reduce((a, t) => a + (t.nf || 0), 0))}</div></div></div></div>
    ${panel('Argomenti', `<table class="t"><thead><tr><th class="r">N.</th><th>Argomento</th><th class="num hide-s">Lettura</th><th class="num">Quiz</th><th class="num">Domande SSM</th><th class="num">Corrette</th><th>Stato</th><th class="hide-s">PDF</th></tr></thead><tbody>${rows}</tbody></table>`, `«Domande SSM»: quesiti delle prove ${YRANGE} sull'argomento`)}`);
  main.onclick = async e => {
    if (tableClicks(e, () => {})) return;
    const b = e.target.closest('[data-act]'); if (!b) return;
    await needQ();
    const src = b.dataset.act === 'min' ? 'min' : 'both';
    const ids = pick({ src, subs: [sid], filter: 'all', n: 30 });
    if (!ids.length) return toast('Nessuna domanda disponibile');
    startSession({ kind: 'quiz', mode: 'train', title: `${s.breve}: ${ids.length} domande`, ids });
  };
}

// ---------------- ARGOMENTO ----------------
let PRI = null;
function priority(t) {
  if (!PRI) { const v = ALL_TOPICS.map(x => x.nmin || 0).sort((a, b) => b - a); PRI = { hi: v[Math.floor(v.length * 0.2)] || 1, mid: v[Math.floor(v.length * 0.55)] || 1 }; }
  const n = t.nmin || 0;
  if (n === 0) return ['raramente chiesto', ''];
  if (n >= PRI.hi) return ['alta', 'h'];
  if (n >= PRI.mid) return ['media', 'm'];
  return ['bassa', ''];
}
const srcLabel = q => q.old ? `SSM ${q.y} · ${q.p} · n. ${q.n}` : `SSM ${q.y} · n. ${q.n}`;
function minItem(q) {
  const opts = q.o.map((o, k) => `<li class="${k === q.a ? 'ok' : ''}"><span class="l">${LET[k]}</span><span>${o}${k === q.a ? ' <span class="tag ok">risposta ufficiale</span>' : ''}</span></li>`).join('');
  return `<details class="minq"><summary><span class="tag">${esc(srcLabel(q))}</span>${q.x ? '<span class="tag bad">neutralizzata</span> ' : ''}${q.q}</summary><ul class="minopts">${opts}</ul>${q.e ? `<div class="expl"><div class="h">Commento</div>${q.e}</div>` : ''}</details>`;
}
function startTopicQuiz(id, onlyMin) {
  const t = TOP[id].t;
  const mq = FS.min.filter(q => q.t === id && !q.img).map(q => q.id);
  const ids = onlyMin ? shuffle(mq) : shuffle([...FS.q.filter(q => q.t === id).map(q => q.id), ...mq]);
  startSession({ kind: 'quiz', mode: 'train', title: `${t.n}. ${t.titolo}${onlyMin ? ' · ministeriali' : ''}`, ids });
}
async function viewTopic(id, hl) {
  const x = TOP[id]; if (!x || !x.t.ok) return viewSubjects();
  page('<p class="muted">Caricamento…</p>');
  await needTopics(x.s.id);
  const d = FS.topics[x.s.id][id];
  const { t, s, i } = x;
  const prev = s.topics.slice(0, i).reverse().find(z => z.ok), next = s.topics.slice(i + 1).find(z => z.ok);
  const mins = Math.max(3, Math.round(t.words / 180));
  S.visited[id] = Date.now(); S.last = id; save();
  const toc = d.toc.filter(h => h.d === 2).map(h => `<a href="#" data-goto="${h.id}">${esc(h.t)}</a>`).join('');
  const studiedBtn = () => S.studied[id] ? '✓ Letto' : 'Segna come letto';
  const [pl, pc] = priority(t);
  const rank = s.topics.filter(z => (z.nmin || 0) > (t.nmin || 0)).length + 1;
  const ric = d.ricorda.filter(r => r.k === 'ricorda'), trap = d.ricorda.filter(r => r.k === 'attenzione');
  const recap = ric.length || trap.length ? `<section class="recap"><h2 class="recap-t" id="riepilogo">Da ricordare</h2>
      ${ric.length ? `<div class="recap-part">${ric.map(r => r.h).join('')}</div>` : ''}
      ${trap.length ? `<div class="recap-part trap"><h4>Trappole da quiz</h4>${trap.map(r => r.h).join('')}</div>` : ''}</section>` : '';
  const tree = s.topics.map(z => `<a href="#/t/${z.id}" class="${z.id === id ? 'on' : ''} ${S.studied[z.id] ? 'read' : ''}"><span class="i">${z.n}</span><span class="t">${esc(z.titolo)}</span><span class="c">${z.nmin || ''}</span></a>`).join('');
  main.innerHTML = `<div class="page" style="max-width:1560px"><div class="reader">
    <nav class="tree panel"><div class="hd"><b><a href="#/m/${s.id}" style="color:var(--fg)">${esc(s.breve)}</a></b><span>domande SSM</span></div>${tree}</nav>
    <div><article class="art">
      <div class="crumb"><a href="#/materie">Materie</a> / <a href="#/m/${s.id}">${esc(s.nome)}</a> / argomento ${t.n}</div>
      <h1>${esc(t.titolo)}</h1>
      <div class="meta">circa ${mins} minuti di lettura · ${t.nq} quiz · ${t.nf || 0} flashcard · ${plural(t.nmin || 0, 'domanda', 'domande')} nelle prove ${YRANGE}${t.agg ? ` · aggiornato a ${new Date(t.agg + '-15').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}` : ''}</div>
      <div class="acts">
        <button class="btn pri" data-act="quiz" ${t.nq + t.nmin ? '' : 'disabled'}>Quiz sull'argomento (${t.nq + (t.nmin || 0)})</button>
        ${t.nmin ? `<button class="btn" data-act="minquiz">Domande SSM (${t.nmin})</button>` : ''}
        ${t.nf ? `<a class="btn" href="#/flashcard/${id}">Flashcard</a>` : ''}
        <button class="btn ${S.studied[id] ? 'on' : ''}" data-act="studied">${studiedBtn()}</button>
        <a class="btn" href="${t.pdf}" target="_blank">PDF</a>
      </div>
      ${d.focus ? `<aside class="focus"><div class="h">Cosa chiede il concorso</div>${d.focus}</aside>` : ''}
      <div class="content" id="topic-body">${d.html}${recap}</div>
      <section class="minsec" id="ssm"><div class="sec-h">Le domande delle prove ufficiali su questo argomento</div><div id="min-list"><p class="muted">Caricamento…</p></div></section>
      ${d.fonti.length ? `<div class="fonti-l"><b>Fonti</b><ul>${d.fonti.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
      <div class="notes"><div class="sec-h">Le tue note</div><textarea id="note" placeholder="Appunti, dubbi, collegamenti: restano salvati su questo computer.">${esc(S.notes[id] || '')}</textarea></div>
    </article>
    <div class="pager">${prev ? `<a href="#/t/${prev.id}"><small>Precedente</small>${prev.n}. ${esc(prev.titolo)}</a>` : '<span></span>'}${next ? `<a class="next" href="#/t/${next.id}"><small>Successivo</small>${next.n}. ${esc(next.titolo)}</a>` : '<span></span>'}</div></div>
    <aside class="side">
      ${panel('Nel concorso', `${ytab(t.my || [])}<div class="pad">Priorità <span class="prio ${pc}">${pl}</span>${t.nmin ? `: ${rank}° argomento più chiesto di ${esc(s.breve.toLowerCase())} su ${s.topics.length}.` : '.'}${t.nmin ? `<div style="margin-top:10px"><button class="btn" data-act="minquiz" style="width:100%">Allenati sulle ${t.nmin} domande</button></div>` : ''}</div>`, plural(t.nmin || 0, 'domanda', 'domande'))}
      ${toc ? panel('In questa pagina', `<nav class="toc">${toc}${recap ? '<a href="#" data-goto="riepilogo"><b>Da ricordare</b></a>' : ''}${t.nmin ? '<a href="#" data-goto="ssm">Domande delle prove</a>' : ''}</nav>`) : ''}
    </aside></div></div>`;
  $('#note').addEventListener('input', e => { S.notes[id] = e.target.value; save(); });
  $('.tree a.on')?.scrollIntoView({ block: 'nearest' });
  if (hl) highlight($('#topic-body'), decodeURIComponent(hl));
  needQ().then(() => {
    const qs = FS.min.filter(q => q.t === id && !q.old).sort((a, b) => b.y - a.y || a.n - b.n);
    const olds = FS.min.filter(q => q.t === id && q.old).sort((a, b) => b.y - a.y || a.k.localeCompare(b.k) || a.n - b.n);
    const el = $('#min-list'); if (!el) return;
    el.innerHTML = (qs.length ? `<p class="small muted" style="margin:0 0 8px">${plural(qs.length, 'domanda', 'domande')}, dalla più recente. Apri una domanda per vedere la risposta ufficiale e il commento.</p>${qs.map(minItem).join('')}`
      : '<p class="muted">Nessuna domanda delle prove recenti collegata direttamente a questo argomento.</p>') +
      (olds.length ? `<div class="sec-h" style="font-size:16px;margin-top:22px">Prove ${OLDRANGE} (formato precedente, 4 opzioni) <span class="muted" style="font-weight:400;font-size:14px">· ${olds.length} · collegamento automatico</span></div>${olds.map(minItem).join('')}` : '');
  });
  main.onclick = async e => {
    const g = e.target.closest('[data-goto]');
    if (g) { e.preventDefault(); const el = document.getElementById(g.dataset.goto); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 60, behavior: 'smooth' }); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'studied') {
      if (S.studied[id]) delete S.studied[id]; else { S.studied[id] = Date.now(); daily().t++; toast('Argomento segnato come letto'); }
      save(); b.classList.toggle('on', !!S.studied[id]); b.innerHTML = studiedBtn(); renderTop('t/' + id);
      $('.tree a.on')?.classList.toggle('read', !!S.studied[id]);
    }
    if (b.dataset.act === 'quiz' || b.dataset.act === 'minquiz') { await needQ(); startTopicQuiz(id, b.dataset.act === 'minquiz'); }
  };
}
function highlight(root, term) {
  if (!term || term.length < 3) return;
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) if (re.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
  let first = null;
  for (const n of nodes.slice(0, 80)) {
    const span = document.createElement('span');
    span.innerHTML = esc(n.nodeValue).replace(new RegExp(esc(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`);
    n.parentNode.replaceChild(span, n); if (!first) first = span;
  }
  if (first) setTimeout(() => first.scrollIntoView({ block: 'center' }), 50);
}

// ---------------- RIPASSO LAMPO ----------------
async function viewRipasso(sid) {
  const s = SUB[sid]; if (!s) return viewSubjects();
  page('<p class="muted">Caricamento…</p>');
  await needTopics(sid);
  const T = FS.topics[sid];
  const parts = s.topics.filter(t => t.ok && T[t.id]?.ricorda.length).map(t =>
    `<h3><a href="#/t/${t.id}" style="color:inherit">${t.n}. ${esc(t.titolo)}</a></h3>` +
    T[t.id].ricorda.map(r => `<aside class="box box-${r.k}"><div class="box-t">${r.k === 'ricorda' ? 'Da ricordare' : 'Trappole da quiz'}</div>${r.h}</aside>`).join('')).join('');
  page(head('Ripasso lampo', `Tutti i punti «Da ricordare» e le trappole da quiz di ${esc(s.nome.toLowerCase())} in un'unica pagina: per gli ultimi giorni prima del concorso.`, `<a href="#/materie">Materie</a> / <a href="#/m/${sid}">${esc(s.nome)}</a>`) +
    `<div class="art"><div class="content">${parts || '<p class="muted">Nessun riquadro disponibile.</p>'}</div></div>`, 'narrow');
}

// ---------------- selezione domande ----------------
// fonti: own = FreeSSM, min = prove 2017–2026, old = prove 2014–2016, both = FreeSSM + 2017–2026, all = tutto
function pool(src) {
  const a = [];
  if (['own', 'both', 'all'].includes(src)) a.push(...FS.q);
  if (['min', 'both', 'all'].includes(src)) a.push(...FS.min.filter(q => !q.old && !q.img && q.s));
  if (['old', 'all'].includes(src)) a.push(...FS.min.filter(q => q.old && !q.x && !q.img && q.s));
  return a;
}
function pick({ src, subs, filter, n, topics }) {
  let p = pool(src);
  if (subs && subs.length) p = p.filter(q => subs.includes(q.s));
  if (topics && topics.length) p = p.filter(q => topics.includes(q.t));
  if (filter === 'new') p = p.filter(q => !S.q[q.id]);
  if (filter === 'wrong') p = p.filter(q => S.q[q.id] && S.q[q.id][3] === 0);
  if (filter === 'flag') p = p.filter(q => S.flag[q.id]);
  return shuffle(p).slice(0, n).map(q => q.id);
}

// ---------------- QUIZ ----------------
async function viewQuizBuilder() {
  await needQ();
  const st = S.quizCfg || (S.quizCfg = { src: 'both', subs: [], filter: 'all', n: 20, mode: 'train' });
  const segs = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-k="${k}" data-v="${v}" class="${String(st[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const avail = () => pick({ ...st, n: 1e6 }).length;
  const draw = () => {
    page(head('Quiz', 'Componi la sessione. In «Allenamento» vedi subito la risposta giusta e la spiegazione; in «Esame a tempo» la correzione arriva alla fine, con il punteggio del concorso (+1, −0,25, 0).') + `
      <div class="panel"><div class="hd"><b>Impostazioni</b></div><table class="t"><tbody>
        <tr><td style="width:180px" class="n">Fonte</td><td>${segs('src', [['both', `FreeSSM + prove ${YRANGE}`], ['own', 'FreeSSM con spiegazione'], ['min', `Prove ${YRANGE}`], ...(OLDY.length ? [['old', `Prove ${OLDRANGE} (4 opzioni)`], ['all', 'Tutte']] : [])])}</td></tr>
        <tr><td class="n">Quali domande</td><td>${segs('filter', [['all', 'Tutte'], ['new', 'Mai fatte'], ['wrong', 'Sbagliate l\'ultima volta'], ['flag', 'Segnalate']])}</td></tr>
        <tr><td class="n">Numero</td><td>${segs('n', [[10, '10'], [20, '20'], [30, '30'], [50, '50'], [100, '100']])}</td></tr>
        <tr><td class="n">Modalità</td><td>${segs('mode', [['train', 'Allenamento'], ['exam', 'Esame a tempo']])}</td></tr>
      </tbody></table></div>
      ${panel('Materie', `<div class="cols">${C.subjects.map(s => `<label class="chk"><input type="checkbox" data-sub="${s.id}" ${st.subs.includes(s.id) ? 'checked' : ''}> ${esc(s.breve)}</label>`).join('')}</div>`, 'nessuna selezionata = tutte')}
      <div class="acts"><button class="btn pri lg" data-act="go">Inizia</button><span class="muted">${nf(avail())} domande disponibili con questi filtri</span></div>`, 'narrow');
  };
  draw();
  main.onclick = e => {
    const sg = e.target.closest('[data-k]');
    if (sg) { const k = sg.dataset.k; st[k] = k === 'n' ? +sg.dataset.v : sg.dataset.v; save(); draw(); return; }
    if (e.target.closest('[data-act="go"]')) {
      const ids = pick({ ...st });
      if (!ids.length) return toast('Nessuna domanda con questi filtri');
      const subsTxt = st.subs.length ? st.subs.map(x => SUB[x].breve).join(', ') : 'tutte le materie';
      startSession({ kind: 'quiz', mode: st.mode, title: `Quiz: ${subsTxt}`, ids, time: st.mode === 'exam' ? ids.length * 90 : 0 });
    }
  };
  main.onchange = e => {
    const c = e.target.closest('[data-sub]'); if (!c) return;
    st.subs = $$('[data-sub]').filter(x => x.checked).map(x => x.dataset.sub); save(); draw();
  };
}

// ---------------- SESSIONE (quiz e simulazioni) ----------------
let SESS = null;
function loadSession() { if (SESS) return SESS; try { SESS = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { SESS = null; } return SESS; }
function saveSession() { try { localStorage.setItem(SKEY, JSON.stringify(SESS)); } catch (e) { } }
function startSession({ kind, mode, title, ids, time = 0, meta = {} }) {
  const cur = loadSession();
  if (cur && !cur.done && cur.ans.some(a => a != null) && !confirm(`C'è una sessione in corso («${cur.title}»). Vuoi abbandonarla e iniziarne una nuova?`)) return;
  if (!ids.length) return toast('Nessuna domanda disponibile');
  SESS = {
    id: Date.now().toString(36), kind, mode, title, meta, t0: Date.now(), time, used: 0, done: false, cur: 0, run: 0, best: 0,
    items: ids.map(id => ({ id, p: perm(QI.get(id).o.length) })), ans: ids.map(() => null), rev: ids.map(() => false), flag: ids.map(() => false)
  };
  saveSession();
  if (location.hash === '#/sessione') route(); else location.hash = '#/sessione';
}
function startYear(yr, m) {
  const ids = FS.min.filter(q => q.y === yr && !q.img).sort((a, b) => a.n - b.n).map(q => q.id);
  const ex = m === 'exam';
  startSession({ kind: ex ? 'sim' : 'quiz', mode: m, title: `Prova ufficiale SSM ${yr}`, ids, time: ex ? ids.length * 90 : 0, meta: 'y' + yr });
}
function startOld(yr, k, m) {
  const part = (C.totals.parti[yr] || []).find(p => p.k === k);
  const ids = FS.min.filter(q => q.old && q.y === yr && q.k === k && !q.x && !q.img).sort((a, b) => a.n - b.n).map(q => q.id);
  const ex = m === 'exam';
  startSession({ kind: ex ? 'sim' : 'quiz', mode: m, title: `Prova SSM ${yr} · ${part ? part.p : ''}`, ids, time: ex ? ids.length * 90 : 0, meta: `o${yr}-${k}` });
}
function remaining() { return SESS.time ? SESS.time - SESS.used - (SESS.resumeAt ? (Date.now() - SESS.resumeAt) / 1000 : 0) : 0; }
async function viewSession() {
  await needQ();
  loadSession();
  if (!SESS || SESS.done) { page(head('Nessuna sessione in corso') + `<div class="panel empty"><a href="#/quiz">Componi un quiz</a> o <a href="#/simulazioni">avvia una simulazione</a>.</div>`, 'narrow'); return; }
  SESS.resumeAt = Date.now();
  const exam = SESS.mode === 'exam';
  const draw = () => {
    const i = SESS.cur, it = SESS.items[i], q = QI.get(it.id);
    const a = SESS.ans[i], rev = !exam && SESS.rev[i];
    const correctK = it.p.indexOf(q.a);
    const opts = it.p.map((oi, k) => {
      let cls = '', mk = '';
      if (rev) { if (k === correctK) { cls = 'ok'; mk = '<span class="mk">✓ corretta</span>'; } else if (k === a) { cls = 'ko'; mk = '<span class="mk">✗ tua risposta</span>'; } }
      else if (k === a) cls = 'sel';
      return `<li class="${cls}" data-k="${k}"><span class="l">${LET[k]}</span><span class="ot">${q.o[oi]}</span>${mk}</li>`;
    }).join('');
    const subj = q.s && SUB[q.s] ? `<span class="tag">${esc(SUB[q.s].breve)}</span>` : '';
    const src = q.y ? `<span class="tag acc">Prova ufficiale ${esc(srcLabel(q))}</span>` : `<span class="tag">FreeSSM</span>`;
    const good = a === correctK;
    const expl = rev ? `<div class="verdict ${good ? 'good' : 'bad'}">${good ? 'Risposta corretta' : `Risposta errata: la corretta è la ${LET[correctK]}`}</div>
      <div class="expl">${q.e ? `<div class="h">${q.y ? 'Commento alla risposta ufficiale' : 'Spiegazione'}</div>${q.e}` : `<div class="h">Risposta ufficiale del Ministero</div>`}${q.old && !q.e ? `<p class="small muted" style="margin:4px 0 0">Prova del ${q.y}: la risposta riflette le conoscenze dell'epoca; controlla sugli appunti se le linee guida sono cambiate.</p>` : ''}${q.t ? `<p class="small" style="margin:8px 0 0">Ripassa: ${topicLink(q.t)}${q.y && !q.man ? ' <span class="muted">(collegamento automatico)</span>' : ''}</p>` : ''}</div>` : '';
    const n = SESS.items.length, answered = SESS.ans.filter(x => x != null).length;
    const progress = exam ? pct(answered, n) : pct(SESS.rev.filter(Boolean).length, n);
    const body = `
      <div class="qhead"><span class="t">${esc(SESS.title)}</span><span class="c">${!exam && SESS.run >= 2 ? `${SESS.run} giuste di fila · ` : ''}${exam ? `${answered}/${n} risposte · ` : ''}quesito <b>${i + 1}</b> di ${n}</span>${SESS.time ? `<span class="timer" id="timer">${fmtDur(remaining())}</span>` : ''}</div>
      <div class="qprog"><i style="width:${progress}%"></i></div>
      <div class="qbox">
        <div class="qmeta">${src}${subj}${SESS.flag[i] ? '<span class="tag bad">segnalata</span>' : ''}</div>
        <div class="qtext">${q.q}</div>
        <ol class="opts ${rev ? 'locked' : ''}">${opts}</ol>
        ${expl}
        <div class="qnav">
          <button class="btn" data-act="prev" ${i ? '' : 'disabled'}>‹ Precedente</button>
          <button class="btn" data-act="flag">${SESS.flag[i] ? 'Togli segnalazione' : 'Segnala'}</button>
          <span class="sp"></span>
          ${i < n - 1 ? `<button class="btn pri" data-act="next">Successiva ›</button>` : `<button class="btn pri" data-act="end">${exam ? 'Consegna' : 'Termina'}</button>`}
        </div>
      </div>
      <p class="small muted" style="margin-top:12px">Tastiera: <span class="kbd">1</span>–<span class="kbd">${it.p.length}</span> o <span class="kbd">A</span>–<span class="kbd">${LET[it.p.length - 1]}</span> per rispondere, <span class="kbd">→</span> successiva, <span class="kbd">←</span> precedente, <span class="kbd">S</span> segnala.</p>`;
    if (exam) {
      main.innerHTML = `<div class="page"><div class="sim-layout"><div>${body}</div><aside class="sim-side">
        ${panel('Quesiti', `<div class="qgrid">${SESS.items.map((_, k) => `<button data-go="${k}" class="${SESS.ans[k] != null ? 'ans' : ''} ${SESS.flag[k] ? 'flag' : ''} ${k === i ? 'cur' : ''}">${k + 1}</button>`).join('')}</div>
          <div class="pad small muted" style="border-top:1px solid var(--line2)">Azzurro: risposta data · bordo giallo: segnalato. Puoi interrompere e riprendere più tardi${SESS.time ? ': il tempo si ferma' : ''}.</div>
          <div class="pad" style="padding-top:0"><button class="btn pri" data-act="end" style="width:100%">Consegna la prova</button></div>`, `${answered}/${n}`)}
        </aside></div></div>`;
    } else main.innerHTML = `<div class="page"><div class="qwrap">${body}</div></div>`;
  };
  const choose = k => {
    const i = SESS.cur;
    if (k < 0 || k >= SESS.items[i].p.length) return;
    if (!exam) {
      if (SESS.rev[i]) return;
      SESS.ans[i] = k; SESS.rev[i] = true;
      const it = SESS.items[i], q = QI.get(it.id);
      const ok = it.p[k] === q.a;
      recordAnswer(it.id, ok); save();
      SESS.run = ok ? (SESS.run || 0) + 1 : 0; SESS.best = Math.max(SESS.best || 0, SESS.run);
      if (ok && SESS.run > 0 && SESS.run % 5 === 0) toast(`${SESS.run} risposte giuste di fila`);
    } else SESS.ans[i] = SESS.ans[i] === k ? null : k;
    saveSession(); draw();
  };
  const go = k => { SESS.cur = Math.max(0, Math.min(SESS.items.length - 1, k)); saveSession(); draw(); window.scrollTo(0, 0); };
  const end = () => {
    if (exam) {
      const blank = SESS.ans.filter(x => x == null).length;
      if (remaining() > 0 || !SESS.time) if (!confirm(blank ? `Hai ${blank} quesiti senza risposta. Consegnare comunque?` : 'Consegnare la prova?')) return;
    }
    finishSession();
  };
  draw();
  main.onclick = e => {
    const o = e.target.closest('[data-k]'); if (o) return choose(+o.dataset.k);
    const g = e.target.closest('[data-go]'); if (g) return go(+g.dataset.go);
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'prev') go(SESS.cur - 1);
    if (act === 'next') go(SESS.cur + 1);
    if (act === 'flag') { SESS.flag[SESS.cur] = !SESS.flag[SESS.cur]; const id = SESS.items[SESS.cur].id; if (SESS.flag[SESS.cur]) S.flag[id] = 1; else delete S.flag[id]; save(); saveSession(); draw(); }
    if (act === 'end') end();
  };
  keyHandler = e => {
    const k = e.key.toLowerCase();
    if ('12345'.includes(k) && k.length === 1) { e.preventDefault(); choose(+k - 1); }
    else if ('abcde'.includes(k) && k.length === 1) { e.preventDefault(); choose('abcde'.indexOf(k)); }
    else if (k === 'arrowright' || k === 'enter') { e.preventDefault(); if (SESS.cur < SESS.items.length - 1) go(SESS.cur + 1); else if (!exam) end(); }
    else if (k === 'arrowleft') go(SESS.cur - 1);
    else if (k === 's') { $('[data-act="flag"]')?.click(); }
  };
  if (SESS.time) {
    let tick = 0;
    timer = setInterval(() => {
      if (!SESS || SESS.done) return clearInterval(timer);
      const r = remaining(); const el = $('#timer');
      if (el) { el.textContent = fmtDur(r); el.classList.toggle('low', r < 600); }
      if (++tick % 5 === 0) { SESS.used += (Date.now() - SESS.resumeAt) / 1000; SESS.resumeAt = Date.now(); saveSession(); }
      if (r <= 0) { clearInterval(timer); toast('Tempo scaduto: la prova viene consegnata'); finishSession(); }
    }, 1000);
  }
  window.onbeforeunload = () => { if (SESS && !SESS.done && SESS.resumeAt) { SESS.used += (Date.now() - SESS.resumeAt) / 1000; SESS.resumeAt = null; saveSession(); } };
}
function finishSession() {
  if (SESS.resumeAt) { SESS.used += (Date.now() - SESS.resumeAt) / 1000; SESS.resumeAt = null; }
  const exam = SESS.mode === 'exam';
  let c = 0, w = 0, b = 0; const by = {};
  SESS.items.forEach((it, i) => {
    const q = QI.get(it.id), a = SESS.ans[i], s = q.s || 'altro';
    by[s] = by[s] || [0, 0, 0];
    if (a == null) { b++; by[s][2]++; }
    else { const ok = it.p[a] === q.a; if (ok) { c++; by[s][0]++; } else { w++; by[s][1]++; } if (exam) recordAnswer(it.id, ok); }
  });
  const res = { id: SESS.id, k: SESS.kind, mode: SESS.mode, title: SESS.title, date: Date.now(), dur: Math.round(SESS.used || (Date.now() - SESS.t0) / 1000), n: SESS.items.length, c, w, b, score: c - 0.25 * w, by, best: SESS.best || 0, meta: SESS.meta, items: SESS.items.map((it, i) => [it.id, it.p.join(''), SESS.ans[i]]) };
  S.sims.push(res);
  if (S.sims.length > 60) { const keep = S.sims.filter(x => x.k === 'sim').slice(-30); S.sims = [...keep, ...S.sims.filter(x => x.k !== 'sim').slice(-30)].sort((a, b) => a.date - b.date); }
  save();
  SESS.done = true; saveSession(); SESS = null; localStorage.removeItem(SKEY);
  window.onbeforeunload = null;
  location.hash = '#/risultato/' + res.id;
}

// ---------------- RISULTATO ----------------
async function viewResult(id) {
  await needQ();
  const r = S.sims.find(x => x.id === id);
  if (!r) return page(head('Risultato non trovato'));
  const items = r.items.map(([qid, p, a]) => ({ q: QI.get(qid), p: p.split('').map(Number), a })).filter(x => x.q);
  const bySub = Object.entries(r.by).sort((a, b) => (b[1][0] + b[1][1] + b[1][2]) - (a[1][0] + a[1][1] + a[1][2]));
  let filter = r.w ? 'wrong' : 'all';
  const draw = () => {
    const list = items.map((x, i) => ({ ...x, i })).filter(x => {
      const ck = x.p.indexOf(x.q.a);
      return filter === 'all' || (filter === 'wrong' && x.a != null && x.a !== ck) || (filter === 'blank' && x.a == null) || (filter === 'ok' && x.a === ck);
    });
    page(head(esc(r.title), `${fmtDate(r.date)} · durata ${fmtDur(r.dur)} · ${r.mode === 'exam' ? 'modalità esame' : 'modalità allenamento'}`, '<a href="#/simulazioni">Simulazioni</a>') + `
      <div class="cols2"><div>
        <div class="panel"><div class="pad"><div class="score"><b>${fmt1(r.score)}</b><span class="muted">punti su ${r.n}</span>${r.n !== 140 && r.n ? `<span class="muted">· proiezione su 140 quesiti: <b style="font-size:inherit;color:var(--fg)">${fmt1(r.score * 140 / r.n)}</b></span>` : ''}</div>
          <div class="stack"><i class="c" style="width:${100 * r.c / (r.n || 1)}%"></i><i class="w" style="width:${100 * r.w / (r.n || 1)}%"></i></div>
          <div class="legend"><span class="c">${r.c} corrette (${pct(r.c, r.n)}%)</span><span class="w">${r.w} errate</span><span>${r.b} omesse</span>${r.best >= 3 ? `<span>migliore serie: ${r.best} di fila</span>` : ''}</div></div></div>
        <div class="acts" style="margin-bottom:10px"><div class="seg">${[['wrong', `Errate (${r.w})`], ['blank', `Omesse (${r.b})`], ['ok', `Corrette (${r.c})`], ['all', 'Tutte']].map(([v, l]) => `<button data-f="${v}" class="${filter === v ? 'on' : ''}">${l}</button>`).join('')}</div>
          <button class="btn" data-act="retry">Rifai errate e omesse</button></div>
        ${list.length ? list.map(x => reviewItem(x.q, x.p, x.a, x.i + 1)).join('') : '<div class="panel empty">Nessuna domanda in questo elenco.</div>'}
      </div><div>
        ${panel('Per materia', `<table class="t"><thead><tr><th>Materia</th><th class="num">Corr.</th><th class="num">Err.</th><th class="num">Om.</th><th class="num">Punti</th></tr></thead><tbody>
          ${bySub.map(([s, v]) => `<tr><td class="n">${SUB[s] ? esc(SUB[s].breve) : 'Non classificate'}</td><td class="num">${v[0]}</td><td class="num">${v[1]}</td><td class="num">${v[2]}</td><td class="num"><b>${fmt1(v[0] - 0.25 * v[1])}</b></td></tr>`).join('')}
        </tbody></table>`)}
      </div></div>`);
  };
  draw();
  main.onclick = e => {
    const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; draw(); return; }
    if (e.target.closest('[data-act="retry"]')) {
      const ids = items.filter(x => x.a == null || x.a !== x.p.indexOf(x.q.a)).map(x => x.q.id);
      if (!ids.length) return toast('Nessuna domanda da rifare');
      startSession({ kind: 'quiz', mode: 'train', title: 'Ripasso: ' + r.title, ids: shuffle(ids) });
    }
  };
}
function reviewItem(q, p, a, no) {
  const ck = p.indexOf(q.a);
  const opts = p.map((oi, k) => `<li class="${k === ck ? 'ok' : k === a ? 'ko' : ''}"><span class="l">${LET[k]}</span><span class="ot">${q.o[oi]}</span>${k === a ? '<span class="mk">tua risposta</span>' : k === ck ? '<span class="mk">corretta</span>' : ''}</li>`).join('');
  return `<div class="review-q"><div class="qmeta"><b>${no}.</b> <span class="tag ${q.y ? 'acc' : ''}">${q.y ? esc(srcLabel(q)) : 'FreeSSM'}</span>${q.s && SUB[q.s] ? `<span class="tag">${esc(SUB[q.s].breve)}</span>` : ''}${a == null ? '<span class="tag">omessa</span>' : ''}</div>
    <div class="qtext">${q.q}</div><ol class="opts locked">${opts}</ol>
    ${q.e || q.t ? `<div class="expl">${q.e || ''}${q.t ? `<p class="small" style="margin:6px 0 0">Ripassa: ${topicLink(q.t)}</p>` : ''}</div>` : ''}</div>`;
}

// ---------------- SIMULAZIONI ----------------
function weekSeed(d = new Date()) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7); return { y, w, seed: y * 100 + w }; }
function mixedSim(n, r, src = 'both') {
  const p = pool(src); const bySub = {};
  for (const q of p) (bySub[q.s] = bySub[q.s] || []).push(q);
  const tot = C.subjects.reduce((a, s) => a + (s.peso || 1), 0);
  const ids = [];
  for (const s of C.subjects) {
    const k = Math.round(n * (s.peso || 1) / tot);
    ids.push(...shuffle(bySub[s.id] || [], r).slice(0, k).map(q => q.id));
  }
  const set = new Set(ids);
  const rest = shuffle(p.filter(q => !set.has(q.id)), r);
  while (ids.length < n && rest.length) ids.push(rest.pop().id);
  return shuffle(ids.slice(0, n), r);
}
async function viewSims() {
  await needQ();
  const years = C.totals.anni;
  const wk = weekSeed();
  const hist = S.sims.filter(s => s.k === 'sim').slice().reverse();
  const yearRow = y => {
    const usable = FS.min.filter(q => q.y === y && !q.img);
    const best = bestOf(y);
    const comm = usable.filter(q => q.e).length;
    return `<tr><td class="n">SSM ${y}</td><td class="num">${usable.length}</td><td class="num hide-s">${comm}</td><td class="num">${fmtDur(usable.length * 90)}</td><td class="num">${best != null ? `<b>${fmt1(best)}</b>` : '<span class="muted">—</span>'}</td>
      <td class="r nowrap"><button class="btn sm pri" data-year="${y}" data-m="exam">Simula</button> <button class="btn sm" data-year="${y}" data-m="train">Allenamento</button> <a class="btn sm" href="pdf/ministeriali/prova-ssm-${y}.pdf" target="_blank">PDF</a></td></tr>`;
  };
  page(head('Simulazioni', 'Come il concorso vero: 140 quesiti a 5 opzioni in 210 minuti, +1 per la corretta, −0,25 per l\'errata, 0 per l\'omessa. Se chiudi la pagina il tempo si ferma e riprendi quando vuoi.') + `
    ${panel('Simulazioni complete', `<table class="t"><tbody>
      <tr><td class="n">Simulazione della settimana ${wk.w}</td><td class="muted hide-s">Uguale per tutta la settimana: misura i progressi rispetto alla precedente</td><td class="num">140 · 210 min</td><td class="r"><button class="btn sm pri" data-sim="week">Avvia</button></td></tr>
      <tr><td class="n">Simulazione mista</td><td class="muted hide-s">Quesiti FreeSSM e ministeriali, distribuiti per materia come nelle prove reali</td><td class="num">140 · 210 min</td><td class="r"><button class="btn sm" data-sim="mix">Avvia</button></td></tr>
      <tr><td class="n">Ministeriale mista</td><td class="muted hide-s">Quesiti ufficiali presi da tutti gli anni</td><td class="num">140 · 210 min</td><td class="r"><button class="btn sm" data-sim="minmix">Avvia</button></td></tr>
      <tr><td class="n">Mezza simulazione</td><td class="muted hide-s">Per quando hai poco tempo</td><td class="num">70 · 105 min</td><td class="r"><button class="btn sm" data-sim="half">Avvia</button></td></tr></tbody></table>`)}
    ${panel('Prove ufficiali degli anni passati', `<table class="t"><thead><tr><th>Prova</th><th class="num">Quesiti</th><th class="num hide-s">Commentati</th><th class="num">Tempo</th><th class="num">Miglior punteggio</th><th></th></tr></thead><tbody>${years.slice().reverse().map(yearRow).join('')}</tbody></table>
      <div class="pad small muted" style="border-top:1px solid var(--line2)">Testo delle prove come distribuito ai candidati, con la risposta ufficiale. Sono escluse le poche domande che richiedono un'immagine non disponibile; il tempo è proporzionato (1 minuto e 30 secondi a quesito).</div>`)}
    ${OLDY.length ? panel(`Prove ${OLDRANGE} (formato precedente)`, `<table class="t"><thead><tr><th>Prova</th><th class="num">Parte comune</th><th class="num">Aree</th><th class="num">Scuole</th><th class="num">Quesiti</th><th></th></tr></thead><tbody>${OLDY.slice().reverse().map(y => { const pp = C.totals.parti[y] || []; const sc = pp.filter(p => p.k.includes('_')); return `<tr class="click" data-href="#/prove/${y}"><td class="n">SSM ${y}</td><td class="num">${pp.find(p => p.k === '0')?.n || '—'}</td><td class="num">${pp.filter(p => p.k !== '0' && !p.k.includes('_')).length} × 30</td><td class="num">${sc.length} × 10</td><td class="num">${nf(pp.reduce((a, p) => a + p.n, 0))}</td><td class="r"><a class="btn sm" href="#/prove/${y}">Apri</a></td></tr>`; }).join('')}</tbody></table>
      <div class="pad small muted" style="border-top:1px solid var(--line2)">Testo e risposte ufficiali pubblicati dal Ministero. Allora la prova aveva 4 opzioni e tre livelli: parte comune (70), parte d'area (30) e quesiti della singola scuola (10). Le risposte riflettono le conoscenze dell'epoca.</div>`) : ''}
    ${panel('Storico', hist.length ? `<table class="t"><thead><tr><th>Data</th><th>Prova</th><th class="num">Punti</th><th class="num">Corrette</th><th class="num">Errate</th><th class="num">Omesse</th><th class="num">Durata</th></tr></thead><tbody>
      ${hist.map(h => `<tr class="click" data-href="#/risultato/${h.id}"><td>${fmtDate(h.date)}</td><td class="n">${esc(h.title)}</td><td class="num"><b>${fmt1(h.score)}</b>/${h.n}</td><td class="num">${h.c}</td><td class="num">${h.w}</td><td class="num">${h.b}</td><td class="num">${fmtDur(h.dur)}</td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">Nessuna simulazione svolta. Inizia con quella della settimana.</div>')}`);
  main.onclick = e => {
    if (tableClicks(e, () => {})) return;
    const y = e.target.closest('[data-year]');
    if (y) return startYear(+y.dataset.year, y.dataset.m);
    const s = e.target.closest('[data-sim]'); if (!s) return;
    const k = s.dataset.sim;
    if (k === 'week') startSession({ kind: 'sim', mode: 'exam', title: `Simulazione settimana ${wk.w}/${wk.y}`, ids: mixedSim(140, rng(wk.seed)), time: 12600 });
    if (k === 'mix') startSession({ kind: 'sim', mode: 'exam', title: 'Simulazione mista', ids: mixedSim(140, Math.random), time: 12600 });
    if (k === 'minmix') startSession({ kind: 'sim', mode: 'exam', title: 'Simulazione ministeriale mista', ids: mixedSim(140, Math.random, 'min'), time: 12600 });
    if (k === 'half') startSession({ kind: 'sim', mode: 'exam', title: 'Mezza simulazione', ids: mixedSim(70, Math.random), time: 6300 });
  };
}

// ---------------- PROVE 2014–2016 ----------------
function viewOldYear(yr) {
  yr = +yr; const pp = C.totals.parti[yr];
  if (!pp) return viewSims();
  const row = p => { const b = bestOld(yr, p.k); return `<tr><td class="n">${esc(p.p)}</td><td class="num">${p.n}</td><td class="num">${b ? `<b>${fmt1(b.score)}</b>/${b.n}` : '<span class="muted">—</span>'}</td><td class="r nowrap"><button class="btn sm" data-k="${p.k}" data-m="train">Allenamento</button> <button class="btn sm pri" data-k="${p.k}" data-m="exam">Simula</button></td></tr>`; };
  const areas = ['Area medica', 'Area chirurgica', 'Area dei servizi clinici'];
  page(head(`Prova SSM ${yr}`, `Formato in vigore dal 2014 al 2016: 4 opzioni per quesito. Ogni candidato faceva la parte comune, la parte della propria area e i 10 quesiti della scuola scelta. Qui puoi allenarti su ogni parte, anche su quelle delle altre scuole: sono domande ufficiali, spesso molto specialistiche. <a href="pdf/ministeriali/prova-ssm-${yr}.pdf" target="_blank">PDF completo</a>`, '<a href="#/simulazioni">Simulazioni</a>') +
    panel('Parti comuni', `<table class="t"><thead><tr><th>Parte</th><th class="num">Quesiti</th><th class="num">Miglior risultato</th><th></th></tr></thead><tbody>${pp.filter(p => !p.k.includes('_')).sort((a, b) => (a.k === '0' ? -1 : b.k === '0' ? 1 : areas.indexOf(a.p) - areas.indexOf(b.p))).map(row).join('')}</tbody></table>`) +
    areas.map(l => { const sc = pp.filter(p => p.k.includes('_') && p.ar === l); return sc.length ? panel(`Scuole · ${l}`, `<table class="t"><thead><tr><th>Scuola</th><th class="num">Quesiti</th><th class="num">Miglior risultato</th><th></th></tr></thead><tbody>${sc.map(p => row({ ...p, p: p.p.replace(/^Scuola di /, '') })).join('')}</tbody></table>`, `${sc.length} scuole`) : ''; }).join(''), 'narrow');
  main.onclick = async e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    await needQ(); startOld(yr, b.dataset.k, b.dataset.m);
  };
}

// ---------------- FLASHCARD ----------------
async function viewFlash(scope) {
  await needFC();
  const today = dayNum();
  const inScope = c => !scope || c.s === scope || c.t === scope;
  const cards = FS.fc.filter(inScope);
  const due = cards.filter(c => S.fc[c.id] && S.fc[c.id].d <= today);
  const newToday = S.fcNew[dayKey()] || 0;
  const newAvail = cards.filter(c => !S.fc[c.id]);
  const newQuota = Math.max(0, S.set.newFc - newToday);
  const sid = scope ? (SUB[scope] ? scope : TOP[scope]?.s.id) : null;
  const scopeName = scope ? (SUB[scope] ? SUB[scope].nome : TOP[scope] ? `${TOP[scope].t.n}. ${TOP[scope].t.titolo}` : '') : 'tutte le materie';
  let queue = null, idx = 0, shown = false, done = 0;
  const begin = () => {
    queue = [...shuffle(due), ...newAvail.slice(0, scope && TOP[scope] ? newAvail.length : newQuota)];
    if (!queue.length) return toast('Nessuna carta da ripassare ora');
    idx = 0; shown = false; draw();
  };
  const intro = () => page(head('Flashcard', `Ripetizione dilazionata: le carte che ricordi bene tornano dopo giorni o settimane, quelle sbagliate tornano subito. Ambito: ${esc(scopeName)}.`, sid ? `<a href="#/m/${sid}">${esc(SUB[sid].nome)}</a>` : '') + `
    <div class="panel"><div class="kv"><div><div class="k">Da ripassare oggi</div><div class="v">${due.length}</div></div><div><div class="k">Nuove di oggi</div><div class="v">${Math.min(newQuota, newAvail.length)}</div><div class="d">massimo ${S.set.newFc} al giorno</div></div><div><div class="k">Già viste</div><div class="v">${cards.length - newAvail.length} / ${cards.length}</div></div></div></div>
    <div class="acts" style="margin-bottom:18px"><button class="btn pri lg" data-act="start">Inizia il ripasso</button></div>
    ${scope ? '' : panel('Per materia', `<table class="t"><thead><tr><th>Materia</th><th class="num">Carte</th><th class="num">Viste</th><th class="num">Da ripassare oggi</th><th></th></tr></thead><tbody>${C.subjects.map(s => { const cs = FS.fc.filter(c => c.s === s.id); const d = cs.filter(c => S.fc[c.id] && S.fc[c.id].d <= today).length; const seen = cs.filter(c => S.fc[c.id]).length; return `<tr class="click" data-href="#/flashcard/${s.id}"><td class="n">${esc(s.breve)}</td><td class="num">${cs.length}</td><td class="num">${seen}</td><td class="num">${d ? `<b>${d}</b>` : '0'}</td><td style="width:120px">${hbar(pct(seen, cs.length), 'ok')}</td></tr>`; }).join('')}</tbody></table>`)}`, 'narrow');
  const draw = () => {
    if (idx >= queue.length) { page(head('Ripasso completato') + `<div class="panel"><div class="pad"><div class="score"><b>${done}</b><span class="muted">carte ripassate in questa sessione</span></div><p>Torna domani per le prossime. <a href="#/flashcard${scope ? '/' + scope : ''}">Torna alle flashcard</a></p></div></div>`, 'narrow'); keyHandler = null; return; }
    const c = queue[idx];
    main.innerHTML = `<div class="page"><div class="qwrap"><div class="qhead"><span class="t">Flashcard · ${esc(scopeName)}</span><span class="c">carta <b>${idx + 1}</b> di ${queue.length}</span></div>
      <div class="qprog"><i style="width:${pct(idx, queue.length)}%"></i></div>
      <div class="fcard"><div class="pad small" style="border-bottom:1px solid var(--line2)"><span class="tag">${esc(SUB[c.s]?.breve || '')}</span> ${topicLink(c.t)}</div><div class="f">${c.f}</div>${shown ? `<div class="r">${c.r}</div>` : ''}</div>
      ${shown ? `<div class="rate"><button class="btn again" data-r="1">Di nuovo<span class="kbd">1</span></button><button class="btn" data-r="2">Difficile<span class="kbd">2</span></button><button class="btn good" data-r="3">Bene<span class="kbd">3</span></button><button class="btn" data-r="4">Facile<span class="kbd">4</span></button></div>`
      : `<div style="margin-top:12px"><button class="btn pri lg" data-act="show" style="width:100%">Mostra la risposta <span class="kbd" style="margin-left:6px">spazio</span></button></div>`}</div></div>`;
  };
  const rate = g => {
    const c = queue[idx]; const st = S.fc[c.id] || { d: today, i: 0, e: 2.5, r: 0 };
    if (!S.fc[c.id]) { S.fcNew[dayKey()] = (S.fcNew[dayKey()] || 0) + 1; }
    if (g === 1) { st.r = 0; st.i = 0; st.e = Math.max(1.3, st.e - 0.2); st.d = today; queue.push(c); }
    else {
      if (g === 2) { st.i = Math.max(1, Math.round((st.i || 1) * 1.2)); st.e = Math.max(1.3, st.e - 0.15); }
      if (g === 3) st.i = st.r === 0 ? 1 : st.r === 1 ? 3 : Math.round(st.i * st.e);
      if (g === 4) { st.i = st.r === 0 ? 4 : Math.round(st.i * st.e * 1.3); st.e += 0.15; }
      st.r++; st.d = today + st.i;
    }
    S.fc[c.id] = st; daily().fc++; done++; save(); idx++; shown = false; draw();
  };
  intro();
  main.onclick = e => {
    if (!queue && tableClicks(e, () => {})) return;
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'start') begin();
    if (b?.dataset.act === 'show') { shown = true; draw(); }
    const r = e.target.closest('[data-r]'); if (r) rate(+r.dataset.r);
  };
  keyHandler = e => {
    if (!queue) return;
    if (e.key === ' ' && !shown) { e.preventDefault(); shown = true; draw(); }
    else if (shown && '1234'.includes(e.key) && e.key.length === 1) rate(+e.key);
  };
}

// ---------------- ERRORI ----------------
async function viewErrors() {
  await needQ();
  const wrong = Object.entries(S.q).filter(([id, r]) => r[3] === 0 && QI.has(id)).map(([id]) => QI.get(id));
  const by = {}; for (const q of wrong) (by[q.s || 'altro'] = by[q.s || 'altro'] || []).push(q);
  page(head('Errori da ripassare', 'Le domande sbagliate l\'ultima volta che le hai affrontate. Escono dall\'elenco quando le rifai correttamente.') + (wrong.length ? `
    <div class="cols2"><div>${panel('Elenco', wrong.slice(0, 200).map(q => `<div class="search-r"><div>${q.q}</div><div class="x">${q.y ? `Prova SSM ${q.y}` : 'FreeSSM'}${q.t ? ' · ' + topicLink(q.t) : ''}</div></div>`).join(''), wrong.length > 200 ? 'prime 200' : plural(wrong.length, 'domanda', 'domande'))}</div>
    <div>${panel('Per materia', `<table class="t"><tbody>${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([s, qs]) => `<tr><td class="n">${esc(SUB[s]?.breve || 'Altro')}</td><td class="num">${qs.length}</td><td class="r"><button class="btn sm" data-sub="${s}">Rifai</button></td></tr>`).join('')}
      <tr class="sep"><td class="n">Tutte</td><td class="num"><b>${wrong.length}</b></td><td class="r"><button class="btn sm pri" data-sub="">Rifai tutti</button></td></tr></tbody></table>`)}</div></div>`
    : `<div class="panel empty">Nessun errore da ripassare.</div>`), wrong.length ? '' : 'narrow');
  main.onclick = e => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    const ids = shuffle(wrong.filter(q => !b.dataset.sub || q.s === b.dataset.sub).map(q => q.id));
    startSession({ kind: 'quiz', mode: 'train', title: 'Ripasso errori' + (b.dataset.sub ? ': ' + SUB[b.dataset.sub]?.breve : ''), ids });
  };
}

// ---------------- STATISTICHE ----------------
function weakTopics() {
  const by = {};
  for (const [id, r] of Object.entries(S.q)) {
    const q = QI.get(id); if (!q || !q.t) continue;
    const x = by[q.t] || (by[q.t] = [0, 0]); x[0] += r[0]; x[1] += r[1];
  }
  const rows = Object.entries(by).filter(([, x]) => x[0] >= 5).map(([t, x]) => ({ t, a: x[0], p: x[1] / x[0] })).sort((a, b) => a.p - b.p).slice(0, 15);
  if (!rows.length) return '<div class="empty">Servono almeno 5 risposte su un argomento per valutarlo.</div>';
  return `<table class="t"><thead><tr><th>Argomento</th><th class="num">Risposte</th><th class="num">Corrette</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${topicLink(r.t)}</td><td class="num">${r.a}</td><td class="num">${Math.round(r.p * 100)}%</td><td class="r"><button class="btn sm" data-weak="${r.t}">Allenati</button></td></tr>`).join('')}</tbody></table>`;
}
function heatmap() {
  const days = 7 * 26; const cells = [];
  for (let k = days - 1; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); const x = S.daily[dayKey(d)] || {}; const v = (x.q || 0) + (x.fc || 0) + 5 * (x.t || 0); cells.push([dayKey(d), v]); }
  const lv = v => v === 0 ? '' : v < 15 ? 'l1' : v < 40 ? 'l2' : v < 80 ? 'l3' : 'l4';
  return `<div class="heat">${cells.map(([k, v]) => `<i class="${lv(v)}" title="${k}: ${v} attività"></i>`).join('')}</div>`;
}
async function viewStats() {
  await needQ();
  const rows = C.subjects.map(s => { const st = subjStats(s.id); return { s, ...st }; });
  const a = rows.reduce((x, r) => x + r.a, 0), c = rows.reduce((x, r) => x + r.c, 0);
  const sims = S.sims.filter(x => x.k === 'sim');
  const chart = (() => {
    if (sims.length < 2) return '<div class="empty">Servono almeno due simulazioni per vedere l\'andamento.</div>';
    const W = 640, H = 200, P = 28; const pts = sims.map(x => x.score * 140 / x.n);
    const max = Math.max(140 * 0.9, ...pts), min = Math.min(0, ...pts);
    const X = i => P + i * (W - 2 * P) / (pts.length - 1), Y = v => H - P - (v - min) * (H - 2 * P) / (max - min || 1);
    return `<div class="pad"><svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="${P}" x2="${W - P}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/>
      <polyline fill="none" stroke="var(--acc)" stroke-width="2" points="${pts.map((v, i) => X(i) + ',' + Y(v)).join(' ')}"/>
      ${pts.map((v, i) => `<rect x="${X(i) - 3.5}" y="${Y(v) - 3.5}" width="7" height="7" fill="var(--acc)"><title>${fmt1(v)}</title></rect>`).join('')}
      <text x="${P}" y="16" font-size="12" fill="var(--fg3)">punteggio proiettato su 140</text></svg></div>`;
  })();
  page(head('Statistiche') + `
    <div class="panel"><div class="kv"><div><div class="k">Risposte date</div><div class="v">${nf(a)}</div></div><div><div class="k">Corrette</div><div class="v">${a ? pct(c, a) + '%' : '—'}</div></div><div><div class="k">Domande diverse</div><div class="v">${nf(Object.keys(S.q).length)}</div></div><div><div class="k">Giorni di fila</div><div class="v">${streak()}</div></div><div><div class="k">Simulazioni</div><div class="v">${sims.length}</div></div></div></div>
    ${panel('Costanza', heatmap(), 'ultime 26 settimane: più scuro = più attività')}
    <div class="cols-eq"><div>${panel('Andamento delle simulazioni', chart)}${panel('Argomenti più deboli', weakTopics())}</div>
    <div>${panel('Per materia', `<table class="t"><thead><tr><th>Materia</th><th class="num">Letti</th><th class="num">Risposte</th><th class="num">Corrette</th><th></th></tr></thead><tbody>
    ${rows.sort((x, y) => (x.a ? x.c / x.a : 2) - (y.a ? y.c / y.a : 2)).map(r => `<tr class="click" data-href="#/m/${r.s.id}"><td class="n">${esc(r.s.breve)}</td><td class="num">${r.studied}/${r.total}</td><td class="num">${r.a}</td><td class="num">${r.a ? pct(r.c, r.a) + '%' : '—'}</td><td style="width:100px">${r.a ? hbar(pct(r.c, r.a), 'ok') : ''}</td></tr>`).join('')}
    </tbody></table>`, 'dalla resa più bassa')}</div></div>`);
  main.onclick = e => {
    if (tableClicks(e, () => {})) return;
    const w = e.target.closest('[data-weak]'); if (!w) return;
    const t = w.dataset.weak;
    const ids = shuffle([...FS.q.filter(q => q.t === t).map(q => q.id), ...FS.min.filter(q => q.t === t && !q.img).map(q => q.id)]);
    startSession({ kind: 'quiz', mode: 'train', title: 'Ripasso: ' + (TOP[t]?.t.titolo || t), ids });
  };
}

// ---------------- PIANO DI STUDIO ----------------
function topicHours(t) { return Math.min(5, Math.max(0.75, t.words / 900 + t.nq * 1.5 / 60)); }
function buildPlan(p) {
  const start = new Date(p.start + 'T12:00:00'), exam = new Date(p.exam + 'T12:00:00');
  const totalDays = dayNum(exam) - dayNum(start);
  if (!(totalDays > 7)) return { err: 'La data del concorso deve essere almeno una settimana dopo l\'inizio.' };
  const isRest = d => (p.rest >= 1 && d.getDay() === 0) || (p.rest >= 2 && d.getDay() === 6);
  const reviewDays = Math.max(7, Math.round(totalDays * (p.review / 100)));
  const studyEnd = new Date(exam); studyEnd.setDate(studyEnd.getDate() - reviewDays);
  const order = [...C.subjects].sort((a, b) => (b.peso || 0) - (a.peso || 0)).flatMap(s => s.topics.filter(t => t.ok));
  const need = order.reduce((x, t) => x + topicHours(t), 0);
  const days = []; for (let d = new Date(start); d < studyEnd; d.setDate(d.getDate() + 1)) if (!isRest(d)) days.push(new Date(d));
  const cap = days.length * p.hours * 0.8;
  const scale = cap > 0 ? Math.min(1, cap / need) : 1;
  const out = []; let di = 0, used = 0;
  for (const t of order) {
    const h = topicHours(t) * scale;
    if (used + h > p.hours * 0.8 && used > 0) { di++; used = 0; }
    if (di >= days.length) di = days.length - 1;
    out.push({ t, day: days[di] ? dayKey(days[di]) : dayKey(start), h }); used += h;
  }
  return { out, need, cap, scale, reviewStart: dayKey(studyEnd), reviewDays, days: days.length };
}
function planNext() {
  if (!S.plan) return null;
  const pl = buildPlan(S.plan); if (pl.err) return null;
  const x = pl.out.find(z => !S.studied[z.t.id]);
  return x ? TOP[x.t.id] : null;
}
function planForToday() {
  if (!S.plan) return '';
  const pl = buildPlan(S.plan); if (pl.err) return '';
  const k = dayKey();
  if (k >= pl.reviewStart) return `<div class="empty">Fase di ripasso finale: una simulazione completa ogni 2–3 giorni, correzione degli errori e ripasso lampo delle materie più deboli (vedi <a href="#/statistiche">statistiche</a>).</div>`;
  const todays = pl.out.filter(x => x.day === k);
  const late = pl.out.filter(x => x.day < k && !S.studied[x.t.id]);
  if (!todays.length && !late.length) return '<div class="empty">Nessun argomento previsto per oggi: giornata di riposo o di ripasso.</div>';
  const li = x => { const s = TOP[x.t.id].s; return `<li class="${S.studied[x.t.id] ? 'done' : ''}"><span class="dot ${S.studied[x.t.id] ? 'on' : ''}"></span><a href="#/t/${x.t.id}">${esc(x.t.titolo)}</a><span class="h">${esc(s.breve)} · ${fmt1(Math.round(x.h * 2) / 2)} h</span></li>`; };
  return `${todays.length ? `<ul class="plan-list">${todays.map(li).join('')}</ul>` : ''}
    ${late.length ? `<div class="pad small muted">Arretrati: ${plural(late.length, 'argomento', 'argomenti')} dei giorni precedenti non ancora letti${late.length <= 5 ? ': ' + late.map(x => topicLink(x.t.id)).join(', ') : ''}.</div>` : ''}`;
}
function viewPlan() {
  const p = S.plan || { exam: '', start: dayKey(), hours: 6, rest: 1, review: 20 };
  const draw = () => {
    let res = '';
    if (p.exam) {
      const pl = buildPlan(p);
      if (pl.err) res = `<div class="warnbox">${pl.err}</div>`;
      else {
        const weeks = {};
        for (const x of pl.out) { const d = new Date(x.day + 'T12:00:00'); const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const k = dayKey(mon); (weeks[k] = weeks[k] || []).push(x); }
        res = `<div class="panel"><div class="kv"><div><div class="k">Ore stimate per studiare tutto</div><div class="v">${Math.round(pl.need)}</div></div><div><div class="k">Ore disponibili per lo studio</div><div class="v">${Math.round(pl.cap)}</div></div><div><div class="k">Giorni di ripasso finale</div><div class="v">${pl.reviewDays}</div></div></div></div>
        ${pl.scale < 1 ? `<div class="warnbox">Il tempo non basta per studiare tutto al ritmo standard: il piano comprime gli argomenti al ${Math.round(pl.scale * 100)}%. Aumenta le ore giornaliere o riduci i giorni di riposo, oppure dai priorità alle materie in alto.</div>` : ''}
        <p class="note" style="margin:0 0 12px">Materie in ordine di peso nelle prove ministeriali. Ogni giorno resta circa un quinto del tempo per quiz e flashcard sugli argomenti già fatti. Dal ${new Date(pl.reviewStart + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} ripasso finale con simulazioni complete.</p>
        ${panel('Calendario', Object.entries(weeks).map(([k, xs]) => `<div class="week"><div class="w">Settimana del ${new Date(k + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}<div class="small muted">${Math.round(xs.reduce((a, x) => a + x.h, 0))} h · ${xs.filter(x => S.studied[x.t.id]).length}/${xs.length} letti</div></div>
          <ul>${xs.map(x => `<li class="${S.studied[x.t.id] ? 'done' : ''}"><a href="#/t/${x.t.id}" style="color:inherit">${esc(TOP[x.t.id].s.breve)}: ${esc(x.t.titolo)}</a></li>`).join('')}</ul></div>`).join('') +
          `<div class="week"><div class="w">Dal ${new Date(pl.reviewStart + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}<div class="small muted">ripasso finale</div></div><ul style="columns:1"><li>Una simulazione completa ogni 2–3 giorni, poi correzione di tutti gli errori.</li><li>Ripasso lampo delle materie con la resa più bassa nelle statistiche.</li><li>Flashcard ogni giorno; prove ufficiali degli anni passati in modalità esame.</li><li>Ultimi 2 giorni: solo ripasso leggero, niente argomenti nuovi.</li></ul></div>`)}`;
      }
    }
    page(head('Piano di studio', 'Indica la data del concorso e quanto tempo puoi studiare: FreeSSM distribuisce tutti gli argomenti e riserva le ultime settimane alle simulazioni. Il concorso SSM 2026 si è svolto il 21 luglio 2026; la data del 2027 sarà fissata dal bando ministeriale.') + `
      <div class="panel"><div class="hd"><b>Impostazioni</b></div><div class="pad"><div class="form">
        <label>Inizio<input type="date" id="p-start" value="${p.start}"></label>
        <label>Data del concorso<input type="date" id="p-exam" value="${p.exam}"></label>
        <label>Ore al giorno<input type="number" id="p-hours" min="1" max="14" step="0.5" value="${p.hours}" style="width:90px"></label>
        <label>Riposo<select id="p-rest"><option value="0" ${p.rest == 0 ? 'selected' : ''}>nessuno</option><option value="1" ${p.rest == 1 ? 'selected' : ''}>domenica</option><option value="2" ${p.rest == 2 ? 'selected' : ''}>sabato e domenica</option></select></label>
        <label>Ripasso finale<select id="p-review">${[10, 15, 20, 25, 30].map(v => `<option value="${v}" ${p.review == v ? 'selected' : ''}>${v}% del tempo</option>`).join('')}</select></label>
        <div class="acts"><button class="btn pri" data-act="save">Salva il piano</button>${S.plan ? '<button class="btn danger" data-act="del">Elimina</button>' : ''}</div>
      </div></div></div>
      ${res}`);
  };
  draw();
  main.onchange = () => {
    p.start = $('#p-start').value || dayKey(); p.exam = $('#p-exam').value; p.hours = Math.max(1, +$('#p-hours').value || 6);
    p.rest = +$('#p-rest').value; p.review = +$('#p-review').value; draw();
  };
  main.onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'save') { if (!p.exam) return toast('Indica la data del concorso'); S.plan = { ...p }; save(); toast('Piano salvato'); renderTop('piano'); draw(); }
    if (b.dataset.act === 'del') { S.plan = null; save(); location.hash = '#/'; }
  };
}

// ---------------- CONCORSO ----------------
function viewExamInfo() {
  const ev = k => (1 - 0.25 * (k - 1)) / k;
  page(head('Il concorso SSM', 'Concorso nazionale per l\'accesso dei medici alle Scuole di Specializzazione di area sanitaria (regolamento: DM 130/2017 e bando annuale del Ministero dell\'Università e della Ricerca). Verifica sempre date e dettagli sul bando dell\'anno e su Universitaly.') + `
  <div class="panel"><div class="kv"><div><div class="k">Quesiti</div><div class="v">140</div><div class="d">5 opzioni, una corretta</div></div><div><div class="k">Tempo</div><div class="v">210 minuti</div><div class="d">1 minuto e 30 secondi a quesito</div></div><div><div class="k">Punteggio</div><div class="v">+1 / −0,25</div><div class="d">0 se non rispondi</div></div><div><div class="k">Massimo</div><div class="v">147</div><div class="d">140 prova + 7 titoli</div></div></div></div>
  <div class="art"><div class="content">
  <h2>La prova</h2>
  <p>Prova informatica uguale per tutti i candidati, con graduatoria unica nazionale. Non esiste un programma a capitoli: si studiano gli argomenti del corso di laurea in Medicina e Chirurgia e dei settori delle scuole, con molti casi clinici e domande interdisciplinari.</p>
  <h2>I titoli (fino a 7 punti)</h2>
  <ul><li><b>Voto di laurea</b>, fino a 2 punti: 110 e lode 2; 110 1,5; 108–109 1; 105–107 0,5.</li>
  <li><b>Media ponderata degli esami</b>, fino a 3 punti: ≥29,5 3; ≥29 2,5; ≥28,5 2; ≥28 1,5; ≥27,5 1; ≥27 0,5.</li>
  <li><b>Altri titoli</b>, fino a 2 punti: ad esempio tesi sperimentale (0,5) e dottorato di ricerca in ambito medico-sanitario (1,5), se documentati come richiesto dal bando.</li></ul>
  <h2>Il calendario tipico</h2>
  <p>Nel 2026: bando a maggio, iscrizioni su Universitaly tra fine maggio e giugno, prova il 21 luglio, graduatoria nazionale il 6 agosto, assegnazioni a fine settembre, inizio delle attività il 2 novembre. Il calendario cambia ogni anno con il bando.</p>
  <h2>Quando conviene rispondere</h2>
  <p>Con 5 opzioni e penalità di −0,25, il valore atteso di una risposta tirata a caso tra le opzioni rimaste è:</p>
  <div class="tbl"><table><thead><tr><th>Opzioni rimaste</th><th>Probabilità di indovinare</th><th>Valore atteso</th></tr></thead><tbody>
  ${[5, 4, 3, 2].map(k => `<tr><td>${k}</td><td>${Math.round(100 / k)}%</td><td>${ev(k) >= 0 ? '+' : ''}${fmt1(ev(k))} punti</td></tr>`).join('')}
  </tbody></table></div>
  <p>Tirare a caso su tutte e 5 le opzioni vale esattamente zero in media. Appena riesci a escludere con sicurezza anche una sola opzione, rispondere diventa conveniente; con due opzioni escluse il guadagno atteso sale a circa +0,17 punti a quesito. Rispondere a caso senza escludere nulla aggiunge solo varianza.</p>
  <aside class="box box-ricorda"><div class="box-t">Strategia pratica</div><ul>
  <li>Primo giro rapido: rispondi a tutto ciò che sai, segnala i dubbi, non fermarti più di 2 minuti su un quesito.</li>
  <li>Secondo giro sui segnalati: elimina le opzioni impossibili e rispondi se ne hai escluse almeno una o due.</li>
  <li>Tieni 10–15 minuti finali per ricontrollare le domande con negazioni («NON», «tutte tranne»), le più facili da leggere male.</li>
  <li>Allenati sempre con il tempo: le simulazioni di FreeSSM usano lo stesso punteggio e la stessa durata della prova vera.</li></ul></aside>
  <h2>Da dove vengono le domande di FreeSSM</h2>
  <ul><li><b>Domande ministeriali</b>: testo delle prove SSM ${YRANGE} come distribuito ai candidati, con la risposta ufficiale (FreeSSM mescola le opzioni a ogni sessione). Ogni domanda ha un commento e il collegamento all'argomento da ripassare; quando la risposta ufficiale è superata da linee guida più recenti, il commento lo segnala con una «Nota».</li>
  ${OLDY.length ? `<li><b>Prove ${OLDRANGE}</b>: testo e risposte ufficiali pubblicati dal Ministero (il 2014 e parte del 2016 recuperati dall'archivio della Wayback Machine, perché non più online). È il formato dell'epoca, con 4 opzioni e parti di area e di scuola; non sono commentate e il collegamento agli argomenti è automatico. Non entrano nelle statistiche per anno, che seguono il formato attuale.</li>` : ''}
  <li><b>Domande FreeSSM</b>: scritte sugli appunti di ogni argomento, con spiegazione, coerenti con le fonti indicate in fondo a ciascuna pagina.</li></ul>
  </div></div>`, 'narrow');
}

// ---------------- FONTI ----------------
function viewSources() {
  const official = [
    ['Ministero dell\'Università e della Ricerca e Universitaly: bandi e decreti del concorso SSM', 'https://www.universitaly.it'],
    ['European Society of Cardiology: linee guida', 'https://www.escardio.org/Guidelines'],
    ['KDIGO: linee guida di nefrologia', 'https://kdigo.org/guidelines/'],
    ['GOLD: Global Initiative for Chronic Obstructive Lung Disease', 'https://goldcopd.org'],
    ['GINA: Global Initiative for Asthma', 'https://ginasthma.org'],
    ['American Diabetes Association: Standards of Care in Diabetes', 'https://diabetesjournals.org/care'],
    ['European Resuscitation Council: linee guida', 'https://www.erc.edu'],
    ['ESMO: linee guida di oncologia', 'https://www.esmo.org/guidelines'],
    ['EASL: linee guida di epatologia', 'https://easl.eu/publications/clinical-practice-guidelines/'],
    ['Ministero della Salute: Piano Nazionale Prevenzione Vaccinale e calendario', 'https://www.salute.gov.it'],
    ['Istituto Superiore di Sanità: EpiCentro', 'https://www.epicentro.iss.it'],
    ['AIFA: schede tecniche e note', 'https://www.aifa.gov.it'],
    ['Normattiva: testi di legge (L. 833/1978, L. 24/2017, L. 219/2017, L. 91/1999, D.Lgs. 81/2008)', 'https://www.normattiva.it'],
    ['Wikimedia Commons: immagini con licenza libera (autore e licenza sotto ogni figura)', 'https://commons.wikimedia.org'],
    ['MIUR: pubblicazione dei quesiti e delle risposte delle prove SSM 2014, 2015 e 2016', 'https://scuole-specializzazione.miur.it/public/ssm16_pubblicazione_quesiti.php']
  ];
  page(head('Fonti', 'Gli appunti sono costruiti su manuali di riferimento e linee guida di società scientifiche e istituzioni. Ogni argomento elenca in fondo le proprie fonti. Le linee guida si aggiornano: controlla sempre la versione più recente sui siti ufficiali.') +
    panel('Siti ufficiali', `<table class="t"><tbody>${official.map(([n, u]) => `<tr><td>${esc(n)}</td><td class="r"><a href="${u}" target="_blank" rel="noopener">${u.replace('https://', '')}</a></td></tr>`).join('')}</tbody></table>`) +
    panel('Fonti citate negli argomenti', `<table class="t"><thead><tr><th>Fonte</th><th class="num">Argomenti</th></tr></thead><tbody>${(C.fonti || []).map(([f, n]) => `<tr><td>${esc(f)}</td><td class="num">${n}</td></tr>`).join('')}</tbody></table>`, plural((C.fonti || []).length, 'fonte', 'fonti')), 'narrow');
}

// ---------------- IMPOSTAZIONI ----------------
function viewSettings() {
  const size = JSON.stringify(S).length;
  page(head('Impostazioni e backup') +
    panel('Aspetto', `<table class="t"><tbody><tr><td class="n" style="width:200px">Tema</td><td><div class="seg">${[['auto', 'Automatico'], ['light', 'Chiaro'], ['dark', 'Scuro']].map(([v, l]) => `<button data-theme="${v}" class="${S.set.theme === v ? 'on' : ''}">${l}</button>`).join('')}</div></td></tr>
      <tr><td class="n">Testo degli appunti</td><td><div class="seg">${[[15, 'Piccolo'], [16.5, 'Normale'], [18, 'Grande'], [20, 'Molto grande']].map(([v, l]) => `<button data-fs="${v}" class="${S.set.fs == v ? 'on' : ''}">${l}</button>`).join('')}</div></td></tr></tbody></table>`) +
    panel('Obiettivi', `<div class="pad"><div class="form"><label>Domande al giorno<input type="number" id="goal" min="5" max="500" value="${S.set.goal}" style="width:100px"></label><label>Nuove flashcard al giorno<input type="number" id="newfc" min="0" max="500" value="${S.set.newFc}" style="width:100px"></label></div></div>`) +
    panel('Backup dei progressi', `<div class="pad"><p style="margin:0 0 12px">I progressi (argomenti letti, risposte, flashcard, simulazioni, note) sono salvati solo in questo browser (${Math.round(size / 1024)} KB). Esporta un backup ogni tanto, e prima di cambiare browser o computer.</p>
      <div class="acts"><button class="btn pri" data-act="export">Esporta backup</button><label class="btn">Importa backup<input type="file" id="imp" accept="application/json" hidden></label><button class="btn danger" data-act="reset">Azzera tutti i progressi</button></div></div>`), 'narrow');
  main.onclick = e => {
    const t = e.target.closest('[data-theme]'); if (t) { S.set.theme = t.dataset.theme; save(); applySettings(); viewSettings(); return; }
    const f = e.target.closest('[data-fs]'); if (f) { S.set.fs = +f.dataset.fs; save(); applySettings(); viewSettings(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'export') {
      const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `freessm-backup-${dayKey()}.json`; a.click();
    }
    if (b.dataset.act === 'reset' && confirm('Cancellare tutti i progressi? L\'operazione non si può annullare. Esporta prima un backup se vuoi conservarli.')) { S = defaults(); save(); localStorage.removeItem(SKEY); SESS = null; toast('Progressi azzerati'); route(); }
  };
  main.onchange = e => {
    if (e.target.id === 'newfc') { S.set.newFc = Math.max(0, +e.target.value || 0); save(); }
    if (e.target.id === 'goal') { S.set.goal = Math.max(5, +e.target.value || 40); save(); renderTop('impostazioni'); }
    if (e.target.id === 'imp' && e.target.files[0]) {
      const r = new FileReader();
      r.onload = () => { try { const d = JSON.parse(r.result); if (!d || d.v !== 1) throw 0; S = Object.assign(defaults(), d); S.set = Object.assign(defaults().set, S.set || {}); save(); toast('Backup importato'); route(); } catch (err) { toast('File non valido'); } };
      r.readAsText(e.target.files[0]);
    }
  };
}

// ---------------- CERCA ----------------
async function viewSearch(qraw) {
  const q = decodeURIComponent(qraw || '').trim();
  page('<p class="muted">Ricerca…</p>');
  await needSearch();
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const terms = norm(q).split(/\s+/).filter(w => w.length >= 2);
  const res = [];
  for (const d of FS.searchDocs) {
    const T = norm(d.t), X = norm(d.x);
    let sc = 0, ok = true, first = -1;
    for (const w of terms) {
      const inT = T.includes(w); const pos = X.indexOf(w);
      if (!inT && pos < 0) { ok = false; break; }
      if (inT) sc += 20;
      if (pos >= 0) { if (first < 0) first = pos; let c = 0, i = pos; while (i >= 0 && c < 30) { c++; i = X.indexOf(w, i + w.length); } sc += c; }
    }
    if (ok && terms.length) res.push({ d, sc, first });
  }
  res.sort((a, b) => b.sc - a.sc);
  const snip = (d, pos) => {
    if (pos < 0) return esc(d.x.slice(0, 200)) + '…';
    const a = Math.max(0, pos - 90); let s = esc(d.x.slice(a, a + 260));
    for (const w of terms) s = s.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
    return (a ? '…' : '') + s + '…';
  };
  page(head(`Risultati per «${esc(q)}»`, plural(res.length, 'argomento', 'argomenti')) +
    (res.length ? panel('Argomenti', res.slice(0, 80).map(r => `<div class="search-r"><a href="#/t/${r.d.id}/${encodeURIComponent(terms[0] || '')}"><b>${esc(r.d.t)}</b></a> <span class="tag">${esc(SUB[r.d.s].breve)}</span><div class="x">${snip(r.d, r.first)}</div></div>`).join(''), res.length > 80 ? 'primi 80' : '') : '<div class="panel empty">Nessun risultato.</div>'), 'narrow');
}

// ---------------- avvio ----------------
applySettings();
route();
})();
