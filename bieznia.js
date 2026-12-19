// Zakładka Bieżnia: wyzwania na bieżni Domyos Run500. Wczytywana przed aplikacja.js, funkcji stamtąd używa dopiero po starcie.
// Wyzwanie to odcinki [km, nachylenie w %]. Czas odcinka liczy się z prędkości.
// h i hk: prawdziwa wysokość startu i końca, m: miejsca po drodze. Nowe wyzwanie = nowy wpis w WZ.
const WZ = {
  morskie: { n: 'Morskie Oko', h: 984, hk: 1404, po: 'Asfalt z Palenicy Białczańskiej do schroniska.', o: [[0.7, 2], [1.3, 5], [0.6, 6], [1.3, 2], [1.1, 6], [2.8, 7], [0.4, 5], [0.4, 3]], m: [[3, 'Wodogrzmoty Mickiewicza'], [7, 'Włosienica'], [8.6, 'Schronisko']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK, zaokrąglone do pełnych procentów.' },
  morskie1: { n: 'Morskie Oko, pierwsza część', h: 984, hk: 1118, po: 'Początek tej samej drogi, do długiego podbiegu. Dobry na pierwszy raz.', o: [[0.7, 2], [1.3, 5], [0.6, 6], [1.3, 2]], m: [[3, 'Wodogrzmoty Mickiewicza'], [3.9, 'Początek długiego podbiegu']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK, zaokrąglone do pełnych procentów.' },
  rownica: { n: 'Równica', h: 371, hk: 769, po: 'Droga z Ustronia pod szczyt. Krótsza od Morskiego Oka, ale bardziej stroma.', o: [[0.4, 5], [0.6, 10], [0.3, 6], [0.6, 9], [1.4, 8], [0.4, 6], [1.2, 8], [0.3, 4], [0.3, 1]], m: [[5.5, 'Koniec drogi']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK. Krótkie odcinki powyżej 10% są przycięte, bo tyle ma bieżnia.' },
  pion: { n: '250 metrów w pionie', po: 'Cały czas najwyższe nachylenie. Cztery takie treningi dają kilometr w górę.', o: [[2.5, 10]], m: [] },
  piramida: { n: 'Piramida', po: 'Co 250 metrów inne nachylenie: najpierw rośnie do 10%, potem spada.', o: [[0.25, 2], [0.25, 4], [0.25, 6], [0.25, 8], [0.25, 10], [0.25, 8], [0.25, 6], [0.25, 4], [0.25, 2]], m: [] },
};
const WZ_V = { min: 3, max: 16, krok: 0.5, start: 6 }; const WZ_ROZGRZ = { min: 5, v: 5 };
const WZ_UPRZEDZ = 15; // sekundy przed zmianą nachylenia
const WZ_WAZNY = 6 * 36e5; // po 6 godzinach przerwany bieg znika
const WZ_PAMIEC = 'trener-bieznia'; const WZ_SZER = 340;

const wzUst = () => ({ v: {}, glos: 1, ...(Magazyn.daj('ustawienia', 'bieznia') || {}) });
const wzZapUst = (z) => Magazyn.zapisz('ustawienia', 'bieznia', dzisiaj(), { ...wzUst(), ...z });
const wzV = (id) => wzUst().v[id] || WZ_V.start;
const wzKm = (id) => WZ[id].o.reduce((s, x) => s + x[0], 0);
const wzWzn = (id) => Math.round(WZ[id].o.reduce((s, [km, p]) => s + km * p * 10, 0));
const wzL = (x, po = 1) => x.toFixed(po).replace('.', ',');
const wzCzas = (s) => { const x = Math.max(0, Math.ceil(s - 0.001)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
const wzGodz = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

// Całość z rozgrzewką i schłodzeniem: [{ p, km, sek, n }]
function wzEtapy(id, v = wzV(id)) {
  const plasko = (n) => ({ n, p: 0, km: 0, sek: WZ_ROZGRZ.min * 60 });
  return [plasko('Rozgrzewka'), ...WZ[id].o.map(([km, p]) => ({ n: WZ[id].n, p, km, sek: (km / v) * 3600 })), plasko('Schłodzenie')];
}
const wzMinuty = (id) => Math.round(wzEtapy(id).reduce((s, e) => s + e.sek, 0) / 60);

// Ekran oceny i historia pytają o trening po id, więc podaję im też wyzwania
function wzTrening(id) { const w = String(id).startsWith('wyz_') && WZ[id.slice(4)]; return w ? { id, nazwa: w.n, rola: 'akcent', min: wzMinuty(id.slice(4)) } : undefined; }

// ----- Pamięć przerwanego biegu -----
let bieg = null; // { id, nr, zost, pauza, od, pomKm, pomUp, zap, t }
const wzPam = () => { try { const x = JSON.parse(localStorage.getItem(WZ_PAMIEC)); return x && WZ[x.id] && Date.now() - x.t < WZ_WAZNY ? x : null; } catch (e) { return null; } };
const wzZap = () => { bieg.t = Date.now(); localStorage.setItem(WZ_PAMIEC, JSON.stringify(bieg)); };
const wzCzysc = () => localStorage.removeItem(WZ_PAMIEC);

// ----- Profil i miejsce na trasie -----
function wzMiejsce() {
  let km = 0; let up = 0;
  wzEtapy(bieg.id).forEach((e, n) => { if (n > bieg.nr) { return; } const c = n < bieg.nr ? 1 : 1 - Math.max(0, bieg.zost) / e.sek; km += e.km * c; up += e.km * e.p * 10 * c; });
  return { km, up };
}
function wzProfil(id, wys, kropka = false) {
  const suma = wzKm(id); const wzn = wzWzn(id); const x = (k) => (k / suma) * WZ_SZER; const y = (u) => wys - 6 - (u / wzn) * (wys - 26); let k = 0; let u = 0;
  const pola = WZ[id].o.map(([d, p]) => { const a = [x(k), y(u)]; k += d; u += d * p * 10; return `<polygon points="${a[0]},${wys} ${a[0]},${a[1]} ${x(k)},${y(u)} ${x(k)},${wys}" fill="var(--akcent)" fill-opacity="${0.16 + p * 0.075}"/>`; }).join('');
  return `<svg class="wz-prof" viewBox="0 -8 ${WZ_SZER} ${wys + 8}" role="img" aria-label="Profil: ${wzL(suma)} km, ${wzn} m w górę">${pola}${kropka ? `<g id="wzpkt" data-w="${wys}"><line y2="${wys}"/><circle r="7"/></g>` : ''}</svg>`;
}

// ----- Zakładka i opis wyzwania -----
const wzProby = (id) => historia().filter((h) => h.typ === `wyz_${id}`);
function rysujBieznie() {
  const p = wzPam();
  const wTrakcie = p ? `<div class="k"><p class="ok">${p.wynik ? 'Niezapisany bieg' : 'Bieg w trakcie'}</p><h3>${WZ[p.id].n}</h3>${p.wynik ? `<p class="s">${p.wynik}</p>` : ''}<div class="wiersz"><button class="g" data-a="wzwroc">${p.wynik ? 'Zapisz' : 'Wróć do biegu'}</button><button data-a="wzporzuc">Usuń</button></div></div>` : '';
  $('#ekran').innerHTML = `<h1>Bieżnia</h1><p class="s">Prawdziwe drogi i podbiegi. Trener podaje nachylenie i mówi, kiedy je zmienić.</p>${wTrakcie}
  ${Object.keys(WZ).map((id) => { const ile = wzProby(id).length; return `<button class="k wz-karta" data-a="wzopis" data-id="${id}"><h3>${WZ[id].n}</h3><p class="s">${wzL(wzKm(id))} km, ${wzWzn(id)} m w górę, ${wzGodz(wzMinuty(id))}${ile ? `. Zrobione: ${ile}` : ''}</p>${wzProfil(id, 64)}</button>`; }).join('')}`;
}
const wzPredkosc = (id) => `<div class="wz-v"><button data-a="wzv" data-id="${id}" data-k="-1" aria-label="Wolniej">−</button><b>${kgTekst(wzV(id))} <small>km/h</small></b><button data-a="wzv" data-id="${id}" data-k="1" aria-label="Szybciej">+</button></div>`;
function wzOpis(id) {
  const z = WZ[id]; const e = wzEtapy(id); let czas = 0; let km = 0; const pr = wzProby(id);
  const w = e.map((x) => { const r = `<tr><td>${x.km ? `${wzL(km, x.km < 0.3 ? 2 : 1)} km` : x.n}</td><td>${wzCzas(czas)}</td><td><b>${x.p}%</b></td><td>${wzCzas(x.sek)}</td></tr>`; km += x.km; czas += x.sek; return r; }).join('');
  okno(`<div class="gora"><div><h1>${z.n}</h1><p class="s">${z.po}</p></div><button data-a="zamknij">Zamknij</button></div>
  <div class="k">${wzProfil(id, 100)}<p><b>${wzL(wzKm(id))} km, ${wzWzn(id)} m w górę, ${wzGodz(wzMinuty(id))}</b></p></div>
  <div class="k gora wz-sr"><b>Prędkość</b>${wzPredkosc(id)}</div><button class="g" style="width:100%" data-a="wzstart" data-id="${id}">Zaczynam</button>
  <div class="k"><h3>Kiedy zmienić nachylenie</h3><table class="wz-tab"><thead><tr><th>Trasa</th><th>Zegar</th><th>Ustaw</th><th>Przez</th></tr></thead><tbody>${w}</tbody></table></div>
  ${pr.length ? `<h2>Poprzednie próby</h2><div class="lista">${pr.slice(0, 5).map((h) => `<div><span><b>${krotkiDzien(h.data)}</b><small>${esc(h.uwagi)}</small></span><span class="p">${h.min} min</span></div>`).join('')}</div>` : ''}
  <p class="s">Klips bezpieczeństwa przypięty do ubrania przez cały czas. ${z.zr || ''}</p>`);
}

// ----- Ekran biegu -----
function wzRysuj() {
  const e = wzEtapy(bieg.id); const t = e[bieg.nr]; const na = e[bieg.nr + 1]; const glos = wzUst().glos; let w = $('#wzbieg');
  if (!w) { w = document.createElement('section'); w.id = 'wzbieg'; w.setAttribute('aria-label', 'Bieg na bieżni'); document.body.append(w); document.body.classList.add('wz-stoi'); }
  w.innerHTML = `<div><div class="gora wz-sr"><button data-a="wzkoncz">Zakończ</button><b>${t.n}</b><button data-a="wzglos" aria-pressed="${!!glos}">Głos</button></div>
  <div class="wz-duze"><span>Nachylenie</span><b>${t.p}%</b></div>
  <div class="k gora wz-sr"><b>Prędkość</b>${t.km ? wzPredkosc(bieg.id) : `<div class="wz-v"><b>${WZ_ROZGRZ.v} <small>km/h</small></b></div>`}</div>
  <div class="k gora" id="wznast"><span><small>${na ? 'Zmiana za' : 'Koniec za'}</small><b id="wzczas"></b></span>${na ? `<span><small>Potem</small><b>${na.p}%</b></span>` : ''}</div>
  <div class="k">${wzProfil(bieg.id, 76, true)}<div class="gora"><b id="wzkm"></b><b id="wzwys"></b></div><p class="s" id="wzcel"></p></div>
  <div class="wiersz"><button data-a="wzpauza">${bieg.pauza ? 'Wznów' : 'Pauza'}</button><button data-a="wzdalej">${na ? 'Pomiń odcinek' : 'Koniec'}</button></div></div>`;
  wzLiczby();
}
function wzLiczby() {
  const z = WZ[bieg.id]; const suma = wzKm(bieg.id); const { km, up } = wzMiejsce(); const u = up / wzWzn(bieg.id); const g = $('#wzpkt'); const wys = Number(g.dataset.w); const y = wys - 6 - u * (wys - 26); const cel = z.m.find(([k]) => k > km + 0.005);
  $('#wzczas').textContent = wzCzas(bieg.zost); $('#wznast').classList.toggle('zaraz', bieg.zost <= WZ_UPRZEDZ);
  g.setAttribute('transform', `translate(${(km / suma) * WZ_SZER} 0)`); $('circle', g).setAttribute('cy', y); $('line', g).setAttribute('y1', y);
  $('#wzkm').textContent = `${wzL(km, 2)} z ${wzL(suma, suma * 10 % 1 > 0.01 ? 2 : 1)} km`; $('#wzwys').textContent = z.h ? `${Math.round(z.h + u * (z.hk - z.h))} m n.p.m.` : `${Math.round(up)} m w górę`;
  $('#wzcel').textContent = cel ? `${cel[1]} za ${wzL(cel[0] - km)} km` : '';
}

// ----- Głos i niegasnący ekran -----
function wzMow(tekst) { if (!wzUst().glos || !window.speechSynthesis) { return; } const m = new SpeechSynthesisUtterance(tekst); m.lang = 'pl-PL'; speechSynthesis.cancel(); speechSynthesis.speak(m); }
let wzEkran = null;
async function wzNieGas() {
  if (wzEkran || !bieg) { return; }
  try { const b = await navigator.wakeLock.request('screen'); if (!bieg) { b.release(); return; } wzEkran = b; b.addEventListener('release', () => { wzEkran = null; }); } catch (e) { dymek('Wyłącz wygaszanie ekranu w telefonie'); }
}
document.addEventListener('visibilitychange', () => { if (bieg && !document.hidden) { wzNieGas(); } });

// ----- Zegar: po uśpieniu telefonu zaległy czas przechodzi na kolejne odcinki, bo bieżnia jedzie dalej -----
let wzTyk = null;
function wzUplyw(sek) {
  const e = wzEtapy(bieg.id); bieg.zost -= sek; let zmiana = false;
  while (bieg.zost <= 0 && bieg.nr < e.length) { bieg.nr += 1; zmiana = true; bieg.zost += bieg.nr < e.length ? e[bieg.nr].sek : 0; }
  if (bieg.nr >= e.length) { bieg.nr = e.length - 1; bieg.zost = 0; wzKoniec(); return; }
  if (zmiana) { wzZap(); wzRysuj(); sygnal(); wzMow(`Teraz ${e[bieg.nr].p} procent`); return; }
  const na = e[bieg.nr + 1];
  if (na && bieg.zost <= WZ_UPRZEDZ && bieg.zap !== bieg.nr) { bieg.zap = bieg.nr; wzMow(`Za chwilę nachylenie ${na.p} procent`); }
  wzLiczby();
}
function wzRusz() {
  clearInterval(wzTyk); let t = Date.now(); let zapis = t; audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  wzTyk = setInterval(() => { const n = Date.now(); const minelo = (n - t) / 1000; t = n; if (bieg.pauza) { return; } wzUplyw(minelo); if (bieg && n - zapis > 3000) { zapis = n; wzZap(); } }, 250);
}
function wzZamknij() { clearInterval(wzTyk); wzTyk = null; bieg = null; if (wzEkran) { wzEkran.release().catch(() => {}); } const w = $('#wzbieg'); if (w) { w.remove(); } document.body.classList.remove('wz-stoi'); }

// Wynik czeka w pamięci telefonu, dopóki nie zostanie zapisany albo usunięty
function wzKoniec() {
  const { km, up } = wzMiejsce(); const { id } = bieg;
  bieg.wynik = `${wzL(Math.max(0, km - bieg.pomKm), 2)} z ${wzL(wzKm(id), 2)} km, ${Math.round(Math.max(0, up - bieg.pomUp))} m w górę, prędkość ${kgTekst(wzV(id))} km/h`;
  bieg.min = Math.max(1, Math.round((Date.now() - bieg.od) / 6e4)); wzZap(); const b = { ...bieg }; wzZamknij(); ekran = 'bieznia'; rysuj(); wzOcena(b);
}
function wzOcena(b) { czekaKg = []; oknoOceny(`wyz_${b.id}`); $('#okno [name=min]').value = b.min; $('#okno [name=uwagi]').value = b.wynik; }
document.addEventListener('submit', (e) => { const f = e.target; if (f.dataset.form === 'ocena' && f.dataset.id.startsWith('wyz_') && !f.dataset.wpis) { wzCzysc(); } });

const AKCJE_BIEZNI = {
  wzopis: (b) => wzOpis(b.dataset.id),
  wzstart: (b) => {
    const p = wzPam(); if (p && !confirm('Masz niezapisany bieg. Usunąć go i zacząć nowy?')) { return; }
    const { id } = b.dataset; zamknij(); bieg = { id, nr: 0, zost: WZ_ROZGRZ.min * 60, pauza: false, od: Date.now(), pomKm: 0, pomUp: 0 }; wzZap(); wzRysuj(); wzRusz(); wzNieGas(); wzMow('Rozgrzewka. Nachylenie 0 procent');
  },
  wzwroc: () => { const p = wzPam(); if (!p) { rysuj(); return; } if (p.wynik) { wzOcena(p); return; } bieg = p; const minelo = p.pauza ? 0 : (Date.now() - p.t) / 1000; wzRysuj(); wzRusz(); wzNieGas(); wzUplyw(minelo); },
  wzporzuc: () => { if (confirm('Usunąć ten bieg bez zapisywania?')) { wzCzysc(); rysuj(); } },
  wzkoncz: () => { if (confirm('Zakończyć bieg i zapisać to, co zrobione?')) { wzKoniec(); } },
  wzpauza: () => { bieg.pauza = !bieg.pauza; wzZap(); wzRysuj(); },
  wzdalej: () => { const e = wzEtapy(bieg.id)[bieg.nr]; const km = (e.km * Math.max(0, bieg.zost)) / e.sek; bieg.pomKm += km; bieg.pomUp += km * e.p * 10; bieg.pauza = false; wzUplyw(bieg.zost); },
  wzglos: () => { const g = wzUst().glos; wzZapUst({ glos: g ? 0 : 1 }); if (g && window.speechSynthesis) { speechSynthesis.cancel(); } wzRysuj(); },
  // Zmiana prędkości w biegu przelicza resztę odcinka, miejsce na trasie zostaje to samo
  wzv: (b) => {
    const { id, k } = b.dataset; const stara = wzV(id); const v = Math.min(WZ_V.max, Math.max(WZ_V.min, stara + Number(k) * WZ_V.krok)); wzZapUst({ v: { ...wzUst().v, [id]: v } });
    if (bieg) { bieg.zost *= stara / v; wzZap(); wzRysuj(); return; }
    const o = $('#okno'); const y = o.scrollTop; wzOpis(id); o.scrollTop = y; rysuj();
  },
};
