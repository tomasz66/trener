// Start aplikacji: logowanie, pobranie danych z bazy, złożenie ich w całość i dopiero potem program.
// Dane osobiste nigdy nie leżą w plikach strony, są tylko w bazie za hasłem.
(() => {
  const PACZKI = ['GAR', 'NOCE', 'BG', 'OSOBA']; const PRZED = 'trener2-'; const CO_ILE = 30 * 6e4; const DNI = 30; const DNI_NOCY = 90; const DOBA_MS = 864e5;
  const WERSJA = document.currentScript.dataset.w; const ek = document.querySelector('#start'); const dwa = (x) => String(x).padStart(2, '0');
  const NAZWY = { 'Trening siłowy': 'Siła', 'Bieg na bieżni': 'Bieżnia', 'Bieganie Ultra': 'Bieg', Bieganie: 'Bieg', 'Piesze wędrówki': 'Góry', 'Pływanie na basenie': 'Basen' };
  const ROLE_T = { 'Trening siłowy': 'sila', Joga: 'mob', Chodzenie: 'mob', HIIT: 'akcent' };
  const BIEGOWE = { 'Bieg na bieżni': 'b', 'Bieg w pomieszczeniu': 'b', Bieganie: 'a', 'Bieganie Ultra': 'u', 'Bieg przełajowy': 'u', 'Bieg lekkoatletyczny': 's' };
  const zZegarka = (w) => w.rodzaj === 'trening' && /^g-\d{14}$/.test(w.id); const minuty = (d, g) => Date.parse(`${d}T${g}:00Z`) / 6e4;
  const paczka = (k) => Magazyn.daj('ustawienia', PRZED + k);
  const ekran = (h) => { ek.hidden = false; ek.innerHTML = `<div class="log"><h1>Trener</h1>${h}</div>`; };

  // Łączy historię z pliku z treningami i nocami, które przyszły później z zegarka
  function zloz() {
    const GAR = [...paczka('GAR').l]; const BG = { ...paczka('BG') }; BG.B = [...BG.B]; const NOCE = { ...paczka('NOCE').d };
    const znane = GAR.map((g) => minuty(g.d, g.g));
    Magazyn.wszystko().filter((w) => zZegarka(w) && !w.usuniety).forEach((w) => {
      const d = w.data; const g = `${w.id.slice(10, 12)}:${w.id.slice(12, 14)}`; const x = w.dane; const ty = x.nazwa;
      const DOD = ['iv', 'kad', 'krok', 'gap', 'dryf', 'ef', 'obc', 'okr', 'bieznia', 'temp']; const dod = Object.fromEntries(DOD.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));
      // Ten sam trening jest już w historii z pliku: dokładamy tylko dane do analizy
      const bylo = GAR.find((q) => q.d === d && Math.abs(minuty(q.d, q.g) - minuty(d, g)) <= 2); if (bylo) { Object.assign(bylo, dod); return; }
      if (znane.some((m) => Math.abs(m - minuty(d, g)) <= 2)) { return; }
      const tyt = (x.tytul || '').replace(ty, '').trim(); const sek = x.sek || (x.min || 0) * 60; znane.push(minuty(d, g));
      GAR.push({ d, g, n: NAZWY[ty] || ty, min: x.min || 0, sek, tyt, km: x.km || 0, hr: x.tetno || 0, hm: x.maks || 0, up: x.wznios || 0, bieg: BIEGOWE[ty] ? 1 : 0, ty, kcal: x.kcal || 0, te: 0, rola: ROLE_T[ty] || 'baza', ...dod });
      if (BIEGOWE[ty] && x.km >= 0.3 && !BG.B.some((b) => b[0] === d && Math.abs(b[5] - sek) < 90)) { BG.B.push([d, g, BIEGOWE[ty], '', x.km, sek, x.wznios || 0, x.tetno || 0, x.maks || 0]); }
    });
    Magazyn.lista('dzien').forEach((w) => { const n = w.dane.noc; if (n) { NOCE[w.data] = { ...NOCE[w.data], ...Object.fromEntries(['hrv', 'sen', 'ocena', 'tetno', 'spo2', 'oddech'].filter((k) => n[k]).map((k) => [k, n[k]])) }; } });
    GAR.sort((a, b) => (a.d + a.g < b.d + b.g ? -1 : 1)); BG.B.sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
    const TR = [...GAR].reverse().map((g) => ({ data: g.d, typ: g.ty, tytul: g.tyt, min: g.min, sek: g.sek, km: g.km, tetno: g.hr || null, wznios: g.up, rola: g.rola, bieg: !!g.bieg }));
    return { ...TRESCI, GAR, TR, NOCE, BG, ...paczka('OSOBA') };
  }

  // Treningi z zegarka są częścią historii z zegarka, więc nie pokazujemy ich jako zapisanych w aplikacji
  const stLista = Magazyn.lista; Magazyn.lista = (r) => (r === 'trening' ? stLista(r).filter((w) => !zZegarka(w)) : stLista(r));

  async function zegarek() {
    const doD = DZIS; const dawno = (n) => new Date(Date.parse(doD) - n * DOBA_MS).toISOString().slice(0, 10); const o = await Magazyn.funkcja('intervals', { od: dawno(DNI_NOCY), do: doD }); o.treningi = o.treningi.filter((t) => t.start.slice(0, 10) >= dawno(DNI));
    // Nowe treningi zapisujemy, a już znane uzupełniamy o dane do analizy, gdy ich jeszcze nie mają
    const wDb = Object.fromEntries(Magazyn.wszystko().filter((w) => w.rodzaj === 'trening').map((w) => [w.id, w])); const zAplikacji = Object.values(wDb).map((w) => w.dane.garmin).filter(Boolean);
    const tr = Intervals.treningi(o.treningi, zAplikacji).filter((t) => { const b = wDb[t.id]; return !b || (!b.usuniety && !b.dane.iv && t.dane.iv); }).map((t) => ({ rodzaj: 'trening', ...t, dane: { ...(wDb[t.id] || { dane: {} }).dane, ...t.dane } })); const stan = (d) => Magazyn.daj('dzien', d) || {};
    const no = Intervals.noce(o.noce).filter((n) => { const s = stan(n.data).noc || {}; return Object.keys(n.noc).some((k) => (n.noc[k] ?? null) !== (s[k] ?? null)); }).map((n) => ({ rodzaj: 'dzien', id: n.data, data: n.data, dane: { ...stan(n.data), noc: n.noc } }));
    if (tr.length + no.length) { Magazyn.zapiszWiele([...tr, ...no]); }
    localStorage.setItem('trener-zegarek', String(Date.now())); return { tr: tr.length, no: no.length };
  }
  const wolny = () => !sesja && stos.length === 1 && !document.querySelector('#ark').innerHTML && !['INPUT', 'TEXTAREA'].includes((document.activeElement || {}).tagName);
  async function zegarekSam() {
    if (Magazyn.PROBA || !navigator.onLine || Date.now() - Number(localStorage.getItem('trener-zegarek') || 0) < CO_ILE) { return; }
    try { const w = await zegarek(); if (!w.tr && !w.no) { return; } if (!dotkniete && wolny()) { location.reload(); } else { komunikat('Są nowe dane z zegarka, pociągnij w dół'); } } catch (e) { console.warn('Zegarek:', e.message); }
  }

  const skrypt = (src) => new Promise((ok, zle) => { const s = document.createElement('script'); s.src = `${src}?w=${WERSJA}`; s.onload = ok; s.onerror = zle; document.body.append(s); });
  let gotowy = false;
  async function program(zBazy = true) {
    // Po ponownym zalogowaniu program już działa, więc wczytujemy stronę od nowa
    if (gotowy) { location.reload(); return; }
    gotowy = true;
    window.DANE = zloz(); ek.hidden = true; ek.innerHTML = '';
    await skrypt('program.js');
    const KAF = (a, n) => `<button class="zm" data-a="${a}"><span>${n}</span></button>`; const st = E.ustawienia;
    E.ustawienia = () => `${st().replace(/W tej próbnej wersji są tylko w tej przeglądarce, na tym urządzeniu\./, 'Są w bazie za Twoim hasłem, dostępne na telefonie i na komputerze.').replace(/<\/div>$/, '')}${KAF('zegarek', 'Pobierz dane z zegarka')}${KAF('wyloguj', 'Wyloguj')}</div>`;
    Object.assign(AK, {
      zegarek: async () => { komunikat('Pobieram'); try { const w = await zegarek(); if (w.tr || w.no) { location.reload(); } else { komunikat('Nie ma nic nowego'); } } catch (e) { komunikat(e.message); } },
      wyloguj: async () => { if (!confirm('Wylogować na tym urządzeniu? Dane zostają w bazie.')) { return; } try { await Magazyn.wyloguj(); localStorage.removeItem('trener-zegarek'); localStorage.removeItem('trener-trwajacy'); location.reload(); } catch (e) { komunikat(e.message); } },
    });
    Magazyn.ustawStan((n) => { if (n && navigator.onLine) { komunikat('Zapis czeka na wysłanie do bazy'); } });
    if (zBazy) { zegarekSam(); }
  }
  // Szybki start: ekran z pamięci telefonu już widać, a baza i zegarek odświeżają się po cichu
  let dotkniete = false; document.addEventListener('pointerdown', () => { dotkniete = true; }, { capture: true, once: true });
  async function wTle() {
    if (Magazyn.PROBA || !navigator.onLine) { return; }
    if (!(await Magazyn.start())) { logowanie(); return; }
    let nowe = false; try { nowe = await Magazyn.pobierz(); } catch (e) { console.warn('Baza:', e.message); }
    if (nowe && !dotkniete && wolny()) { location.reload(); return; }
    if (nowe) { komunikat('Są nowe dane, pociągnij w dół'); }
    zegarekSam();
  }

  function wczytaj(blad = '') {
    ekran(`<p>Zostało jedno wczytanie Twojej historii. Zrób to raz, na komputerze. Telefon pobierze ją potem sam.</p><p class="m">Plik nazywa się „Trener - moje dane.json” i leży w folderze trener-personalny.</p><label class="cz kol">Wybierz plik<input type="file" accept=".json,application/json" hidden></label><p class="blad" role="alert">${blad}</p>`);
    ek.querySelector('input').onchange = async (e) => {
      try {
        const p = JSON.parse(await e.target.files[0].text());
        if (p.program !== 'Trener 2' || !PACZKI.every((k) => p.paczki[k])) { throw new Error('zły plik'); }
        Magazyn.zapiszWiele(PACZKI.map((k) => ({ rodzaj: 'ustawienia', id: PRZED + k, data: p.data, dane: p.paczki[k] }))); await program();
      } catch (x) { console.warn(x); wczytaj('To nie jest ten plik. Wybierz „Trener - moje dane.json”.'); }
    };
  }
  async function wejdz() {
    ekran('<p>Wczytuję</p>'); let siec = true;
    try { await Magazyn.pobierz(); } catch (e) { siec = false; }
    if (PACZKI.every(paczka)) { await program(); return; }
    if (siec) { wczytaj(); } else { ekran('<p>Brak połączenia z bazą. Sprawdź internet i otwórz aplikację ponownie.</p>'); }
  }
  function logowanie() {
    ekran('<form><label>E-mail<input class="inp" type="email" name="email" autocomplete="username" required></label><label>Hasło<input class="inp" type="password" name="haslo" autocomplete="current-password" required></label><p class="blad" role="alert"></p><button class="cz kol">Zaloguj</button></form><button class="zap" type="button">Nie pamiętam hasła</button>');
    ek.querySelector('.zap').onclick = () => przypomnij(ek.querySelector('[name=email]').value.trim());
    ek.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); e.stopPropagation(); const f = new FormData(e.target); const b = ek.querySelector('button'); b.disabled = true;
      try { await Magazyn.zaloguj(f.get('email').trim(), f.get('haslo')); await wejdz(); } catch (x) { const el = ek.querySelector('.blad'); if (el) { el.textContent = /invalid login/i.test(x.message) ? 'Zły e-mail lub hasło.' : 'Nie udało się połączyć. Sprawdź internet i spróbuj ponownie.'; b.disabled = false; } }
    };
  }
  // Przypomnienie hasła: Supabase wysyła mail z linkiem, link otwiera aplikację z formularzem nowego hasła
  const HASLO_MIN = 8;
  function przypomnij(email = '') {
    ekran(`<form><p>Podaj e-mail, którym się logujesz. Wyślę na niego link do ustawienia nowego hasła.</p><label>E-mail<input class="inp" type="email" name="email" autocomplete="username" required value="${email.replace(/"/g, '')}"></label><p class="blad" role="alert"></p><button class="cz kol">Wyślij link</button></form><button class="zap" type="button">Wróć do logowania</button>`);
    ek.querySelector('.zap').onclick = logowanie;
    ek.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); e.stopPropagation(); const b = ek.querySelector('button'); b.disabled = true;
      try { await Magazyn.przypomnij(new FormData(e.target).get('email').trim()); ekran('<p>Wysłane. Otwórz mail od Supabase na tym telefonie i dotknij linku. Wrócisz tutaj i ustawisz nowe hasło.</p><p class="m">Jeśli maila nie ma, zajrzyj do spamu. Kolejny link można wysłać po kilku minutach.</p><button class="zap" type="button">Wróć do logowania</button>'); ek.querySelector('.zap').onclick = logowanie; } catch (x) { ek.querySelector('.blad').textContent = /rate|seconds/i.test(x.message) ? 'Link był wysłany przed chwilą. Odczekaj kilka minut.' : 'Nie udało się wysłać. Sprawdź internet i spróbuj ponownie.'; b.disabled = false; }
    };
  }
  function noweHaslo() {
    ekran(`<form><p>Ustaw nowe hasło. Co najmniej ${HASLO_MIN} znaków.</p><label>Nowe hasło<input class="inp" type="password" name="h1" autocomplete="new-password" minlength="${HASLO_MIN}" required></label><label>Powtórz hasło<input class="inp" type="password" name="h2" autocomplete="new-password" minlength="${HASLO_MIN}" required></label><p class="blad" role="alert"></p><button class="cz kol">Zapisz hasło</button></form>`);
    ek.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); e.stopPropagation(); const f = new FormData(e.target); const el = ek.querySelector('.blad'); const b = ek.querySelector('button');
      if (f.get('h1') !== f.get('h2')) { el.textContent = 'Hasła się różnią.'; return; }
      b.disabled = true;
      try { await Magazyn.noweHaslo(f.get('h1')); history.replaceState(null, '', location.pathname); await wejdz(); } catch (x) { el.textContent = 'Nie udało się zapisać. Link mógł wygasnąć, wyślij nowy.'; b.disabled = false; }
    };
  }
  if (!Magazyn.ODZYSK && Magazyn.szybko() && PACZKI.every(paczka)) { program(false).then(wTle).catch((e) => console.warn('Start:', e.message)); return; }
  Magazyn.start().then((jest) => (jest && Magazyn.ODZYSK ? noweHaslo() : jest ? wejdz() : logowanie())).catch(() => ekran('<p>Przeglądarka blokuje zapisywanie. Wyłącz tryb prywatny i otwórz aplikację ponownie.</p>'));
})();

