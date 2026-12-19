// Ekrany. Dane tylko przez Magazyn, wybór treningów tylko przez plan.js.
const $ = (s, w = document) => w.querySelector(s);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));
const DNI = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const DNI_KR = ['nd.', 'pn.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];
const MIES = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const POSILKI = [['sniadanie', 'Śniadanie', 10], ['obiad', 'Obiad', 15], ['przekaska1', 'Przekąska', 17], ['kolacja', 'Kolacja', 21], ['przekaska2', 'Druga przekąska', 24]];
const GRUPY = { sniadanie: ['s1', 's2', 's3', 's4'], obiad: ['chili', 'curry', 'makaron', 'dorsz', 'zupa', 'ryz'], kolacja: ['k1', 'k2', 'k3', 'k4'], przekaska1: ['p1', 'p2', 'p3', 'p4'], przekaska2: ['p1', 'p2', 'p3', 'p4'] };
const WAZNOSC_ODLOZENIA = 7;
const SKOK_KG = 2.5;
let ekran = 'dzis';
let zakupyDni = 3;
let ileHistorii = 20;
let zegar = null;

const dzisiaj = () => dzienISO();
const ust = () => Magazyn.daj('ustawienia', 'glowne') || {};
const zapiszUst = (z) => Magazyn.zapisz('ustawienia', 'glowne', dzisiaj(), { ...ust(), ...z });
const stan = (d) => Magazyn.daj('dzien', d) || {};
const zapiszStan = (d, z) => Magazyn.zapisz('dzien', d, d, { ...stan(d), ...z });
const sluzba = (d) => czySluzba(d, ust().kotwica, stan(d));
const opisDnia = (d) => { const x = naDate(d); return `${DNI[x.getDay()]}, ${x.getDate()} ${MIES[x.getMonth()]}`; };
const krotkiDzien = (d) => { const x = naDate(d); return `${DNI_KR[x.getDay()]} ${x.getDate()}.${String(x.getMonth() + 1).padStart(2, '0')}`; };
const duza = (t) => t[0].toUpperCase() + t.slice(1);
const kgTekst = (k) => String(k).replace('.', ',');
const historia = () => Magazyn.lista('trening').map((w) => ({ ...w.dane, data: w.data, id: w.id, wpis: w }));
const odlozone = (d) => (ust().odlozone || []).filter((o) => roznica(d, o.od) >= 1 && roznica(d, o.od) <= WAZNOSC_ODLOZENIA).map((o) => o.id);
const nazwaTr = (h) => h.nazwa || (trening(h.typ) || {}).nazwa || 'Trening';

function dymek(t) { const e = $('#dymek'); e.textContent = t; e.className = 'w'; clearTimeout(dymek.t); dymek.t = setTimeout(() => { e.className = ''; }, 2600); }
function okno(html) { const o = $('#okno'); o.innerHTML = html; if (!o.open) { o.showModal(); } o.scrollTop = 0; }
function zamknij() { stopZegar(); $('#okno').close(); }

function naDzien(d, hist = historia(), odl = odlozone(d)) {
  const s = stan(d);
  return kontekst(d, hist, s, sluzba(d), odl, !!stan(przesun(d, -1)).wycinka);
}
function menuDnia(d) {
  const baza = JADLOSPIS[(naDate(d).getDay() + 6) % 7];
  const zm = stan(d).jedzenie || {};
  const b = { sniadanie: baza[0], obiad: baza[1], przekaska1: baza[2], kolacja: baza[3], przekaska2: baza[4] };
  Object.entries(zm).forEach(([k, v]) => { if (PRZEPISY[v]) { b[k] = v; } });
  return b;
}
const wyb = (nazwa, opcje, wart) => `<div class="wyb">${opcje.map(([v, t]) => `<button data-a="ustaw" data-pole="${nazwa}" data-v="${v}" aria-pressed="${String(wart) === String(v)}">${t}</button>`).join('')}</div>`;

// ---------- DZIŚ ----------
function wybraneDzis(d) {
  const s = stan(d); const c = naDzien(d);
  const lista = propozycje(c, s.pominiete || []);
  const pl = s.plan && trening(s.plan);
  if (pl && !(s.pominiete || []).includes(pl.id)) { return { c, lista: [pl, ...lista.filter((t) => t.id !== pl.id)].slice(0, 3), plan: pl }; }
  return { c, lista };
}
function rysujDzis() {
  const d = dzisiaj(); const s = stan(d); const { c, lista, plan } = wybraneDzis(d); const m = menuDnia(d);
  const zrobione = historia().filter((h) => h.data === d);
  const godz = new Date().getHours(); const nast = POSILKI.find((p) => godz < p[2]) || POSILKI[4];
  // Po zrobionym treningu nie namawiam na kolejny, chyba że ktoś sam chce
  const gotowe = zrobione.length > 0 && !s.jeszcze;
  const [pol, ...reszta] = gotowe ? [] : lista; const r = PRZEPISY[m[nast[0]]];
  const naPlan = plan && przeszkoda(plan, c);
  $('#ekran').innerHTML = `<div class="gora"><div><h1>${duza(opisDnia(d))}</h1><p class="s">${sluzba(d) ? 'Służba' : 'Dzień wolny od służby'}</p></div><button data-a="sluzba" data-d="${d}">${sluzba(d) ? 'Mam wolne' : 'Mam służbę'}</button></div>
  ${zrobione.map((h) => `<div class="k"><p class="ok">Zrobione dziś</p><h3>${esc(nazwaTr(h))}</h3><p class="s">${h.min || 0} min</p></div>`).join('')}
  <div class="duo"><div class="k"><p class="s">Trening</p>${pol ? `<h3>${pol.nazwa}</h3><p class="s">${pol.min} min. ${plan === pol ? 'Twój wybór na dziś.' : dlaczego(pol, c)}${naPlan ? ` Uwaga: ${naPlan}.` : ''}</p><button class="g" data-a="trening" data-id="${pol.id}">Robię</button>` : gotowe ? '<h3>Na dziś wystarczy</h3><p class="s">Teraz jedzenie i sen.</p>' : '<h3>Wolne</h3><p class="s">Dziś nic nie pasuje. Odpocznij.</p>'}</div>
  <div class="k"><p class="s">${nast[1]}</p><h3>${r.nazwa}</h3><p class="s">${r.czas}, ok. ${r.kcal} kcal, ${r.bialko} g białka</p><button class="g" data-a="przepis" data-id="${m[nast[0]]}">Przepis</button></div></div>
  ${pol ? `<div class="wiersz"><button data-a="odloz" data-id="${pol.id}">Odłóż trening</button><button data-a="wszystkie">Zamień na inny</button></div>` : `<div class="wiersz">${gotowe ? '<button data-a="jeszcze">Zrobię coś jeszcze</button>' : '<button data-a="wszystkie">Wybierz sam</button>'}</div>`}
  ${reszta.length ? `<h2>Albo</h2><div class="lista">${reszta.map((t) => `<button data-a="trening" data-id="${t.id}"><span><b>${t.nazwa}</b><small>${ROLE[t.rola]}</small></span><span class="p">${t.min} min</span></button>`).join('')}</div>` : ''}
  <details class="k" ${s.sily || s.czas || s.smog || s.wycinka || s.bol ? 'open' : ''}><summary>Jak dziś jest?</summary>
  <p class="s">Siły</p>${wyb('sily', [['dobrze', 'Dobrze'], ['srednio', 'Średnio'], ['slabo', 'Słabo']], c.sily)}
  <p class="s">Czas na trening</p>${wyb('czas', [[20, '20 min'], [45, '45 min'], [60, '60 min'], [90, '90 min'], [240, 'Dużo']], c.czas)}
  <p class="s">Co jeszcze?</p><div class="wyb"><button data-a="przel" data-pole="smog" aria-pressed="${!!s.smog}">Smog</button><button data-a="przel" data-pole="wycinka" aria-pressed="${!!s.wycinka}">Była wycinka</button></div>
  <p class="s">Coś boli?</p>${wyb('bol', [['', 'Nie'], ...Object.entries(BOL)], s.bol || '')}${s.bol ? '<p class="s">Gdy ból narasta, promieniuje albo nie mija po kilku dniach, idź do lekarza lub fizjoterapeuty.</p>' : ''}</details>
  <h2>Jedzenie dziś</h2><div class="lista">${POSILKI.map(([k, n]) => `<button data-a="posilek" data-k="${k}" data-d="${d}"><span><small>${n}</small><b>${PRZEPISY[m[k]].nazwa}</b></span><span class="p">${PRZEPISY[m[k]].bialko} g białka</span></button>`).join('')}</div>
  ${pol && pol.rola === 'sila' ? '<p class="s">Do siły dołóż: banan 1,5 godziny przed i kakao po treningu.</p>' : ''}${pol && pol.rola === 'dlugi' ? '<p class="s">Do dłuższego wysiłku dołóż: 2 banany, bułkę z miodem i kakao po powrocie.</p>' : ''}
  <div class="k"><p class="s">Na dziś</p><p>${PORADY[((roznica(d, '2026-01-01') % PORADY.length) + PORADY.length) % PORADY.length]}</p></div>`;
}

// ---------- TYDZIEŃ ----------
function prognoza(dni = 10) {
  const hist = historia(); const wynik = []; let odl = ust().odlozone || [];
  for (let i = 0; i < dni; i += 1) {
    const d = przesun(dzisiaj(), i); const s = stan(d); const jest = hist.filter((h) => h.data === d && !h.sym);
    const c = naDzien(d, hist, odl.filter((o) => roznica(d, o.od) >= 1 && roznica(d, o.od) <= WAZNOSC_ODLOZENIA).map((o) => o.id));
    const t = (s.plan && trening(s.plan)) || propozycje(c, s.pominiete || [])[0];
    wynik.push({ d, t, jest, reczny: !!s.plan });
    if (!jest.length && t) { hist.push({ data: d, typ: t.id, rola: t.rola, sym: true }); odl = odl.filter((o) => o.id !== t.id); }
  }
  return wynik;
}
function rysujTydzien() {
  const od = przesun(dzisiaj(), -6); const ost = historia().filter((h) => h.data >= od && h.data <= dzisiaj());
  const ile = (r) => ost.filter((h) => h.rola === r).length;
  $('#ekran').innerHTML = `<h1>Tydzień</h1><p class="s">Propozycje układają się na nowo po każdym treningu. Dotknij dnia, żeby coś zmienić.</p>
  <h2>Ostatnie 7 dni</h2><div class="licz">${['sila', 'dlugi', 'akcent'].map((r) => `<div class="k"><b>${ile(r)}</b><span class="s">${ROLE[r]}</span></div>`).join('')}</div>
  <h2>Najbliższe dni</h2><div class="lista">${prognoza().map(({ d, t, jest, reczny }) => `<button class="${sluzba(d) ? 'sl' : ''}" data-a="dzien" data-d="${d}"><span><small>${duza(krotkiDzien(d))}${sluzba(d) ? ', służba' : ''}</small><b>${jest.length ? jest.map((h) => esc(nazwaTr(h))).join(', ') : t ? t.nazwa : 'Wolne'}</b></span><span class="p">${jest.length ? 'zrobione' : reczny ? 'Twój wybór' : t ? `${t.min} min` : ''}</span></button>`).join('')}</div>
  <div class="wiersz"><button data-a="kotwica">Zmień rytm służb</button></div>`;
}
function oknoDnia(d) {
  const s = stan(d);
  okno(`<h2 style="margin-top:0">${duza(opisDnia(d))}</h2><div class="wiersz"><button data-a="sluzba" data-d="${d}">${sluzba(d) ? 'Mam wolne lub urlop' : 'Mam służbę'}</button>${s.plan ? `<button data-a="planuj" data-d="${d}" data-id="">Wróć do propozycji</button>` : ''}</div>
  <h2>Przenieś tu trening</h2><div class="lista">${TRENINGI.map((t) => `<button data-a="planuj" data-d="${d}" data-id="${t.id}"><span><b>${t.nazwa}</b><small>${ROLE[t.rola]}</small></span><span class="p">${s.plan === t.id ? 'wybrany' : `${t.min} min`}</span></button>`).join('')}</div><div class="wiersz"><button data-a="zamknij">Zamknij</button></div>`);
}

// ---------- TRENING ----------
function ostatniKg(id) { return Magazyn.lista('ciezar').find((w) => w.dane.cw === id); }
function rekordKg(id) { return Math.max(0, ...Magazyn.lista('ciezar').filter((w) => w.dane.cw === id).map((w) => w.dane.kg)); }
const BEZ_KG = ['pompki', 'podciag', 'deska', 'mostek1', 'stopien'];
const foto = (c) => `<div class="foto">${c.foto ? `<img src="obrazy/${c.foto}" alt="" style="width:100%">` : c.obrazy ? c.obrazy.map((o) => `<img src="obrazy/${o}" alt="" loading="lazy">`).join('') : c.rys || ''}</div>`;
function kartaCw(id, zapis, serie) {
  const c = CWICZENIA[id]; const o = ostatniKg(id); const prop = o ? o.dane.kg + (o.dane.czysto ? SKOK_KG : 0) : null;
  const dawka = serie ? c.dawka.replace(/^\d+ (serie|przejścia)/, `${serie} $1`) : c.dawka;
  return `<div class="k cw" data-cw="${id}">${foto(c)}<h3>${c.nazwa}</h3><p class="ok">${dawka}</p><p>${c.opis}</p><p class="mini">Jak zrobić</p><ol>${c.jak.map((x) => `<li>${x}</li>`).join('')}</ol><p class="mini">Nie rób tego</p><ul class="nie">${c.nie.map((x) => `<li>${x}</li>`).join('')}</ul>
  ${zapis && !BEZ_KG.includes(id) ? `<p class="s" style="margin-top:10px">${o ? `Ostatnio ${kgTekst(o.dane.kg)} kg. Dziś spróbuj ${kgTekst(prop)} kg.` : 'Pierwszy raz: weź tyle, żeby zostały Ci 3 powtórzenia zapasu.'}</p><div class="kg"><input type="text" inputmode="decimal" aria-label="Kilogramy: ${c.nazwa}" placeholder="${o ? kgTekst(prop) : 'kg'}"><button data-a="czysto" aria-pressed="false">Poszło czysto</button></div>` : ''}
  ${zapis ? '<div class="wiersz"><button data-a="zrobcw">Zrobione</button><button data-a="przerwa">Przerwa 75 s</button></div>' : ''}</div>`;
}
const kartaProsta = (c) => `<div class="k">${foto(c)}<h3>${c.nazwa}</h3><p class="ok">${c.dawka}</p><p>${c.opis}</p></div>`;
function oknoTreningu(id) {
  const t = trening(id); const c = naDzien(dzisiaj()); const bezL = c.bol === 'lokiec';
  const cw = (t.cw || []).filter((x) => !(bezL && CW_LOKIEC.includes(x))); const dod = (t.dodatki || []).filter((x) => !(bezL && CW_LOKIEC.includes(x)));
  okno(`<div class="gora"><div><h1>${t.nazwa}</h1><p class="s">${t.min} min, ${ROLE[t.rola].toLowerCase()}</p></div><button data-a="zamknij">Zamknij</button></div><div id="zegar"></div>
  ${bezL && t.cw ? '<p class="k">Pominąłem ćwiczenia, które obciążają łokieć.</p>' : ''}
  ${(t.kroki || []).length ? `<div class="k"><ol>${t.kroki.map((k) => `<li>${k}</li>`).join('')}</ol>${t.zegar ? `<div class="wiersz"><button data-a="zegar" data-id="${id}">Włącz odliczanie</button></div>` : ''}</div>` : ''}
  ${t.cw ? `<details class="k"><summary>Rozgrzewka, 8 minut</summary>${ROZGRZEWKA.map(kartaProsta).join('')}</details><p class="s">Między seriami odpocznij 60-90 sekund. Zostaw 2-3 powtórzenia zapasu. Na suwnicy ustaw ograniczniki.</p>${cw.map((x) => kartaCw(x, true, t.serie)).join('')}` : ''}
  ${dod.length ? `<details class="k"><summary>Dodatki, gdy masz jeszcze 10 minut</summary>${dod.map((x) => kartaCw(x, true)).join('')}</details>` : ''}
  ${t.mob ? MOBILNOSC.map(kartaProsta).join('') : ''}
  <button class="g" style="width:100%" data-a="koniec" data-id="${id}">Skończyłem</button>`);
}
function zbierzKg() {
  const bledne = []; const w = [];
  document.querySelectorAll('#okno [data-cw]').forEach((k) => {
    const pole = $('.kg input', k); if (!pole || !pole.value.trim()) { return; }
    const kg = Number(pole.value.trim().replace(',', '.'));
    if (!(kg > 0 && kg <= 400)) { bledne.push(pole); return; }
    w.push({ cw: k.dataset.cw, kg, czysto: $('[data-a=czysto]', k).getAttribute('aria-pressed') === 'true' });
  });
  return { bledne, w };
}
let czekaKg = [];
function oknoOceny(id, h) {
  const t = trening(id) || {};
  okno(`<h1>${h ? 'Popraw wpis' : 'Jak było?'}</h1><p class="s">${h ? esc(nazwaTr(h)) : t.nazwa}</p><form data-form="ocena" data-id="${id}" data-wpis="${h ? esc(h.id) : ''}">
  <label class="pole">Dzień<input type="date" name="data" max="${dzisiaj()}" value="${h ? h.data : dzisiaj()}" required></label>
  <label class="pole">Ile minut<input type="number" name="min" min="1" max="2000" inputmode="numeric" value="${h ? h.min : t.min}" required></label>
  <label class="pole">Zadowolenie<select name="ocena">${[[5, '5, świetnie'], [4, '4, dobrze'], [3, '3, w porządku'], [2, '2, słabo'], [1, '1, źle']].map(([v, n]) => `<option value="${v}" ${(h ? h.ocena : 4) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
  <label class="pole">Jak ciężko, od 1 do 10<input type="number" name="trudnosc" min="1" max="10" inputmode="numeric" value="${(h && h.trudnosc) || 5}"></label>
  <label class="pole">Coś bolało?<select name="bolalo">${[['', 'Nie'], ...Object.entries(BOL)].map(([v, n]) => `<option value="${v}" ${h && h.bolalo === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
  <label class="pole">Krótka uwaga<textarea name="uwagi" maxlength="500">${h ? esc(h.uwagi) : ''}</textarea></label>
  <button class="g" style="width:100%">Zapisz</button></form><div class="wiersz">${h ? `<button data-a="usun" data-id="${esc(h.id)}">Usuń wpis</button>` : ''}<button data-a="zamknij">Anuluj</button></div>`);
}
function zapiszOcene(f) {
  const d = Object.fromEntries(new FormData(f)); const stary = f.dataset.wpis && Magazyn.daj('trening', f.dataset.wpis); const t = trening(f.dataset.id);
  const dane = { ...(stary || { typ: t.id, nazwa: t.nazwa, rola: t.rola }), min: Number(d.min), ocena: Number(d.ocena), trudnosc: Number(d.trudnosc), bolalo: d.bolalo, uwagi: d.uwagi.trim() };
  const id = f.dataset.wpis || `t-${Date.now()}`;
  const lista = [{ rodzaj: 'trening', id, data: d.data, dane }];
  czekaKg.forEach((k) => lista.push({ rodzaj: 'ciezar', id: `${id}-${k.cw}`, data: d.data, dane: k }));
  const rek = czekaKg.filter((k) => rekordKg(k.cw) > 0 && k.kg > rekordKg(k.cw));
  if (!stary) { const u = ust(); if ((u.odlozone || []).some((o) => o.id === t.id)) { lista.push({ rodzaj: 'ustawienia', id: 'glowne', data: dzisiaj(), dane: { ...u, odlozone: u.odlozone.filter((o) => o.id !== t.id) } }); } }
  if (!stary && d.data === dzisiaj()) { lista.push({ rodzaj: 'dzien', id: d.data, data: d.data, dane: { ...stan(d.data), jeszcze: false } }); }
  Magazyn.zapiszWiele(lista); czekaKg = []; zamknij(); rysuj();
  dymek(rek.length ? `Nowy rekord: ${CWICZENIA[rek[0].cw].nazwa}, ${kgTekst(rek[0].kg)} kg` : 'Zapisane');
}

// ---------- ZEGAR ----------
let audio = null; let blokada = null;
function sygnal() { if (navigator.vibrate) { navigator.vibrate(300); } if (!audio) { return; } const o = audio.createOscillator(); const g = audio.createGain(); g.gain.value = 0.15; o.frequency.value = 880; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.25); }
function stopZegar() { clearInterval(zegar); zegar = null; if (blokada) { blokada.release().catch(() => {}); blokada = null; } const z = $('#zegar'); if (z) { z.innerHTML = ''; } }
function startZegar(etapy) {
  stopZegar(); audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  if (navigator.wakeLock) { navigator.wakeLock.request('screen').then((b) => { if (zegar) { blokada = b; } else { b.release(); } }).catch(() => {}); }
  let i = 0; let koniec = Date.now() + etapy[0][1] * 1000;
  const tik = () => {
    while (Date.now() >= koniec) { sygnal(); i += 1; if (i >= etapy.length) { stopZegar(); dymek('Koniec odliczania'); return; } koniec += etapy[i][1] * 1000; }
    const s = Math.ceil((koniec - Date.now()) / 1000); const z = $('#zegar'); if (!z) { stopZegar(); return; }
    z.innerHTML = `<div class="zegar"><span>${etapy[i][0]}</span><b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b><button data-a="stop">Stop</button></div>`;
  };
  zegar = setInterval(tik, 250); tik();
}

// ---------- JEDZENIE ----------
function oknoPrzepisu(id) {
  const p = PRZEPISY[id];
  okno(`<div class="gora"><div><h1>${p.nazwa}</h1><p class="s">${p.czas}, ${p.porcje === 2 ? 'na 2 porcje' : '1 porcja'}. ${p.porcje === 2 ? 'Porcja ok.' : 'Ok.'} ${p.kcal} kcal, ${p.bialko} g białka</p></div><button data-a="zamknij">Zamknij</button></div>
  <div class="k">${p.skladniki.map((s) => `<div class="skl"><b>${duza(s.co)}</b><span>${s.miara} (${s.g}\u00a0${PRODUKTY[s.co].ml ? 'ml' : 'g'})</span></div>`).join('')}${p.doSmaku ? `<p class="s" style="margin-top:8px">Do smaku: ${p.doSmaku}</p>` : ''}</div>
  <div class="k"><ol>${p.kroki.map((k) => `<li>${k}</li>`).join('')}</ol></div>${p.rada ? `<p class="s">${p.rada}</p>` : ''}`);
}
function oknoPosilku(d, k) {
  const ter = menuDnia(d)[k];
  okno(`<h1>${PRZEPISY[ter].nazwa}</h1><p class="s">${duza(opisDnia(d))}</p><div class="wiersz"><button class="g" data-a="przepis" data-id="${ter}">Pokaż przepis</button></div><h2>Zamień na</h2><div class="lista">${GRUPY[k].filter((x) => x !== ter).map((x) => `<button data-a="zamienposilek" data-d="${d}" data-k="${k}" data-id="${x}"><b>${PRZEPISY[x].nazwa}</b><span class="p">${PRZEPISY[x].bialko} g białka</span></button>`).join('')}</div><div class="wiersz"><button data-a="zamknij">Zamknij</button></div>`);
}
function zakupy() {
  const suma = {};
  for (let i = 0; i < zakupyDni; i += 1) { Object.values(menuDnia(przesun(dzisiaj(), i))).forEach((id) => { const p = PRZEPISY[id]; p.skladniki.forEach((s) => { suma[s.co] = (suma[s.co] || 0) + s.g / p.porcje; }); }); }
  const dzialy = {};
  Object.entries(suma).forEach(([co, g]) => { const p = PRODUKTY[co]; const n = Math.max(1, Math.ceil(g / p.opak - 0.05)); (dzialy[p.dzial] = dzialy[p.dzial] || []).push([co, ['szt.', 'kg'].includes(p.jedn) ? `${n} ${p.jedn}` : `${n} x ${p.jedn}`]); });
  return dzialy;
}
const WOKOL = [['Siła', 'Półtorej godziny przed: kanapka z indykiem i banan. W trakcie woda, ok. 500 ml. Po: kakao z 400 ml mleka sojowego, 2 łyżek kakao i łyżki miodu, a godzinę później kolacja.'],
  ['Bieg lub rower do 60 minut', 'Jedz normalnie 2-3 godziny wcześniej. W trakcie nic albo woda. Po: najbliższy posiłek z planu.'],
  ['HIIT lub mocny trenażer', '2 godziny przed: 2 kromki chleba z miodem i banan. W trakcie 500-750 ml wody. Po: skyr z bananem, potem zwykły posiłek.'],
  ['Teren i góry ponad 75 minut', '2-3 godziny przed: owsianka z bananem, bez orzechów. Na godzinę: 500 ml izotoniku i 2-3 daktyle albo banan. Po: kakao i bułka z miodem, do 2 godzin obiad.'],
  ['Domowy izotonik', 'Pół litra soku jabłkowego, pół litra wody i ćwierć płaskiej łyżeczki soli.'],
  ['3 dni przed długimi zawodami', 'Zwykły dzień z jadłospisu. Nic nowego.'],
  ['2 dni przed', 'Owsianka z bananem i miodem. Na obiad 120 g suchego ryżu, kurczak i gotowana marchew. 2 bułki z dżemem i jogurt. Na kolację 120 g suchego makaronu z passatą.'],
  ['Dzień przed', '2 białe bułki z dżemem i banan. 4 wafle ryżowe z miodem. 130 g suchego białego ryżu z kurczakiem. Banan i szklanka soku. Do 19:00 makaron z passatą i indykiem. Bez fasoli, kapusty i surowych warzyw.'],
  ['Dzień zawodów', '2,5-3 godziny przed: 2 białe bułki z dżemem, banan, herbata lub kawa i woda. Na godzinę wysiłku: 500 ml izotoniku i ok. 30 g żelków albo banan. Cola na drugą połowę.'],
  ['Po zawodach', 'Do godziny: kakao i bułka z miodem. Do 3 godzin: curry z ryżem albo makaron z indykiem. Wieczorem szakszuka z chlebem.']];
function rysujJedzenie() {
  const odh = ust().zakupy || {}; const z = zakupy();
  $('#ekran').innerHTML = `<h1>Jedzenie</h1><p class="s">Dotknij posiłku, żeby zobaczyć przepis albo go zamienić.</p>
  ${[0, 1, 2].map((i) => { const d = przesun(dzisiaj(), i); const m = menuDnia(d); return `<h2>${i === 0 ? 'Dziś' : duza(opisDnia(d))}${sluzba(d) ? ', służba' : ''}</h2><div class="lista">${POSILKI.map(([k, n]) => `<button data-a="posilek" data-k="${k}" data-d="${d}"><span><small>${n}</small><b>${PRZEPISY[m[k]].nazwa}</b></span><span class="p">${PRZEPISY[m[k]].czas}</span></button>`).join('')}</div>`; }).join('')}
  <h2>Zakupy</h2><div class="wyb">${[3, 5, 7].map((n) => `<button data-a="ilezak" data-v="${n}" aria-pressed="${zakupyDni === n}">${n} dni</button>`).join('')}</div>
  ${Object.entries(z).map(([dz, l]) => `<div class="k"><h3>${dz}</h3>${l.sort((a, b) => a[0].localeCompare(b[0], 'pl')).map(([co, ile]) => `<label class="zak"><input type="checkbox" data-zak="${esc(co)}" ${odh[co] ? 'checked' : ''}><span>${duza(co)}</span><b>${ile}</b></label>`).join('')}</div>`).join('')}
  <p class="s">Przyprawy, czosnek, cytryny i zioła dokup według przepisów.</p><div class="wiersz"><button data-a="czysczak">Wyczyść odhaczone</button></div>
  <h2>Wokół treningu i zawodów</h2>${WOKOL.map(([t, o]) => `<details class="k"><summary>${t}</summary><p>${o}</p></details>`).join('')}`;
}

// ---------- HISTORIA ----------
function podsumuj(od, do_) {
  const l = historia().filter((h) => h.data >= od && h.data <= do_); const ile = (r) => l.filter((h) => h.rola === r).length;
  return { dni: new Set(l.map((h) => h.data)).size, godz: Math.round(l.reduce((s, h) => s + (h.min || 0), 0) / 60), sila: ile('sila'), dlugi: ile('dlugi'), akcent: ile('akcent'), l };
}
function rysujHistorie() {
  const d = dzisiaj(); const a = podsumuj(przesun(d, -27), d); const b = podsumuj(przesun(d, -55), przesun(d, -28)); const w = historia(); const pom = Magazyn.lista('pomiar');
  const cw = [...new Set(Magazyn.lista('ciezar').map((x) => x.dane.cw))].filter((x) => CWICZENIA[x]);
  const kaf = (n, k) => `<div class="k"><b>${a[k]}</b><span class="s">${n}<br>wcześniej ${b[k]}</span></div>`;
  $('#ekran').innerHTML = `<h1>Historia</h1><h2>Ostatnie 4 tygodnie</h2><div class="licz">${kaf('Dni z ruchem', 'dni')}${kaf('Godziny', 'godz')}${kaf('Siła', 'sila')}${kaf('Dłuższe', 'dlugi')}${kaf('Mocne', 'akcent')}</div>
  <h2>Twoje ciężary</h2>${cw.length ? `<div class="lista">${cw.map((x) => `<div><span><b>${CWICZENIA[x].nazwa}</b><small>Ostatnio ${kgTekst(ostatniKg(x).dane.kg)} kg</small></span><span class="p">rekord<br>${kgTekst(rekordKg(x))} kg</span></div>`).join('')}</div>` : '<p class="s">Pojawią się po pierwszym treningu siłowym z wpisanymi kilogramami.</p>'}
  <h2>Waga i pas</h2>${pom.length ? `<div class="lista">${pom.slice(0, 6).map((p) => `<div><span>${krotkiDzien(p.data)}</span><span class="p">${p.dane.waga ? `${kgTekst(p.dane.waga)} kg` : ''}${p.dane.waga && p.dane.pas ? ', ' : ''}${p.dane.pas ? `pas ${kgTekst(p.dane.pas)} cm` : ''}</span></div>`).join('')}</div>` : ''}
  <form class="k" data-form="pomiar"><p class="s">Raz na 2 tygodnie, rano. Pas mierz na wysokości pępka.</p><div class="kg"><input name="waga" inputmode="decimal" aria-label="Waga w kilogramach" placeholder="Waga, kg"><input name="pas" inputmode="decimal" aria-label="Pas w centymetrach" placeholder="Pas, cm"></div><div class="wiersz"><button>Zapisz pomiar</button></div></form>
  <h2>Treningi (${w.length})</h2>${w.length ? `<div class="lista">${w.slice(0, ileHistorii).map((h) => `<button data-a="wpis" data-id="${esc(h.id)}"><span><small>${krotkiDzien(h.data)}.${h.data.slice(0, 4)}</small><b>${esc(nazwaTr(h))}</b><small>${[h.km ? `${kgTekst(h.km)} km` : '', h.tetno ? `tętno ${h.tetno}` : '', h.ocena ? `ocena ${h.ocena}` : ''].filter(Boolean).join(', ')}</small>${h.uwagi ? `<small>${esc(h.uwagi)}</small>` : ''}</span><span class="p">${h.min || 0} min</span></button>`).join('')}</div>${w.length > ileHistorii ? '<div class="wiersz"><button data-a="wiecej">Pokaż więcej</button></div>' : ''}` : '<p class="s">Wgraj plik z Garmina albo zapisz pierwszy trening.</p>'}
  <div class="wiersz"><button data-a="dopisz">Dopisz trening</button></div>
  <h2>Archiwum</h2><div class="wiersz"><button data-a="plik" data-co="garmin">Wgraj plik z Garmina</button><button data-a="raport">Raport dla trenera</button><button data-a="kopia">Zapisz kopię do pliku</button><button data-a="plik" data-co="kopia">Wczytaj kopię</button><button data-a="wyloguj">Wyloguj</button></div>
  <p class="s" id="stan">${Magazyn.PROBA ? 'Tryb próbny: dane tylko w tej przeglądarce.' : ''}</p>`;
}
function wybierzPlik(co) {
  const p = document.createElement('input'); p.type = 'file'; p.accept = co === 'garmin' ? '.csv,text/csv' : '.json,application/json';
  p.onchange = async () => { try { const t = await p.files[0].text(); if (co === 'garmin') { wgrajGarmin(t); } else { wczytajKopie(t); } rysuj(); } catch (e) { dymek(e instanceof SyntaxError ? 'Tego pliku nie da się odczytać.' : e.message); } };
  p.click();
}
function wgrajGarmin(tekst) {
  const mamy = historia(); const id = new Set(mamy.flatMap((h) => [h.id, h.garmin])); const wolne = mamy.filter((h) => h.id.startsWith('t-') && !h.garmin); const nowe = [];
  // Usunięte ręcznie wpisy też pomijam, żeby nie wracały
  Magazyn.wszystko().filter((w) => w.usuniety && w.rodzaj === 'trening').forEach((w) => id.add(w.id));
  zGarmina(tekst).filter((g) => !id.has(g.id)).forEach((g) => {
    const i = wolne.findIndex((h) => h.data === g.data && h.rola === g.dane.rola);
    if (i < 0) { nowe.push({ rodzaj: 'trening', ...g }); return; }
    const [h] = wolne.splice(i, 1); const { min, km, tetno, wznios } = g.dane;
    nowe.push({ rodzaj: 'trening', id: h.id, data: h.data, dane: { ...h.wpis.dane, min, km, tetno, wznios, garmin: g.id } });
  });
  if (nowe.length) { Magazyn.zapiszWiele(nowe); }
  dymek(nowe.length ? `Dodane lub uzupełnione treningi: ${nowe.length}` : 'Wszystko już jest w historii');
}
function zapiszPlik(nazwa, tekst) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([tekst], { type: 'application/json' })); a.download = nazwa; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function wczytajKopie(t) {
  const k = JSON.parse(t); const RODZ = ['trening', 'ciezar', 'pomiar', 'dzien', 'ustawienia'];
  if (k.program !== 'Trener' || !Array.isArray(k.wpisy) || !k.wpisy.every((w) => w && RODZ.includes(w.rodzaj) && typeof w.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(w.data) && w.dane && typeof w.dane === 'object')) { throw new Error('To nie jest kopia z Trenera.'); }
  if (!confirm(`Wczytać ${k.wpisy.length} wpisów? Zastąpią te same wpisy w historii.`)) { return; }
  Magazyn.zapiszWiele(k.wpisy); dymek('Kopia wczytana');
}
function raport() {
  const d = dzisiaj(); const a = podsumuj(przesun(d, -27), d); const kg = Magazyn.lista('ciezar').filter((x) => x.data >= przesun(d, -27)); const pom = Magazyn.lista('pomiar').slice(0, 4);
  return [`RAPORT DLA TRENERA, ${przesun(d, -27)} do ${d}`, `Dni z ruchem: ${a.dni}, godziny: ${a.godz}, siła: ${a.sila}, dłuższe: ${a.dlugi}, mocne: ${a.akcent}`, '', 'TRENINGI',
    ...a.l.map((h) => `${h.data} ${nazwaTr(h)} ${h.min || 0} min${h.km ? ` ${h.km} km` : ''}${h.tetno ? ` tętno ${h.tetno}` : ''}${h.ocena ? ` ocena ${h.ocena}/5` : ''}${h.trudnosc ? ` trudność ${h.trudnosc}/10` : ''}${h.bolalo ? ` BÓL: ${BOL[h.bolalo]}` : ''}${h.uwagi ? ` | ${h.uwagi}` : ''}`),
    '', 'CIĘŻARY', ...kg.map((x) => `${x.data} ${CWICZENIA[x.dane.cw] ? CWICZENIA[x.dane.cw].nazwa : x.dane.cw} ${x.dane.kg} kg${x.dane.czysto ? ', czysto' : ''}`), '', 'POMIARY', ...pom.map((p) => `${p.data} waga ${p.dane.waga || '-'} pas ${p.dane.pas || '-'}`)].join('\n');
}

// ---------- ZDARZENIA ----------
function oknoKotwica() { okno(`<h1>Rytm służb</h1><p>Podaj datę dowolnej służby. Resztę policzę co 3 dni.</p><form data-form="kotwica"><label class="pole">Data służby<input type="date" name="data" value="${ust().kotwica || dzisiaj()}" required></label><button class="g" style="width:100%">Zapisz</button></form>`); }
const AKCJE = {
  zamknij,
  stop: stopZegar,
  trening: (b) => oknoTreningu(b.dataset.id),
  przepis: (b) => oknoPrzepisu(b.dataset.id),
  posilek: (b) => oknoPosilku(b.dataset.d, b.dataset.k),
  zamienposilek: (b) => { const { d, k, id } = b.dataset; zapiszStan(d, { jedzenie: { ...(stan(d).jedzenie || {}), [k]: id } }); zamknij(); rysuj(); dymek('Posiłek zamieniony'); },
  dzien: (b) => oknoDnia(b.dataset.d),
  planuj: (b) => { const { d, id } = b.dataset; zapiszStan(d, { plan: id || null, pominiete: (stan(d).pominiete || []).filter((x) => x !== id) }); zamknij(); rysuj(); },
  sluzba: (b) => { const d = b.dataset.d; zapiszStan(d, { sluzba: !sluzba(d), czas: null }); if ($('#okno').open) { zamknij(); } rysuj(); dymek('Kolejne służby bez zmian'); },
  ustaw: (b) => { const { pole, v } = b.dataset; zapiszStan(dzisiaj(), { [pole]: pole === 'czas' ? Number(v) : v || null }); rysuj(); },
  przel: (b) => { const p = b.dataset.pole; zapiszStan(dzisiaj(), { [p]: !stan(dzisiaj())[p] }); rysuj(); },
  wszystkie: () => { const c = naDzien(dzisiaj()); okno(`<div class="gora"><h1>Wybierz trening</h1><button data-a="zamknij">Zamknij</button></div><div class="lista" style="margin-top:14px">${TRENINGI.map((t) => [t, przeszkoda(t, c)]).sort((a, b) => Boolean(a[1]) - Boolean(b[1])).map(([t, p]) => `<button data-a="trening" data-id="${t.id}"><span><b>${t.nazwa}</b><small>${ROLE[t.rola]}${p ? `. Uwaga: ${p}` : ''}</small></span><span class="p">${t.min} min</span></button>`).join('')}</div>`); },
  jeszcze: () => { zapiszStan(dzisiaj(), { jeszcze: true }); rysuj(); },
  odloz: (b) => okno(`<h1>Dlaczego odkładasz?</h1><p class="s">Trening wróci w dobrym momencie. Po tygodniu sam zniknie.</p><div class="lista" style="margin-top:14px">${Object.entries(POWODY).map(([k, n]) => `<button data-a="powod" data-id="${b.dataset.id}" data-k="${k}"><b>${n}</b></button>`).join('')}</div><div class="wiersz"><button data-a="zamknij">Anuluj</button></div>`),
  powod: (b) => {
    const d = dzisiaj(); const { id, k } = b.dataset; const s = stan(d); const z = { pominiete: [...new Set([...(s.pominiete || []), id])], plan: s.plan === id ? null : s.plan || null };
    if (k === 'zmeczenie') { z.sily = 'slabo'; } if (k === 'czas') { z.czas = 20; }
    if (k === 'wyjazd') { z.pominiete = TRENINGI.map((t) => t.id); }
    zapiszStan(d, z); zapiszUst({ odlozone: [...(ust().odlozone || []).filter((o) => o.id !== id && roznica(d, o.od) <= WAZNOSC_ODLOZENIA), { id, od: d, powod: k }] });
    if (k === 'bol') { okno(`<h1>Co boli?</h1><div class="lista" style="margin-top:14px">${Object.entries(BOL).map(([x, n]) => `<button data-a="boli" data-v="${x}"><b>${n}</b></button>`).join('')}</div>`); return; }
    zamknij(); rysuj(); dymek('Odłożone');
  },
  boli: (b) => { zapiszStan(dzisiaj(), { bol: b.dataset.v }); zamknij(); rysuj(); dymek('Odłożone. Dobrałem coś innego.'); },
  czysto: (b) => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'),
  zrobcw: (b) => { const k = b.closest('.cw'); k.classList.toggle('zrob'); b.textContent = k.classList.contains('zrob') ? 'Gotowe' : 'Zrobione'; },
  przerwa: () => startZegar([['Przerwa', 75]]),
  zegar: (b) => startZegar(trening(b.dataset.id).zegar),
  koniec: (b) => { const { bledne, w } = zbierzKg(); if (bledne.length) { bledne[0].focus(); dymek('Sprawdź kilogramy, np. 42,5'); return; } czekaKg = w; stopZegar(); oknoOceny(b.dataset.id); },
  wpis: (b) => { const h = historia().find((x) => x.id === b.dataset.id); czekaKg = []; oknoOceny(h.typ, h); },
  usun: (b) => { if (!confirm('Usunąć ten trening z historii?')) { return; } const { id } = b.dataset; Magazyn.lista('ciezar').filter((w) => w.id.startsWith(`${id}-`)).forEach(Magazyn.usun); Magazyn.usun(Magazyn.lista('trening').find((w) => w.id === id)); zamknij(); rysuj(); },
  dopisz: () => okno(`<h1>Co zrobiłeś?</h1><div class="lista" style="margin-top:14px">${TRENINGI.map((t) => `<button data-a="koniec" data-id="${t.id}"><b>${t.nazwa}</b></button>`).join('')}</div><div class="wiersz"><button data-a="zamknij">Anuluj</button></div>`),
  wiecej: () => { ileHistorii += 50; const y = scrollY; rysujHistorie(); scrollTo(0, y); },
  ilezak: (b) => { zakupyDni = Number(b.dataset.v); const y = scrollY; rysujJedzenie(); scrollTo(0, y); },
  czysczak: () => { zapiszUst({ zakupy: {} }); const y = scrollY; rysujJedzenie(); scrollTo(0, y); },
  plik: (b) => wybierzPlik(b.dataset.co),
  kopia: () => { zapiszPlik(`trener-kopia-${dzisiaj()}.json`, JSON.stringify({ program: 'Trener', utworzono: new Date().toISOString(), wpisy: Magazyn.wszystko() })); dymek('Kopia zapisana w Pobranych'); },
  raport: async () => { const t = raport(); try { await navigator.clipboard.writeText(t); dymek('Skopiowane. Wklej w rozmowie z trenerem.'); } catch (e) { okno(`<h1>Raport</h1><textarea readonly style="min-height:50vh">${esc(t)}</textarea><div class="wiersz"><button data-a="zamknij">Zamknij</button></div>`); } },
  wyloguj: async () => { if (!confirm('Wylogować na tym urządzeniu? Historia zostaje w bazie.')) { return; } try { await Magazyn.wyloguj(); location.reload(); } catch (e) { dymek(e.message); } },
  kotwica: oknoKotwica,
  ...AKCJE_BIEZNI,
};
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-ekran]'); if (n) { ekran = n.dataset.ekran; rysuj(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-a]'); if (b) { AKCJE[b.dataset.a](b); }
});
document.addEventListener('change', (e) => { const co = e.target.dataset.zak; if (co) { zapiszUst({ zakupy: { ...(ust().zakupy || {}), [co]: e.target.checked } }); } });
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target; const d = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'ocena') { zapiszOcene(f); }
  if (f.dataset.form === 'kotwica') { zapiszUst({ kotwica: d.data }); zamknij(); rysuj(); }
  if (f.dataset.form === 'pomiar') {
    const n = (x, min, max) => { if (!x.trim()) { return null; } const v = Number(x.replace(',', '.')); return v >= min && v <= max ? v : NaN; };
    const waga = n(d.waga, 40, 200); const pas = n(d.pas, 50, 200);
    if (Number.isNaN(waga) || Number.isNaN(pas) || (!waga && !pas)) { dymek('Wpisz wagę lub obwód pasa, np. 79,5'); return; }
    const st = Magazyn.daj('pomiar', dzisiaj()) || {}; Magazyn.zapisz('pomiar', dzisiaj(), dzisiaj(), { waga: waga || st.waga || null, pas: pas || st.pas || null }); rysuj(); dymek('Zapisane');
  }
  if (f.dataset.form === 'login') {
    const b = $('button', f); b.disabled = true;
    try { await Magazyn.zaloguj(d.email.trim(), d.haslo); await uruchom(); } catch (x) { $('#blad').textContent = /invalid login/i.test(x.message) ? 'Zły e-mail lub hasło.' : 'Nie udało się połączyć. Sprawdź internet i spróbuj ponownie.'; b.disabled = false; }
  }
});
$('#okno').addEventListener('close', stopZegar);

function rysuj() {
  document.querySelectorAll('#menu button').forEach((b) => { if (b.dataset.ekran === ekran) { b.setAttribute('aria-current', 'page'); } else { b.removeAttribute('aria-current'); } });
  ({ dzis: rysujDzis, tydzien: rysujTydzien, bieznia: rysujBieznie, jedzenie: rysujJedzenie, historia: rysujHistorie })[ekran]();
}
function logowanie() { $('#ekran').innerHTML = `<div class="log"><h1>Trener</h1><p class="s">Zaloguj się raz, potem będę pamiętać.</p><form data-form="login"><label class="pole">E-mail<input type="email" name="email" autocomplete="username" required></label><label class="pole">Hasło<input type="password" name="haslo" autocomplete="current-password" required></label><p class="ok" id="blad" role="alert"></p><button class="g">Zaloguj</button></form></div>`; }
async function uruchom() {
  $('#menu').hidden = false;
  try { await Magazyn.pobierz(); } catch (e) { dymek('Bez połączenia. Pokazuję dane z telefonu.'); }
  rysuj(); if (!ust().kotwica) { oknoKotwica(); }
}
Magazyn.ustawStan((n) => { const s = $('#stan'); if (s) { s.textContent = n ? `Czeka na wysłanie: ${n}` : 'Wszystko zapisane w bazie.'; } });
// Po powrocie do aplikacji następnego dnia odświeżam datę i dane
let ostatniDzien = dzisiaj();
document.addEventListener('visibilitychange', () => { if (document.hidden || $('#menu').hidden || $('#okno').open || dzisiaj() === ostatniDzien) { return; } ostatniDzien = dzisiaj(); uruchom(); });
Magazyn.start().then((jest) => (jest ? uruchom() : logowanie()));
