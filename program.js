// Liczenie formy, rekordów i porannej oceny. Same reguły: bez internetu, bez AI, bez kosztów.
const Forma = (() => {
  const TETNO = DANE.TETNO;
  const DNI_KONDYCJI = 42; const DNI_ZMECZENIA = 7; // tak samo liczy TrainingPeaks
  const SILA_NA_MINUTE = 0.6; // tętno zaniża ciężar siły, więc godzina to co najmniej 36 punktów
  const PROG = { hrvAlarm: 0.75, hrvJednaNoc: 0.82, tetnoAlarm: 4, duzoPracy: 1.3, minNocy: 14, malySen: 390 };
  const DYSTANSE = [[5, '5 km'], [10, '10 km'], [21.1, 'Półmaraton'], [42.2, 'Maraton']];
  const ZAPAS_DYSTANSU = 1.06;

  const dodaj = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const srednia = (l) => l.reduce((s, x) => s + x, 0) / l.length;
  const odch = (l) => { const m = srednia(l); return Math.sqrt(srednia(l.map((x) => (x - m) ** 2))); };

  // 100 punktów = godzina na granicy możliwości
  function punkty(t) {
    const waga = (hr) => { const r = Math.max(0, (hr - TETNO.spoczynkowe) / (TETNO.maksymalne - TETNO.spoczynkowe)); return r * Math.exp(1.92 * r); };
    const zTetna = t.tetno ? (t.min / 60) * 100 * (waga(t.tetno) / waga(TETNO.progowe)) : t.min * 0.4;
    return Math.round(t.rola === 'sila' ? Math.max(zTetna, t.min * SILA_NA_MINUTE) : zTetna);
  }

  // treningi: [{data, min, tetno, rola}] -> dzień po dniu kondycja, zmęczenie i świeżość
  function przebieg(treningi, do_) {
    if (!treningi.length) { return []; }
    const suma = {}; treningi.forEach((t) => { suma[t.data] = (suma[t.data] || 0) + punkty(t); });
    const wynik = []; let k = 0; let z = 0;
    for (let d = Object.keys(suma).sort()[0]; d <= do_; d = dodaj(d, 1)) {
      const p = suma[d] || 0;
      k += (p - k) / DNI_KONDYCJI; z += (p - z) / DNI_ZMECZENIA;
      wynik.push({ d, p, kondycja: k, zmeczenie: z, swiezosc: Math.round(k) - Math.round(z) }); // świeżość na następny ranek
    }
    return wynik;
  }

  // Średnie tempo całego biegu. Najszybsze odcinki w środku treningu wymagają pełnego pliku z zegarka.
  function rekordy(biegi) {
    const l = DYSTANSE.map(([km, nazwa]) => { const n = biegi.filter((b) => b.km >= km && b.km <= km * ZAPAS_DYSTANSU).sort((a, b) => a.sek / a.km - b.sek / b.km)[0]; return n && { nazwa, ...n }; });
    const naj = (k) => biegi.reduce((a, b) => ((b[k] || 0) > ((a && a[k]) || 0) ? b : a), null);
    return { dystanse: l.filter(Boolean), najdluzszy: naj('km'), najwyzszy: naj('wznios') };
  }

  // noce: {data: {hrv, sen (minuty), tetno}}. Porównuje tylko z własną normą.
  function ranek(d, noce, treningi) {
    const okno = (od, do_, pole) => { const w = []; for (let x = od; x <= do_; x += 1) { const n = noce[dodaj(d, -x)]; if (n && n[pole]) { w.push(n[pole]); } } return w; };
    const przed = treningi.filter((t) => t.data < d); const min = (od, do_) => przed.filter((t) => t.data >= dodaj(d, -do_) && t.data <= dodaj(d, -od)).reduce((s, t) => s + t.min, 0);
    const f = { min7: min(1, 7), zwykle: min(8, 49) / 6 };
    // Przy krótszej historii nie wiadomo, ile to „zwykle”
    if (!treningi.some((t) => t.data <= dodaj(d, -42))) { f.zwykle = 0; }
    f.duzo = f.zwykle > 0 && f.min7 > f.zwykle * PROG.duzoPracy;
    const baza = okno(3, 44, 'hrv'); const dwie = okno(0, 1, 'hrv'); const tydz = okno(0, 6, 'hrv'); const tet = okno(3, 44, 'tetno'); const sen = okno(0, 6, 'sen');
    f.sen7 = sen.length ? srednia(sen) : null; f.hrv = noce[d] && noce[d].hrv; f.tetno = noce[d] && noce[d].tetno;
    f.malySen = f.sen7 !== null && f.sen7 < PROG.malySen;
    if (baza.length < PROG.minNocy || !f.hrv) { return { ...f, stan: f.duzo ? 'praca' : 'brak' }; }
    f.norma = srednia(baza); f.dol = f.norma - 0.5 * odch(baza); f.hrv7 = srednia(tydz);
    const tetnoWyzej = !f.tetno || !tet.length || f.tetno >= srednia(tet) + PROG.tetnoAlarm;
    let stan = 'dobrze';
    if (dwie.length === 2 && srednia(dwie) < f.norma * PROG.hrvAlarm && tetnoWyzej) { stan = 'alarm'; } else if (f.hrv < f.norma * PROG.hrvJednaNoc) { stan = 'noc'; } else if (f.duzo && f.hrv < f.norma && f.hrv7 < f.norma - 0.25 * odch(baza)) { stan = 'zmeczenie'; } else if (f.hrv7 < f.dol) { stan = 'dolek'; } else if (f.duzo) { stan = 'praca'; }
    return { ...f, stan };
  }

  const godz = (m) => { const h = Math.floor(m / 60); const r = Math.round(m % 60); return `${h} h${r ? ` ${r} min` : ''}`; };
  // Trzy wersje każdego zdania, żeby kolejne dni nie brzmiały tak samo
  const TEKST = {
    alarm: [(f) => `Od dwóch nocy HRV masz dużo niższe niż zwykle, dziś ${f.hrv} przy Twojej normie około ${Math.round(f.norma)}. Tak bywa na początku infekcji albo po bardzo ciężkich dniach. Odpuść dziś trening i sprawdź, czy nie boli Cię gardło i czy nie masz gorączki.`, (f) => `Druga słaba noc z rzędu, HRV ${f.hrv}, a zwykle masz około ${Math.round(f.norma)}. Zostań dziś przy odpoczynku. Jeśli czujesz się chory, napisz mi to tutaj i przesunę resztę tygodnia.`, (f) => `HRV nadal jest nisko, ${f.hrv} przy normie ${Math.round(f.norma)}. Nie wiem, czy to infekcja, czy przemęczenie, i w obu przypadkach pomoże Ci dzień wolny oraz wcześniejszy sen.`],
    noc: [(f) => `Ostatnia noc wyszła słabiej, HRV ${f.hrv} przy normie około ${Math.round(f.norma)}. Po jednej takiej nocy nie zmieniam planu na cały tydzień. Dzisiaj zrób coś lekkiego.`, (f) => `HRV spadło w nocy do ${f.hrv}. Zwykle masz około ${Math.round(f.norma)}. Mocny trening przełóż na jutro, dziś wystarczy spokojny ruch.`, (f) => `Organizm jeszcze odpoczywa, HRV ${f.hrv}, a Twoja norma to około ${Math.round(f.norma)}. Lekki dzień i zobaczymy, co pokaże następna noc.`],
    zmeczenie: [(f) => `Widać po Tobie zmęczenie. W ostatnich siedmiu dniach ćwiczyłeś ${godz(f.min7)}, a zwykle wychodzi Ci ${godz(f.zwykle)} tygodniowo. Średnie HRV zeszło przy tym poniżej Twojej normy. Dzisiaj wybierz lżejszy trening.`, (f) => `Ostatni tydzień był ciężki, ${godz(f.min7)} ruchu. HRV z siedmiu dni wynosi ${Math.round(f.hrv7)} przy normie ${Math.round(f.norma)}. Zrób dziś mniej, niż masz w planie.`, (f) => `Zebrało Ci się dużo pracy, ${godz(f.min7)} w siedem dni. Noce pokazują, że jeszcze jej nie odrobiłeś. Skróć dzisiejszy trening i odpuść ostatnie serie.`],
    dolek: [(f) => `HRV od tygodnia jest niżej niż zwykle, średnio ${Math.round(f.hrv7)} przy normie ${Math.round(f.norma)}, chociaż treningów nie było więcej. Przyczyną może być sen, stres albo służby. Trenuj dziś spokojnie.`, (f) => `Treningu masz tyle co zawsze, a HRV z siedmiu dni spadło do ${Math.round(f.hrv7)}. Coś poza treningiem Cię męczy. Trzymaj dziś lekkie tempo.`, (f) => `Noce są ostatnio słabsze, średnie HRV ${Math.round(f.hrv7)}. Dziś zrób spokojny trening i połóż się wcześniej.`],
    praca: [(f) => `W siedem dni ćwiczyłeś ${godz(f.min7)}, a zwykle ${godz(f.zwykle)}. Nie dokładaj nic ponad plan i pilnuj jedzenia.`, (f) => `Za Tobą pracowite siedem dni, ${godz(f.min7)} ruchu. Plan na dziś zostaje, tylko bez dodatkowych serii.`, (f) => `Masz za sobą ${godz(f.min7)} treningu w siedem dni. Zrób dziś plan i na tym skończ.`],
    dobrze: [(f) => `Noc w porządku, HRV ${f.hrv}, czyli tyle co zwykle. Rób dziś trening z planu.`, (f) => `Jesteś wypoczęty. HRV ${f.hrv} mieści się w Twojej normie i możesz dziś popracować ciężej, jeśli masz ochotę.`, (f) => `HRV ${f.hrv}, wszystko w normie. Trening zostaje bez zmian.`],
    brak: [() => 'Nie mam jeszcze danych z tej nocy. Wybierz niżej, jak się czujesz, i na tej podstawie dobiorę trening.', () => 'Zegarek nic dziś nie przysłał. Powiedz mi niżej, jak się czujesz.', () => 'Bez danych z nocy opieram się na tym, co sam mi powiesz. Jak się czujesz?'],
  };
  const SEN = [(f) => `Śpisz średnio ${godz(f.sen7)}. Przy tylu treningach to za mało, połóż się dziś przed jedenastą.`, (f) => `Średni sen z tygodnia to ${godz(f.sen7)}. Dołóż dziś choć pół godziny.`, (f) => `W tym tygodniu spałeś średnio ${godz(f.sen7)}. Wcześniejsze pójście spać da Ci teraz więcej niż kolejny trening.`];
  const PLAN = { alarm: 'wolne', noc: 'lekko', zmeczenie: 'lekko', dolek: 'lekko', praca: 'plan', dobrze: 'plan', brak: 'pytaj' };
  function komentarz(d, noce, treningi) {
    const f = ranek(d, noce, treningi); const n = Math.round(Date.parse(d) / 864e5) % 3;
    return { ...f, plan: PLAN[f.stan], tekst: [TEKST[f.stan][n](f), f.malySen ? SEN[(n + 1) % 3](f) : ''].filter(Boolean) };
  }
  return { punkty, przebieg, rekordy, ranek, komentarz, godz };
})();
if (typeof module !== 'undefined') { module.exports = Forma; }
// Data i zapis muszą być gotowe, zanim powstanie plan
const DOBA = 864e5; const PLAN_OD = DANE.START;
const dzisLok = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const DZIS_TEST = new URLSearchParams(location.search).get('dzis');
const DZIS = DZIS_TEST || (dzisLok() > PLAN_OD ? dzisLok() : PLAN_OD);
if (DZIS_TEST) { DANE.GAR = DANE.GAR.filter((g) => g.d < DZIS); DANE.TR = DANE.TR.filter((t) => t.data < DZIS); }
let zapisDziala = true; try { localStorage.setItem('trener-test', '1'); localStorage.removeItem('trener-test'); } catch { zapisDziala = false; }
const zap = (rodzaj, id, data, dane) => { try { Magazyn.zapisz(rodzaj, id, data, dane); } catch { zapisDziala = false; } };
const ust = (id, dom) => Magazyn.daj('ustawienia', id) || dom; const zapUst = (id, dane) => zap('ustawienia', id, DZIS, dane);
const dzien = (iso) => Magazyn.daj('dzien', iso) || {}; const zapDzien = (iso, dane) => zap('dzien', iso, iso, { ...dzien(iso), ...dane });
const IK = { dzis: '<path d="M3 11.500 12 4l9 7.500"/><path d="M5.500 9.800V20h13V9.800"/>', plan: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 2.800v4M16 2.800v4"/>', jedz: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3"/><path d="M17.500 21v-7M17.500 14c-2 0-3-2-3-5.500S16 3 17.500 3z"/>', post: '<path d="M4 20V11M10 20V4M16 20v-6M21 20H3"/>', wiedza: '<path d="M12 6.500C10 5 7 4.500 3.500 4.800v13.700C7 18.200 10 18.700 12 20.200c2-1.500 5-2 8.500-1.700V4.800C17 4.500 14 5 12 6.500zM12 6.500v13.700"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', wst: '<path d="m15 5-7 7 7 7"/>', dal: '<path d="m9 5 7 7-7 7"/>', zam: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>', odl: '<path d="M4 12a8 8 0 1 0 2.600-5.900M4 4v4.500h4.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', ok: '<path d="m5 12.500 4.500 4.500L19 7.500"/>', szuk: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>', kosz: '<path d="M4 8h16l-1.500 12h-13z"/><path d="M8.500 8a3.500 3.500 0 0 1 7 0"/>', opis: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 7.800v.2"/>', zak: '<path d="M6.500 4h11v16.500L12 16.500l-5.500 4z"/>', gra: '<path d="M7 4.500 19 12 7 19.500z"/>', pau: '<path d="M8 5v14M16 5v14"/>', zeg: '<circle cx="12" cy="12.500" r="8.500"/><path d="M12 8v5l3 2"/>' };
const i = (n, r = 24) => `<svg class="ik" width="${r}" height="${r}" viewBox="0 0 24 24" aria-hidden="true">${IK[n]}</svg>`;
const $ = (s) => document.querySelector(s);
const { CW, PRZ, PROD, WIEDZA, FOTO } = DANE;
const ROLE = { sila: 'Siła', baza: 'Spokojna baza', dlugi: 'Długi wysiłek', mocny: 'Mocny trening', mob: 'Mobilność' };
const T = {
  silaA: { n: 'Siła A', r: 'sila', min: 60, f: 'pompki', mono: 1, po: 'Całe ciało: krótkie skoki na start, potem nogi, plecy, klatka, barki, ramiona i brzuch. Ćwiczenia na nogi i górę ciała idą na zmianę.', cw: ['pogo', 'przysiad', 'wioslo', 'wycishl', 'mostek', 'nadglowe', 'lydki', 'brtri', 'pallof'] },
  siladom: { n: 'Siła w domu', r: 'sila', min: 40, f: 'kettle2', po: 'Jeden odważnik 16 kg wystarczy na całe ciało.', cw: ['goblet', 'pompki', 'wioslok', 'rdl1', 'lydka1', 'deska'] },
  bieg: { n: 'Bieg spokojny', r: 'baza', min: 45, f: 'park', po: 'Biegnij tak, żeby dało się rozmawiać pełnymi zdaniami.', et: [['Marsz i trucht', 5, 1], ['Spokojny bieg, tętno 120-140', 35, 2], ['Bardzo wolno', 5, 1]] },
  airbike: { n: 'Airbike spokojnie', r: 'baza', min: 40, f: 'rower', po: 'Wytrzymałość bez obciążania kolan.', et: [['Lekko', 5, 1], ['Równo, możesz rozmawiać', 30, 2], ['Lekko', 5, 1]] },
  teren: { n: 'Teren spokojnie', r: 'dlugi', min: 75, f: 'las', po: 'Jeden dłuższy wysiłek w tygodniu najlepiej podtrzymuje wytrzymałość.', et: [['Rozruch', 10, 1], ['Las i pagórki, tempo rozmowy', 55, 2], ['Spokojny powrót', 10, 1]] },
  gory: { n: 'Góry', r: 'dlugi', min: 150, f: 'szczyt', po: 'Podejście z kijkami, zejście krótkim krokiem.', et: [['Podejście z kijkami', 80, 3], ['Przerwa na szczycie', 10, 1], ['Zejście krótkim krokiem', 60, 2]] },
  trenmocno: { n: 'Trenażer 4 razy 3 minuty', r: 'mocny', min: 49, f: 'szosa', po: 'Cztery mocne odcinki podnoszą pułap tlenowy. Raz w tygodniu wystarczy.', et: [['Rozgrzewka', 15, 1], ['Mocno', 3, 4], ['Lekko', 3, 1], ['Mocno', 3, 4], ['Lekko', 3, 1], ['Mocno', 3, 4], ['Lekko', 3, 1], ['Mocno', 3, 4], ['Lekko', 3, 1], ['Schłodzenie', 10, 1]] },
  hiit: { n: 'HIIT grupowy', wer: 1, r: 'mocny', min: 60, f: 'liny', po: 'Jedyny mocny trening tygodnia. Nazajutrz spokojnie.', et: [['Rozgrzewka', 10, 1], ['Część główna z grupą', 40, 4], ['Schłodzenie', 10, 1]] },
  mob: { n: 'Biodra i plecy', r: 'mob', min: 20, f: 'laka', po: 'Dwa najsztywniejsze miejsca po kolei.', cw: ['kociz', 'h9090', 'swiat', 'wykrokk', 'nitka', 'walek'], s: 1 },
};
const TYDZ = [['Pn', 21, 1, 'silaA'], ['Wt', 22, 0, 'mob'], ['Śr', 23, 0, 'teren'], ['Cz', 24, 1, 'airbike'], ['Pt', 25, 0, 'gory'], ['Sb', 26, 0, 'siladom'], ['Nd', 27, 1, 'silaA']];
const DZIEN = [['8:00', 'Śniadanie', 's1'], ['13:00', 'Obiad', 'makaron'], ['16:00', 'Przekąska', 'p4'], ['19:00', 'Kolacja', 'chili'], ['21:30', 'Przekąska', 'p1']];
const DZIALY = [['Bieganie', 'dlugi', ['podstawy', 'tetno', 'treningi', 'technika', 'daniels', 'plany', 'bieganie-pro', 'tabele']], ['Siła i sprawne ciało', 'sila', ['sila', 'tulow-miednica', 'stopy-kostki', 'skoki', 'mobilnosc', 'plecy-biodro']], ['Zdrowie i regeneracja', 'baza', ['regeneracja', 'bez-kontuzji', 'zdrowie', 'wiek', 'glowa']], ['Jedzenie i picie', 'mob', ['paliwo', 'zawodowcy']], ['Zawody i inne sporty', 'mocny', ['zawody', 'triathlon', 'rower', 'plywanie', 'sprzet']]];
const ZR = { G: 'Galloway', S: 'Skarżyński', GS: 'Galloway i Skarżyński', D: 'Daniels', A: 'Artykuły', K: 'Kleanthous', O: 'Opracowanie trenera' };
const KARTY = WIEDZA.tematy.flatMap((t) => t.k.map((k) => ({ ...k, tem: t.id, temN: t.t })));
const KG = { ...DANE.KG };
const TEMAT = (id) => WIEDZA.tematy.find((t) => t.id === id);
const kr = (n) => n.split(',')[0].replace(/ z.jogurtem skyr/, ' ze skyrem');
const naMin = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const prz = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
const obraz = (k, kl = 'ob') => (FOTO[k] ? `<img class="${kl}" src="${FOTO[k]}" alt="">` : `<span class="${kl} pust">${i('jedz', 34)}</span>`);
const PZD = { s1: 'owsianka', chili: 'chili', makaron: 'makaron', dorsz: 'losos', zupa: 'zupa', ryz: 'ryz', k1: 'kanapki', p1: 'miska', p4: 'jablko' }; Object.keys(DANE.AUT).forEach((k) => { PZD[k] = `potr-${k}`; });

let stos = [['dzis']]; let forma = 'srednio'; let dzisId = null; let sesja = null; let zeg = null; let porcje = 1; let odh = new Set(); let zapisane = new Set(); let menu = DZIEN.map((x) => [...x]); let sluzby = TYDZ.map((x) => x[2]); let zjedz = new Set([0, 1, 2]); let szuk = ''; let tagi = new Set(); let ocena = 0; let filtr = 'wszystkie';

// Słabe samopoczucie daje ruchomość, słaba noc zamiennik, w pozostałe dni obowiązuje plan
const polecany = () => { if (dzisId) { return dzisId; } const d = KAL[DZIS]; const gr = grDnia(DZIS); if (gr) { return gr; } if (forma === 'slabo') { return 'mob'; } const p = d.p[0]; if (forma === 'srednio' && (ST[RANO.stan][0] < 3 || gotP().p < PROG_LEKKO) && ['sila', 'mocny', 'dlugi'].includes(T[p].r)) { return d.k || 'mob'; } return p; };
const SLOWA = { dobrze: 'Wczoraj był lekki dzień, dziś robimy siłę.', srednio: 'Dziś spokojnie, w tempie rozmowy.', slabo: 'Dwadzieścia minut ruchu wystarczy. Połóż się dziś wcześniej.' };
const kartaT = (id, h, dod = '') => { const t = T[id]; return `<div class="kt ${t.mono ? 'mono na' : 'cien'} ${h < 200 ? 'niska' : ''}" style="--k:var(--${t.r});height:${h}px">${FOTO[t.f] ? `<img src="${FOTO[t.f]}" alt="">` : ''}<div class="tr"><div class="w mz" style="align-items:flex-start"><button data-a="trening" data-id="${id}" class="h" style="font-size:${h < 200 || t.n.length > 14 ? 33 : 50}px;max-width:250px">${t.n}</button><div style="text-align:right"><div class="num" style="font-size:40px">${t.min}</div>min</div></div>${dod}</div></div>`; };
const gora = (tyt, pr = '') => `<div class="gora"><button class="ko" data-a="wroc" aria-label="Wróć">${i('wst')}</button><b>${tyt}</b>${pr || '<span style="width:48px"></span>'}</div>`;

const E = {
  dzis() { return ''; },
  wybor() { const f = filtr; return `<div class="s">${gora('Wybierz trening')}<div class="poz" style="margin-bottom:14px"><div class="zn" style="flex-wrap:nowrap">${[['wszystkie', 'Wszystkie'], ...Object.entries(ROLE)].map(([k, n]) => `<button class="${f === k ? 'akt' : ''}" data-a="filtr" data-id="${k}">${n}</button>`).join('')}</div></div><div style="display:grid;gap:10px">${Object.entries(T).filter(([, t]) => !t.wer).filter(([, t]) => f === 'wszystkie' || t.r === f).map(([id, t]) => kartaT(id, 176, `<button data-a="trening" data-id="${id}" style="align-self:flex-start;font-weight:700;font-size:15px;padding:8px 15px;border-radius:18px;background:var(--${t.mono ? 'na' : t.r});color:${t.mono ? '#fff' : 'var(--na)'}">${ROLE[t.r]}</button>`)).join('')}</div></div>`; },
  trening(id) {
    const t = T[id]; const s = t.cw ? t.cw.reduce((a, c) => a + serie(c, t.s || 0).ile, 0) : 0;
    return `<div class="s" style="--k:var(--${t.r});padding-top:0"><div class="kt ${t.mono ? 'mono na' : 'cien'}" style="height:400px;border-radius:0 0 40px 40px;margin:0 -16px;width:auto"><img src="${FOTO[t.f] || FOTO.laka}" alt="" ${t.mono ? 'style="top:30px;height:262px"' : ''}><div class="tr" style="padding:54px 20px 22px"><div class="w mz"><button class="ko" style="${t.mono ? '' : 'background:#11171a99'}" data-a="wroc" aria-label="Wróć">${i('wst')}</button><button class="ko" style="${t.mono ? '' : 'background:#11171a99'}" data-a="idz" data-id="wybor" aria-label="Zamień">${i('zam')}</button></div><div><div class="h" style="font-size:${t.n.length > 14 ? 42 : 60}px">${t.n}</div><p style="font-weight:600;margin-top:10px">${t.po}</p></div></div></div>
    <div class="w" style="gap:26px;margin:20px 4px 18px">${[[t.min, 'min'], ...(t.cw ? [[t.cw.length, 'ćwiczeń'], [s, 'serii']] : [[t.et.length, t.et.length < 5 ? 'etapy' : 'etapów']])].map(([a, b]) => `<span><b class="num" style="font-size:36px">${a}</b> ${b}</span>`).join('')}</div>
    <div class="w" style="gap:8px"><button class="cz kol" data-a="start" data-id="${id}">${i('gra', 22)}Zaczynam</button><button class="ko" style="width:62px;height:62px" data-a="odloz" aria-label="Odłóż">${i('odl')}</button></div>
    ${t.cw ? `<div class="h h2">Rozgrzewka, 8 minut</div><div class="rz lew"><span class="sr"><b>Szybki marsz lub airbike, 4 min</b><span class="m">Koci grzbiet, wykrok z ręką w górze, przysiad i wspięcie na palce</span></span></div><div class="h h2">Część główna</div>${t.cw.map((c) => `<button class="rz" data-a="cwicz" data-id="${c}">${obrazCw(c)}<span class="sr"><b>${CW[c].nazwa}</b><span class="m">${ileS(t, c)}, ${kgS(t, c)}</span></span>${i('dal', 20)}</button>`).join('')}<div class="h h2">Schłodzenie, 5 minut</div><div class="rz lew"><span class="sr"><b>Czwórka i wykrok na kolanie</b><span class="m">Po minucie na stronę, spokojny oddech</span></span></div>`
    : `<div class="h h2">Przebieg</div><div style="display:flex;gap:4px;align-items:flex-end;height:110px;margin-bottom:12px">${t.et.map((e) => `<div style="flex:${e[1]};min-width:8px;height:${22 + e[2] * 19}%;background:${e[2] > 2 ? 'var(--k)' : 'color-mix(in srgb,var(--k) 46%,var(--ink))'};border-radius:8px"></div>`).join('')}</div>${t.et.map((e) => `<div class="rz lew" style="min-height:64px"><b class="num" style="font-size:26px;min-width:48px;color:var(--k)">${e[1]}</b><span class="sr"><b>${e[0]}</b>${e[3] ? `<span class="m">${e[3]}</span>` : ''}</span></div>`).join('')}`}</div>`;
  },
  cwicz(id) { const c = CW[id]; return `<div class="s">${gora('Ćwiczenie')}<div class="na" style="background:var(--sila);border-radius:34px;overflow:hidden">${duzeCw(id, '270px')}</div><div class="h h1" style="margin:22px 4px 8px">${c.nazwa}</div><p style="margin:0 4px">${c.opis}</p><div class="h h2">Jak zrobić</div><ol class="kr">${c.jak.map((x, n) => `<li><span class="n">${n + 1}</span><span>${x}</span></li>`).join('')}</ol><div class="h h2">Tego unikaj</div><ul class="kr" style="--k:var(--mocny)">${c.nie.map((x) => `<li><span class="n">${i('x', 22)}</span><span>${x}</span></li>`).join('')}</ul>${KG[id] ? `<div class="h h2">Twoje ciężary</div>${wykres(KG[id])}` : ''}</div>`; },
  seria() {
    const c = sesja.cw[sesja.nr]; const s = serie(c); const t = T[sesja.id]; const jest = sesja.wyn[sesja.nr];
    return `<div class="s pelny cie"><div class="gora" style="margin-bottom:0"><button class="ko" data-a="zakoncz" aria-label="Zakończ">${i('x')}</button><b>Ćwiczenie ${sesja.nr + 1} z ${sesja.cw.length}</b><button class="ko" data-a="zamcw" aria-label="Zamień ćwiczenie">${i('zam')}</button></div>
    <div style="background:var(--sila);border-radius:26px;overflow:hidden;margin-top:12px">${duzeCw(c, 'min(190px,21dvh)')}</div><div class="w mz" style="margin:6px 4px 14px"><div class="h" style="font-size:${CW[c].nazwa.length > 18 ? 27 : 42}px">${CW[c].nazwa}</div><button class="ko" data-a="opis" data-id="${c}" aria-label="Jak zrobić">${i('opis')}</button></div>
    <div class="w" style="gap:8px">${[...Array(s.ile)].map((_, n) => `<div style="flex:1;height:48px;border-radius:24px;display:flex;align-items:center;justify-content:center;gap:5px;font-weight:700;${n < jest.length ? 'background:var(--na);color:var(--ink)' : n === jest.length ? 'border:3px solid var(--na)' : 'background:#ffffff17'}">${n < jest.length ? i('ok', 19) + jest[n][0] : `Seria ${n + 1}`}</div>`).join('')}</div>
    <div class="w mz" style="margin:auto 0 0"><button class="ko" style="width:66px;height:66px" data-a="pow" data-id="-1" aria-label="Mniej">${i('minus', 30)}</button><div class="num" style="font-size:min(150px,17dvh)">${sesja.pow}</div><button class="ko" style="width:66px;height:66px" data-a="pow" data-id="1" aria-label="Więcej">${i('plus', 30)}</button></div><p style="text-align:center;font-weight:600">${s.jed}</p>
    <div class="w mz" style="background:#ffffff17;border-radius:32px;height:62px;padding:0 7px;margin:auto 0 12px"><button class="ko" style="background:none" data-a="kg" data-id="-2.5" aria-label="Mniej kilogramów">${i('minus')}</button><b style="font-size:21px">${KG[c] === 0 ? `+${prz(sesja.kg)} kg do ciężaru ciała` : `${prz(sesja.kg)} kg`}</b><button class="ko" style="background:none" data-a="kg" data-id="2.5" aria-label="Więcej kilogramów">${i('plus')}</button></div>
    <button class="cz" style="flex:none;height:72px;font-size:22px" data-a="zrob">${i('ok', 28)}Seria zrobiona</button></div>`;
  },
  przerwa() {
    const c = sesja.cw[sesja.nr]; const s = serie(c); const nowe = sesja.wyn[sesja.nr].length === 0;
    const war = (kol, klip) => `<div style="position:absolute;inset:0;color:${kol};${klip}"><div class="h" style="position:absolute;top:66px;left:22px;font-size:36px">Przerwa</div><div class="num czas" style="position:absolute;top:172px;left:0;right:0;text-align:center;font-size:160px;letter-spacing:-.02em">${naMin(sesja.zost)}</div></div>`;
    return `<div style="position:absolute;inset:0;overflow:hidden;background:var(--ink)"><div id="poziom" style="position:absolute;inset:0;background:#d5dff2"></div>${war('var(--t)', '')}<div id="poziom2" style="position:absolute;inset:0">${war('var(--t)', '')}</div>
    <div style="position:absolute;left:16px;right:16px;bottom:30px;background:var(--ink);border-radius:34px;padding:20px"><div class="w" style="gap:8px;margin-bottom:18px"><button class="cz" style="height:54px;background:var(--pow2);color:var(--t)" data-a="czas" data-id="-15">${i('minus', 19)}15 s</button><button class="cz" style="height:54px;background:var(--pow2);color:var(--t)" data-a="czas" data-id="15">${i('plus', 19)}15 s</button></div><p class="m">${nowe ? 'Następne ćwiczenie' : `Następna seria, ${sesja.wyn[sesja.nr].length + 1} z ${s.ile}`}</p><div class="h" style="font-size:28px;margin:4px 0 14px">${CW[c].nazwa}</div><div class="w" style="gap:24px;align-items:baseline"><span><b class="num" style="font-size:56px">${s.pow}</b> ${s.jed}</span>${sesja.kg ? `<span><b class="num" style="font-size:56px">${prz(sesja.kg)}</b> kg</span>` : ''}</div>${c === 'przysiad' ? '' : ''}<button class="cz kol" style="margin-top:18px" data-a="dalej">Zaczynam wcześniej</button></div></div>`;
  },
  etap() { const t = T[sesja.id]; const e = t.et[sesja.nr]; const na = t.et[sesja.nr + 1]; return `<div style="position:absolute;inset:0;overflow:hidden;background:var(--ink);--k:var(--${t.r})"><div id="poziom" style="position:absolute;inset:0;background:#d5dff2"></div>${['var(--t)', 'var(--t)'].map((k, n) => `<div ${n ? 'id="poziom2"' : ''} style="position:absolute;inset:0"><div style="position:absolute;inset:0;color:${k}"><div style="position:absolute;top:66px;left:22px;right:80px"><b>Etap ${sesja.nr + 1} z ${t.et.length}</b><div class="h" style="font-size:${e[0].length > 24 ? 32 : 40}px;margin-top:8px">${e[0]}</div>${e[3] ? `<p class="eop">${e[3]}</p>` : ''}</div><div class="num czas" style="position:absolute;top:${e[3] && e[3].length > 40 ? 360 : 300}px;left:0;right:0;text-align:center;font-size:${e[1] > 9 ? 122 : 160}px">${naMin(sesja.zost)}</div></div></div>`).join('')}<button class="ko" style="position:absolute;top:60px;right:16px;background:var(--ink)" data-a="zakoncz" aria-label="Zakończ">${i('x')}</button><div style="position:absolute;left:16px;right:16px;bottom:30px;background:var(--ink);border-radius:34px;padding:20px"><p class="m">${na ? 'Potem' : 'To już ostatni etap'}</p><b style="font-size:21px">${na ? `${na[0]}, ${na[1] < 1 ? `${Math.round(na[1] * 60)} s` : `${na[1]} min`}` : 'Koniec treningu'}</b><div class="w" style="gap:8px;margin-top:16px"><button class="cz" style="background:var(--pow2);color:var(--t)" data-a="pauza">${sesja.pauza ? `${i('gra', 20)}Wznów` : `${i('pau', 20)}Pauza`}</button><button class="cz kol" data-a="nast">${na ? 'Dalej' : 'Koniec'}</button></div></div></div>`; },
  koniec() {
    const kg = sesja.wyn ? sesja.wyn.flatMap((w) => w).reduce((s, w) => s + w[0] * w[1], 0) : 0; const ser = sesja.wyn ? sesja.wyn.flat().length : 0; const t = T[sesja.id];
    return `<div class="s pelny cie"><div class="h" style="font-size:66px;margin:22px 4px 6px">Zrobione.</div><p style="font-size:20px;font-weight:600;margin:0 4px 24px">${t.n} za Tobą. Mięśnie rosną w czasie snu, więc połóż się dziś przed 23:00.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px 10px;margin:0 4px">${(sesja.wyn ? [[52, 'minuty'], [ser, 'serii'], [Math.round(kg).toLocaleString('pl-PL'), 'kg razem'], ['+2,5', 'kg w przysiadzie, rekord']] : [[t.min, 'minut'], [t.et.length, 'etapów'], [5, 'trening w tym tygodniu']]).map(([a, b]) => `<div><div class="num" style="font-size:52px">${a}</div><span style="font-weight:600">${b}</span></div>`).join('')}</div>
    <div style="margin:auto 0 18px"><b style="font-size:20px">Jak było?</b><div class="w" style="gap:8px;margin-top:10px">${[1, 2, 3, 4, 5].map((n) => `<button data-a="ocena" data-id="${n}" style="flex:1;height:58px;border-radius:20px;text-align:center;font-weight:800;font-size:22px;background:${ocena === n ? 'var(--na)' : '#ffffff17'};color:${ocena === n ? 'var(--ink)' : 'inherit'}">${n}</button>`).join('')}</div></div>
    <button class="rz" style="margin-bottom:10px" data-a="przepis" data-id="chili"><img class="ob" src="${FOTO.chili}" alt=""><span class="sr"><span class="m">Teraz zjedz</span><b>Chili z wołowiną i fasolą</b></span>${i('dal', 20)}</button><button class="cz" style="flex:none" data-a="zapiszT">Zapisz i wróć</button></div>`;
  },
  jedzenie() {
    const s = menu.reduce((a, x) => [a[0] + PRZ[x[2]].kcal, a[1] + PRZ[x[2]].bialko], [0, 0]); const n = menu.findIndex((_, k) => !zjedz.has(k));
    return `<div class="s"><div class="gora"><div class="h h1">Jedzenie</div><div class="w" style="gap:8px"><button class="ko" data-a="idz" data-id="przepisy" aria-label="Szukaj przepisów">${i('szuk')}</button><button class="ko" data-a="idz" data-id="zakupy" aria-label="Zakupy">${i('kosz')}</button></div></div><div class="w" style="gap:24px;margin:0 4px 18px"><span><b class="num" style="font-size:32px">${s[0]}</b> kcal</span><span><b class="num" style="font-size:32px">${s[1]}</b> g białka</span></div>
    ${menu.map(([g, r, id], k) => { const p = PRZ[id]; return k === n ? `<div class="kt cien" style="height:290px;margin-bottom:8px">${FOTO[PZD[id]] ? `<img src="${FOTO[PZD[id]]}" alt="">` : ''}<div class="tr" style="justify-content:flex-end"><span>${r}, ${g}</span><div class="h" style="font-size:30px;margin:4px 0 12px">${p.nazwa}</div><div class="w" style="gap:8px"><button class="cz" style="height:56px" data-a="przepis" data-id="${id}">Przepis</button><button class="ko" style="width:56px;height:56px;background:#f3f5f433" data-a="zjedz" data-id="${k}" aria-label="Zjedzone">${i('ok')}</button><button class="ko" style="width:56px;height:56px;background:#f3f5f433" data-a="zampos" data-id="${k}" aria-label="Zamień">${i('zam')}</button></div></div></div>` : `<button class="rz" data-a="przepis" data-id="${id}" style="${zjedz.has(k) ? 'min-height:68px' : ''}">${obraz(PZD[id], zjedz.has(k) ? 'ob maly' : 'ob')}<span class="sr"><span class="m">${g}${zjedz.has(k) ? ', zjedzone' : ''}</span><b>${kr(p.nazwa)}</b></span>${i(zjedz.has(k) ? 'ok' : 'dal', 21)}</button>`; }).join('')}
    <div class="h h2">Przepisy dla Ciebie</div><div class="poz">${['dorsz', 'zupa', 'ryz', 'k1'].map((id) => `<button data-a="przepis" data-id="${id}" style="width:210px"><img src="${FOTO[PZD[id]]}" alt="" style="width:210px;height:150px;object-fit:cover;border-radius:26px;display:block;margin-bottom:9px"><b style="line-height:1.15;display:block;font-size:18px">${PRZ[id].nazwa}</b><span class="m">${PRZ[id].czas}</span></button>`).join('')}</div></div>`;
  },
  przepisy() { const f = { wszystkie: () => true, szybkie: (p) => parseInt(p.czas, 10) <= 10, bialko: (p) => p.bialko >= 40, sluzba: (p) => p.porcje === 2 }; return `<div class="s">${gora('Przepisy')}<div class="poz" style="margin-bottom:14px"><div class="zn" style="flex-wrap:nowrap">${[['wszystkie', 'Wszystkie'], ['szybkie', 'Do 10 minut'], ['bialko', 'Dużo białka'], ['sluzba', 'Do pudełka na służbę']].map(([k, n]) => `<button class="${(f[filtr] ? filtr : 'wszystkie') === k ? 'akt' : ''}" data-a="filtr" data-id="${k}">${n}</button>`).join('')}</div></div>${Object.entries(PRZ).filter(([, p]) => (f[filtr] || f.wszystkie)(p)).map(([id, p]) => `<button class="rz" data-a="przepis" data-id="${id}">${obraz(PZD[id])}<span class="sr"><b>${p.nazwa}</b><span class="m">${p.czas}, ${p.bialko} g białka</span></span></button>`).join('')}</div>`; },
  przepis(id) {
    const p = PRZ[id]; const x = porcje / p.porcje;
    return `<div class="s" style="padding-top:0;--k:var(--sila)"><div class="kt cien" style="height:380px;border-radius:0 0 40px 40px;margin:0 -16px;width:auto;background:${FOTO[PZD[id]] ? 'var(--ink)' : '#8a5a2b'}">${FOTO[PZD[id]] ? `<img src="${FOTO[PZD[id]]}" alt="">` : ''}<div class="tr" style="padding:54px 20px 22px"><button class="ko" style="background:#11171a99" data-a="wroc" aria-label="Wróć">${i('wst')}</button><div class="h" style="font-size:37px">${p.nazwa}</div></div></div>
    <div class="w mz" style="margin:20px 4px">${[[p.kcal, 'kcal'], [p.bialko, 'g białka'], [parseInt(p.czas, 10), 'min']].map(([a, b]) => `<span><b class="num" style="font-size:34px">${a}</b> ${b}</span>`).join('')}</div><button class="cz kol" data-a="gotuj" data-id="${id}">Gotuję krok po kroku</button>
    <div class="w mz" style="margin:28px 4px 8px"><div class="h" style="font-size:25px">Składniki</div><div class="w" style="background:var(--pow);border-radius:26px;gap:2px"><button class="ko" data-a="porcje" data-id="-1" aria-label="Mniej porcji">${i('minus', 20)}</button><b>${porcje} ${porcje === 1 ? 'porcja' : porcje < 5 ? 'porcje' : 'porcji'}</b><button class="ko" data-a="porcje" data-id="1" aria-label="Więcej porcji">${i('plus', 20)}</button></div></div>
    ${p.skladniki.map((s) => `<div class="zak"><span class="t">${s.co[0].toUpperCase() + s.co.slice(1)}</span><span class="m" style="color:var(--t);font-weight:700;font-size:17px;white-space:nowrap">${Math.round(s.g * x)} ${PROD[s.co].ml ? 'ml' : 'g'}</span></div>`).join('')}${p.doSmaku ? `<p class="m" style="margin:12px 4px">Do smaku: ${p.doSmaku}</p>` : ''}<div class="h h2">Przygotowanie</div><ol class="kr">${p.kroki.map((k, n) => `<li><span class="n">${n + 1}</span><span>${k}</span></li>`).join('')}</ol>${p.rada ? `<p style="background:var(--pow);border-radius:24px;padding:16px 18px;margin-top:14px">${p.rada}</p>` : ''}</div>`;
  },
  gotuj(id, n = 0) { const p = PRZ[id]; const m = p.kroki[n].match(/(\d+)(?:-(\d+))? minut/); const ost = n === p.kroki.length - 1; return `<div class="s pelny cie"><div class="gora"><button class="ko" data-a="wroc" aria-label="Zamknij">${i('x')}</button><b>Krok ${n + 1} z ${p.kroki.length}</b><span style="width:48px"></span></div><div class="w" style="gap:6px">${p.kroki.map((_, k) => `<span style="flex:1;height:7px;border-radius:4px;background:${k <= n ? 'var(--na)' : '#ffffff26'}"></span>`).join('')}</div><div class="h" style="font-size:${p.kroki[n].length > 110 ? 31 : 38}px;line-height:1.1;letter-spacing:-.02em;margin:auto 4px">${p.kroki[n]}</div>${m ? `<button class="cz" id="minut" style="flex:none;background:#ffffff17;color:var(--na);margin-bottom:10px" data-a="minutnik" data-id="${m[2] || m[1]}">${i('zeg')}Odlicz ${m[2] || m[1]} min</button>` : ''}<div class="w" style="gap:8px"><button class="ko" style="width:72px;height:72px" data-a="krok" data-id="${id}" data-n="${n - 1}" aria-label="Poprzedni">${i('wst')}</button><button class="cz" style="height:72px" ${ost ? 'data-a="wroc"' : `data-a="krok" data-id="${id}" data-n="${n + 1}"`}>${ost ? 'Gotowe' : 'Następny krok'}</button></div></div>`; },
  zakupy() { const s = {}; menu.forEach((x) => PRZ[x[2]].skladniki.forEach((q) => { s[q.co] = (s[q.co] || 0) + (q.g * 3) / PRZ[x[2]].porcje; })); const d = {}; Object.entries(s).forEach(([c, g]) => { const p = PROD[c]; (d[p.dzial] = d[p.dzial] || []).push([c, `${Math.max(1, Math.ceil(g / p.opak - 0.05))} ${p.jedn}`]); }); return `<div class="s">${gora('Zakupy na 3 dni')}<p class="m" style="margin:0 4px">Odhaczone: ${odh.size} z ${Object.keys(s).length}</p>${Object.entries(d).map(([n, l]) => `<div class="h h2">${n}</div><div style="background:var(--pow);border-radius:28px;padding:4px 18px">${l.map(([c, ile]) => `<button class="zak ${odh.has(c) ? 'ok' : ''}" data-a="odh" data-id="${c}"><span class="o">${odh.has(c) ? i('ok', 18) : ''}</span><span class="t">${c[0].toUpperCase() + c.slice(1)}</span><span class="m">${ile}</span></button>`).join('')}</div>`).join('')}</div>`; },
  wiedza() {
    const ile = {}; KARTY.forEach((k) => k.h.forEach((h) => { ile[h] = (ile[h] || 0) + 1; })); const top = Object.entries(ile).sort((a, b) => b[1] - a[1]); const akt = szuk || tagi.size;
    return `<div class="s"><div class="h h1" style="margin:4px">Wiedza</div><p class="m" style="margin:0 4px 16px">${KARTY.length} krótkich kart z Twoich książek i artykułów</p><label class="szuk">${i('szuk')}<input id="sz" type="search" placeholder="Szukaj, np. zbieg, kolano, sen" value="${szuk.replace(/"/g, '&quot;')}" autocomplete="off"></label>
    <div class="zn" style="margin-top:12px">${(akt ? top.filter(([h]) => tagi.has(h)).concat(top.filter(([h]) => !tagi.has(h)).slice(0, 6)) : top.slice(0, 11)).map(([h, n]) => `<button class="${tagi.has(h) ? 'akt' : ''}" data-a="tag" data-id="${h}">#${h} <i>${n}</i></button>`).join('')}<button data-a="tagi">Więcej</button></div><div id="wyn">${akt ? wyniki() : `
    <div class="h h2">Działy</div><div style="display:grid;gap:8px">${DZIALY.map(([n, k, t], x) => `<button style="background:var(--pow);border-radius:26px;padding:18px 20px;display:flex;justify-content:space-between;align-items:center;min-height:84px" data-a="dzial" data-id="${x}"><span class="h" style="font-size:26px;max-width:230px">${n}</span><span style="text-align:right;font-weight:600"><b class="num" style="font-size:34px;display:block">${t.reduce((s, q) => s + TEMAT(q).k.length, 0)}</b>kart</span></button>`).join('')}</div>
    <div class="h h2">Książki</div>${[['S', 'Jerzy Skarżyński', 'Biegiem przez życie'], ['G', 'Jeff Galloway', 'Bieganie metodą Gallowaya'], ['D', 'Jack Daniels', 'Bieganie metodą Danielsa'], ['K', 'Mark Kleanthous', 'Triatlon od A do Z, fragment'], ['A', 'Artykuły', 'Noakes, Williamson i inni']].map(([z, a, t]) => `<button class="rz lew" data-a="ksiazka" data-id="${z}"><span class="sr"><b>${t}</b><span class="m">${a}</span></span><b class="num" style="font-size:24px">${KARTY.filter((k) => k.z.includes(z)).length}</b></button>`).join('')}<button class="rz lew" data-a="idz" data-id="slownik"><span class="sr"><b>Słowniczek</b><span class="m">Trudne pojęcia prostymi słowami</span></span><b class="num" style="font-size:24px">${WIEDZA.pojecia.length}</b></button>`}</div></div>`;
  },
  dzial(x) { const [n, k, t] = DZIALY[x]; return `<div class="s" style="--k:var(--${k})">${gora('Wiedza')}<div class="h" style="font-size:46px;margin:6px 4px 22px;color:var(--k)">${n}</div>${t.map((id) => { const q = TEMAT(id); return `<button class="rz lew" data-a="temat" data-id="${id}"><span class="sr"><b style="font-size:20px">${q.t}</b><span class="m">${q.o}</span></span><b class="num" style="font-size:24px;color:var(--k)">${q.k.length}</b></button>`; }).join('')}</div>`; },
  temat(id) { const t = TEMAT(id); const d = DZIALY.find((q) => q[2].includes(id)); return `<div class="s" style="--k:var(--${d[1]})">${gora(d[0])}<div class="h h1" style="margin:6px 4px">${t.t}</div><p class="m" style="margin:0 4px 16px">${t.o}</p><button class="cz kol" style="margin-bottom:16px" data-a="karta" data-id="${t.k[0].id}">Czytaj po kolei, ok. ${Math.max(2, Math.round(t.k.length * 0.6))} min</button>${t.k.map(kartaW).join('')}</div>`; },
  karta(id) { const k = KARTY.find((q) => q.id === id); const t = TEMAT(k.tem); const n = t.k.findIndex((q) => q.id === id); const na = t.k[n + 1]; const d = DZIALY.find((q) => q[2].includes(k.tem)); return `<div class="s" style="--k:var(--${d[1]})">${gora(`${n + 1} z ${t.k.length}`, `<button class="ko" style="${zapisane.has(id) ? 'background:var(--k);color:var(--na)' : ''}" data-a="zapisz" data-id="${id}" aria-label="Zapisz na później">${i('zak')}</button>`)}<div class="na" style="background:var(--k);border-radius:34px;padding:26px 22px"><div class="h" style="font-size:${k.t.length > 34 ? 32 : 40}px">${k.t}</div><p style="font-size:20px;line-height:1.3;font-weight:600;margin-top:18px">${k.l}</p></div>${k.d ? `<p style="margin:18px 4px 0"><b>Ile: ${k.d}</b></p>` : ''}${k.p.length ? `<ul class="kr" style="margin:14px 4px">${k.p.map((x) => `<li><span class="n" style="min-width:24px;padding-top:1px">${i('ok', 22)}</span><span style="font-size:18px">${x}</span></li>`).join('')}</ul>` : ''}${k.tab ? `<div style="overflow-x:auto;margin:16px 4px"><table><tr>${k.tab.head.map((x) => `<th>${x}</th>`).join('')}</tr>${k.tab.rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}<div class="zn" style="margin:20px 0 12px">${k.h.map((h) => `<button data-a="tagz" data-id="${h}">#${h}</button>`).join('')}</div><p class="m" style="margin:0 4px 20px">Źródło: ${ZR[k.z] || ''}</p>${na ? `<button class="rz lew" data-a="karta" data-id="${na.id}" style="min-height:96px"><span class="sr"><span class="m">Następna karta</span><b>${na.t}</b></span>${i('dal')}</button>` : `<button class="cz kol" data-a="temat" data-id="${k.tem}">Cały temat przeczytany</button>`}</div>`; },
  ksiazka(z) { return `<div class="s">${gora('Z książki')}<div class="h h1" style="margin:6px 4px 18px">${{ S: 'Skarżyński', G: 'Galloway', D: 'Daniels', K: 'Kleanthous', A: 'Artykuły' }[z]}</div>${KARTY.filter((k) => k.z.includes(z)).map(kartaW).join('')}</div>`; },
  slownik() { return `<div class="s">${gora('Słowniczek')}${WIEDZA.pojecia.map((p) => `<div style="padding:14px 4px;border-bottom:1px solid var(--pow2)"><b style="font-size:20px">${p.term}</b><p class="m">${p.def}</p></div>`).join('')}</div>`; },
  postepy() { return ''; },
  ustawienia() { return ''; },
};
const maKg = (c) => /suwnica|brama|hant|kettlebell|ciężar|piłka 8/.test(CW[c].sp);
function serie(c, n = 0, t = null) { const o = t && t.daw && t.daw[c]; if (o) { const m = o.match(/(?:(\d+) x )?(\d+)( s)?/); return { ile: Number(m[1] || 1), pow: Number(m[2]), jed: m[3] ? 'sekund' : 'powtórzeń', uw: o.split(', ').slice(1).join(', ') }; } const d = CW[c].dawka; const p = d.match(/po (\d+)(?:-(\d+))?/); return { ile: n || parseInt(d, 10) || 3, pow: p ? Number(p[2] && c !== 'pompki' ? p[2] : p[1]) + (c === 'pompki' ? 4 : 0) : 10, jed: /sekund/.test(d) ? 'sekund' : 'powtórzeń' }; }
const brakO = (c) => !RUCHY[CW[c].ob];
const obrazCw = (c) => (brakO(c) ? '<span class="ob pust" style="font-size:14px;font-weight:600;text-align:center">bez<br>zdjęcia</span>' : `<span class="ob dwa"><span style="background-image:url(foto/m-${CW[c].ob}.webp?w=${RUCHY[CW[c].ob][3]})"></span></span>`);
// Animacja, a pod nią trzy nieruchome ujęcia w kolejności ruchu
const kadryCw = (ob) => { const [n, wKolko, , , uj] = RUCHY[ob]; const l = uj || (wKolko ? [0, 1, 2].map((x) => Math.round((x * n) / 3)) : [0, Math.round((n - 1) / 2), n - 1]); const op = wKolko ? ['1', '2', '3'] : ['Początek', 'W połowie', 'Koniec']; return `<div class="kadry">${l.map((k, x) => `<figure><canvas width="480" height="360" data-ob="${ob}" data-kadr="${k}"></canvas><figcaption>${op[x]}</figcaption></figure>`).join('')}</div>`; };
const animCw = (c, h) => (brakO(c) ? `<div class="pust" style="height:${h};font-weight:600">Bez zdjęcia, opis jest niżej</div>` : `<button class="anim" data-a="ruch" style="height:${h}" aria-label="Ruch w ćwiczeniu, dotknij, żeby zatrzymać"><canvas width="480" height="360" data-ob="${CW[c].ob}" data-trzymaj="${/sekund|minut/.test(CW[c].dawka) ? 1 : 0}"></canvas><i></i></button>`);
const duzeCw = (c, h) => animCw(c, h) + (brakO(c) ? '' : kadryCw(CW[c].ob));
const wykres = (kg) => { const w = [0.78, 0.83, 0.83, 0.89, 0.94, 0.94, 1].map((x) => Math.round((kg * x) / 2.5) * 2.5); const mn = Math.min(...w) - 2.5; const pk = w.map((v, n) => [12 + n * 55, 130 - ((v - mn) / (kg - mn || 1)) * 100]); return `<div style="background:var(--pow);border-radius:30px;padding:18px"><div class="w mz"><span class="m">Przykładowe dane</span><b class="num" style="font-size:30px;color:var(--sila)">${prz(kg)} kg</b></div><svg viewBox="0 0 354 146" style="width:100%;margin-top:8px" role="img" aria-label="Ciężar rośnie z ${w[0]} do ${kg} kg"><polyline points="${pk.map((q) => q.join(',')).join(' ')}" fill="none" stroke="#f3f5f4" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>${pk.map((q, n) => `<circle cx="${q[0]}" cy="${q[1]}" r="${n === 6 ? 8 : 5}" fill="#f3f5f4"/>`).join('')}</svg></div>`; };
const kartaW = (k) => `<button class="rz lew" data-a="karta" data-id="${k.id}"><span class="sr"><b>${k.t}</b><span class="m">${k.l}</span></span>${i('dal', 20)}</button>`;
const bezOg = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
function wyniki() { const sl = bezOg(szuk).split(/\s+/).filter(Boolean).map((x) => (x.length > 5 ? x.slice(0, -1) : x)); const w = KARTY.filter((k) => [...tagi].every((h) => k.h.includes(h))).map((k) => { const a = bezOg(`${k.t} ${k.l}`); const b = bezOg(`${a} ${k.p.join(' ')} ${k.h.join(' ')} ${JSON.stringify(k.tab || '')}`); return [k, sl.every((x) => b.includes(x)) ? 1 + sl.filter((x) => bezOg(k.t).includes(x)).length * 4 + sl.filter((x) => a.includes(x)).length : 0]; }).filter((x) => x[1]).sort((a, b) => b[1] - a[1]); return `<div class="h h2">${w.length ? `Znalezione: ${w.length}` : 'Nic nie znalazłem'}</div>${w.length ? w.slice(0, 40).map((x) => kartaW(x[0])).join('') : '<p class="m" style="margin:0 4px">Spróbuj krótszego słowa albo usuń hashtag.</p>'}`; }

const ZAKL = { dzis: 'dzis', wybor: 'dzis', trening: 'dzis', cwicz: 'dzis', plan: 'plan', jedzenie: 'jedz', przepisy: 'jedz', przepis: 'jedz', zakupy: 'jedz', wiedza: 'wiedza', dzial: 'wiedza', temat: 'wiedza', karta: 'wiedza', ksiazka: 'wiedza', slownik: 'wiedza', postepy: 'post', ustawienia: 'dzis' };
const PRZEW = [['kalendarz', 'Kalendarz na komputerze'], ['otworz', 'Otwarcie aplikacji'], ['dzis', 'Dziś'], ['trening', 'Trening przed startem', 'silaA'], ['wybor', 'Wybór innego treningu'], ['seria', 'W trakcie serii'], ['przerwa', 'Przerwa'], ['etap', 'Trenażer z odcinkami'], ['koniec', 'Po treningu'], ['plan', 'Plan tygodnia'], ['dzien', 'Rozpiska dnia', '2026-12-21'], ['jedzenie', 'Jedzenie'], ['przepis', 'Przepis', 'chili'], ['gotuj', 'Gotowanie krok po kroku', 'chili'], ['zakupy', 'Zakupy'], ['wiedza', 'Wiedza z książek'], ['karta', 'Karta wiedzy', 'spokojnie-80'], ['postepy', 'Postępy']];
function rysuj(zostan) {
  const [e, ...p] = stos[stos.length - 1]; const ek = $('#ek'); const y = ek.scrollTop; ek.innerHTML = E[e](...p); sierotki(ek); ek.scrollTop = zostan ? y : 0; if (zostan) { const s = ek.firstElementChild; s.style.animation = 'none'; }
  const z = ZAKL[e]; $('#nav').innerHTML = z ? `<nav>${[['dzis', 'Dziś', 'dzis'], ['plan', 'Plan', 'plan'], ['sila', 'Ćwiczenia', 'baza'], ['jedz', 'Jedzenie', 'jedzenie'], ['wiedza', 'Wiedza', 'wiedza'], ['post', 'Postępy', 'postepy']].map(([k, n, s]) => `<button class="${k === z ? 'akt' : ''}" data-a="idz" data-id="${s}">${i(k)}<span>${n}</span></button>`).join('')}</nav>` : '';
  document.querySelectorAll('.przew button').forEach((b) => b.classList.toggle('akt', b.dataset.id === e)); if (['przerwa', 'etap'].includes(e)) { poziom(); }
}
// Pojedyncze litery nie zostają na końcu linii
function sierotki(w) { const s = document.createTreeWalker(w, NodeFilter.SHOW_TEXT); while (s.nextNode()) { const v = s.currentNode.nodeValue; const n = v.replace(/(^|[\s(\u00a0])([aiouwzAIOUWZ]) (?=\S)/g, '$1$2\u00a0').replace(/(\d) (?=(kg|g|min|kcal|minut|godzin|s)\b)/g, '$1\u00a0'); if (n !== v) { s.currentNode.nodeValue = n; } } }
const idz = (...a) => { stos.push(a); rysuj(); };
const zamien = (...a) => { stos[stos.length - 1] = a; rysuj(); };
function stopZ() { clearInterval(zeg); zeg = null; }
function poziom() { const u = Math.max(0, sesja.zost / sesja.cal); const g = (1 - u) * 100; const a = $('#poziom'); if (!a) { stopZ(); return; } a.style.transform = `translateY(${g}%)`; $('#poziom2').style.clipPath = `inset(${g}% 0 0 0)`; document.querySelectorAll('.czas').forEach((c) => { c.textContent = naMin(Math.ceil(sesja.zost)); }); }
function ruszZ(s, koniec) { stopZ(); sesja.zost = s; sesja.cal = s; let t = Date.now(); zeg = setInterval(() => { const n = Date.now(); if (!sesja.pauza) { sesja.zost -= (n - t) / 1000; } t = n; if (sesja.zost <= 0) { stopZ(); koniec(); return; } poziom(); }, 200); }
function ustaw() { const c = sesja.cw[sesja.nr]; sesja.pow = serie(c).pow; sesja.kg = KG[c] || 0; }
function startS(id) { const t = T[id]; ocena = 0; if (t.cw) { sesja = { id, cw: [...t.cw], nr: 0, wyn: t.cw.map(() => []) }; ustaw(); idz('seria'); } else { sesja = { id, nr: 0 }; etapuj(true); } }
function etapuj(nowy) { const t = T[sesja.id]; if (sesja.nr >= t.et.length) { stopZ(); zamien('koniec'); return; } sesja.pauza = false; ruszZ(t.et[sesja.nr][1] * 60, () => { sesja.nr += 1; etapuj(); }); if (nowy) { idz('etap'); } else { zamien('etap'); } }
function arkusz(h) { $('#ark').innerHTML = `<div class="ark" data-a="zark"><div>${h}</div></div>`; sierotki($('#ark')); }
const AK = {
  otworz: () => { stos = [['dzis']]; rysuj(); },
  wroc: () => { stopZ(); if (stos.length > 1) { stos.pop(); } else { stos = [['dzis']]; } porcje = 1; rysuj(); },
  idz: (d) => { stopZ(); filtr = 'wszystkie'; if (['wybor', 'przepisy', 'zakupy', 'slownik', 'ustawienia'].includes(d)) { idz(d); } else { stos = [[d]]; rysuj(); } },
  trening: (d) => idz('trening', d), cwicz: (d) => idz('cwicz', d), start: startS, forma: (d) => { forma = d; dzisId = null; rysuj(true); }, filtr: (d) => { filtr = d; rysuj(true); },
  odloz: () => arkusz(`<div class="h" style="font-size:30px;margin:0 4px 6px">Odłożyć trening?</div><p class="m" style="margin:0 4px 16px">Przeniosę go na najbliższy lekki dzień.</p>${['Zmęczenie', 'Brak czasu', 'Coś boli', 'Po prostu nie dziś'].map((x) => `<button class="rz lew" style="min-height:62px" data-a="odlozone" data-id="${x}"><b class="sr">${x}</b></button>`).join('')}`),
  odlozone: () => { $('#ark').innerHTML = ''; forma = 'slabo'; dzisId = null; stos = [['dzis']]; rysuj(); },
  zark: (d, b, e) => { if (e.target === b) { $('#ark').innerHTML = ''; } },
  opis: (d) => arkusz(`<div class="h" style="font-size:28px;margin:0 4px 10px">${CW[d].nazwa}</div><p style="margin:0 4px 8px">${CW[d].opis}</p><ol class="kr" style="margin:0 4px">${CW[d].jak.map((x, n) => `<li><span class="n">${n + 1}</span><span>${x}</span></li>`).join('')}</ol>${CW[d].cz ? `<p style="margin:12px 4px"><b>Co masz czuć.</b> ${CW[d].cz}</p>` : ''}<ul class="kr" style="--k:var(--mocny);margin:8px 4px 16px">${CW[d].nie.map((x) => `<li><span class="n">${i('x', 22)}</span><span>${x}</span></li>`).join('')}</ul><button class="cz" data-a="zamark">Rozumiem</button>`),
  zamark: () => { $('#ark').innerHTML = ''; },
  zamcw: () => arkusz(`<div class="h" style="font-size:28px;margin:0 4px 14px">Zamień ćwiczenie</div>${['wykrok', 'sklon', 'podciag', 'lydki', 'mostek1'].filter((c) => !sesja.cw.includes(c)).map((c) => `<button class="rz" data-a="wstcw" data-id="${c}">${obrazCw(c)}<span class="sr"><b>${CW[c].nazwa}</b><span class="m">${CW[c].dawka}</span></span></button>`).join('')}`),
  wstcw: (d) => { $('#ark').innerHTML = ''; sesja.cw[sesja.nr] = d; sesja.wyn[sesja.nr] = []; ustaw(); rysuj(); },
  pow: (d) => { sesja.pow = Math.max(0, sesja.pow + Number(d)); rysuj(true); }, kg: (d) => { sesja.kg = Math.max(0, sesja.kg + Number(d)); rysuj(true); },
  zrob: () => { const w = sesja.wyn[sesja.nr]; w.push([sesja.pow, sesja.kg]); if (w.length >= serie(sesja.cw[sesja.nr]).ile) { sesja.nr += 1; if (sesja.nr >= sesja.cw.length) { sesja.nr -= 1; zamien('koniec'); return; } ustaw(); } sesja.pauza = false; ruszZ(75, () => zamien('seria')); zamien('przerwa'); },
  dalej: () => { stopZ(); zamien('seria'); }, czas: (d) => { sesja.zost = Math.max(1, sesja.zost + Number(d)); sesja.cal = Math.max(sesja.cal, sesja.zost); poziom(); },
  zakoncz: () => { stopZ(); zamien('koniec'); }, pauza: () => { sesja.pauza = !sesja.pauza; rysuj(true); }, nast: () => { sesja.nr += 1; etapuj(); }, ocena: (d) => { ocena = Number(d); rysuj(true); },
  sluzba: (d) => { sluzby[d] = sluzby[d] ? 0 : 1; rysuj(true); },
  przepis: (d) => { porcje = 1; idz('przepis', d); }, porcje: (d) => { porcje = Math.min(8, Math.max(1, porcje + Number(d))); rysuj(true); }, gotuj: (d) => idz('gotuj', d, 0), krok: (d, b) => { const n = Number(b.dataset.n); stopZ(); if (n < 0) { AK.wroc(); return; } zamien('gotuj', d, n); },
  minutnik: (d) => { stopZ(); let s = Number(d) * 60; const t = () => { const m = $('#minut'); if (!m || s < 0) { stopZ(); return; } m.innerHTML = `${i('zeg')}<b class="num" style="font-size:26px">${naMin(s)}</b>`; s -= 1; }; zeg = setInterval(t, 1000); t(); },
  odh: (d) => { if (odh.has(d)) { odh.delete(d); } else { odh.add(d); } rysuj(true); }, zjedz: (d) => { zjedz.add(Number(d)); rysuj(true); },
  zampos: (d) => arkusz(`<div class="h" style="font-size:28px;margin:0 4px 14px">Zamień posiłek</div>${['dorsz', 'zupa', 'ryz', 'curry', 'k4', 'k3'].map((x) => `<button class="rz" data-a="nowypos" data-id="${x}" data-n="${d}">${obraz(PZD[x])}<span class="sr"><b>${PRZ[x].nazwa}</b><span class="m">${PRZ[x].czas}, ${PRZ[x].bialko} g białka</span></span></button>`).join('')}`),
  nowypos: (d, b) => { menu[b.dataset.n][2] = d; $('#ark').innerHTML = ''; rysuj(true); },
  dzial: (d) => idz('dzial', Number(d)), temat: (d) => idz('temat', d), karta: (d) => { if (stos[stos.length - 1][0] === 'karta') { zamien('karta', d); } else { idz('karta', d); } }, ksiazka: (d) => idz('ksiazka', d), zapisz: (d) => { if (zapisane.has(d)) { zapisane.delete(d); } else { zapisane.add(d); } rysuj(true); },
  tag: (d) => { if (tagi.has(d)) { tagi.delete(d); } else { tagi.add(d); } $('#ark').innerHTML = ''; rysuj(true); }, tagz: (d) => { tagi = new Set([d]); szuk = ''; stos = [['wiedza']]; rysuj(); },
  tagi: () => { const n = {}; KARTY.forEach((k) => k.h.forEach((h) => { n[h] = (n[h] || 0) + 1; })); arkusz(`<div class="h" style="font-size:28px;margin:0 4px 16px">Wszystkie hashtagi</div><div class="zn">${Object.keys(n).sort((a, b) => a.localeCompare(b, 'pl')).map((h) => `<button style="background:var(--pow2)" class="${tagi.has(h) ? 'akt' : ''}" data-a="tag" data-id="${h}">#${h} <i>${n[h]}</i></button>`).join('')}</div>`); },
  przew: (d, b) => { stopZ(); $('#ark').innerHTML = ''; szuk = ''; tagi.clear(); filtr = 'wszystkie'; if (d === 'kalendarz') { rysujK(); return; } if (d === 'plan') { widok = 'tydzien'; tydz = ponD(DZIS); } if (d === 'otworz') { AK.otworz(); return; } if (d === 'etap') { sesja = { id: 'trenmocno', nr: 1 }; stos = [['dzis'], ['trening', 'trenmocno']]; etapuj(true); sesja.zost = 112; poziom(); return; } if (['seria', 'przerwa', 'koniec'].includes(d)) { sesja = { id: 'silaA', cw: [...T.silaA.cw], nr: 0, wyn: T.silaA.cw.map(() => []) }; stos = [['dzis']]; if (d === 'przerwa') { sesja.wyn[0].push([8, 45]); ustaw(); ruszZ(75, () => zamien('seria')); sesja.zost = 52; } else if (d === 'seria') { sesja.nr = 1; sesja.wyn[0] = [[8, 45], [8, 45], [8, 45]]; sesja.wyn[1] = [[11, 0]]; ustaw(); } else { sesja.wyn = sesja.cw.map((c) => [...Array(serie(c).ile)].map(() => [serie(c).pow, KG[c]])); ocena = 4; } idz(d); return; } stos = ZAKL[d] && !b.dataset.p ? [[d]] : [[ZAKL[d] === 'wiedza' ? 'wiedza' : ['przepis', 'gotuj'].includes(d) ? 'jedzenie' : d === 'dzien' ? 'plan' : 'dzis'], [d, b.dataset.p]]; rysuj(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) { AK[b.dataset.a](b.dataset.id, b, e); } });
document.addEventListener('input', (e) => { if (e.target.id === 'sz') { szuk = e.target.value; const w = $('#wyn'); if (szuk || tagi.size) { w.innerHTML = wyniki(); } else { rysuj(true); $('#sz').focus(); } } });
function skala() { $('.tel').style.transform = ''; }
addEventListener('resize', skala);
$('.przew div').innerHTML = PRZEW.map(([d, n, p]) => `<button data-a="przew" data-id="${d}" ${p ? `data-p="${p}"` : ''}>${n}</button>`).join('');


// Powroty po urazach i nauka umiejętności. Dawki ostrożne, do zmiany po wizycie u fizjoterapeuty.
const ZASADY_BOLU = ['Ból w trakcie do 3 na 10 jest w porządku. Przy większym zmniejsz ciężar albo zakres.', 'Następnego ranka ma być tak jak przed ćwiczeniem. Jeśli jest gorzej, cofnij się o krok.', 'Do kolejnego etapu przejdź dopiero, gdy spełnisz warunek zapisany na końcu.'];
const URAZY = {
  ledzwie: { n: 'Dół pleców', o: 'Ból po dźwiganiu, skręcie albo długim siedzeniu.', biegaj: 'Spacer od pierwszego dnia. Bieg wraca, gdy szybki marsz przez 30 minut nie nasila bólu.', lekarz: 'Drętwienie krocza, kłopot z oddaniem moczu, słabnąca noga, gorączka albo ból po upadku. Wtedy od razu na pomoc doraźną.', e: [
    ['Uspokój', 'zwykle pierwszy tydzień', [['kociz', '2 x 8'], ['sfinks', '2 x 40 s'], ['czworkar', '2 x 60 s'], ['dziecko', '60 s']], 'Wstajesz z krzesła bez kłucia.'],
    ['Wzmocnij', 'około 3 tygodni', [['robakm', '3 x 8'], ['piesek', '3 x 8'], ['deskab', '2 x 20 s'], ['noga1', '3 x 10']], 'Deska bokiem 30 sekund na każdą stronę bez bólu.'],
    ['Wróć do ciężaru', 'kolejne 4 tygodnie', [['ciagkb', '3 x 10'], ['rdl1', '3 x 8'], ['walizka', '3 x 30 s'], ['pallof', '2 x 10']], 'Podnosisz kettlebell 16 kg 10 razy i następnego dnia nic nie czujesz.']] },
  lokiec: { n: 'Łokieć z przodu', o: 'Dyskomfort w zgięciu łokcia przy uginaniu i podciąganiu.', biegaj: 'Bieganie bez ograniczeń. Odpuść kijki, jeśli je czujesz.', lekarz: 'Nagły trzask, siniak, brak siły przy odwracaniu dłoni albo mrowienie palców. To wymaga szybkiego badania.', e: [
    ['Uspokój', '1-2 tygodnie', [['lokiecizo', '5 x 40 s'], ['przedramie', '2 x 30 s'], ['wioslo', '2 x 12, lekko']], 'Trzymanie hantla nie boli ani w trakcie, ani rano.'],
    ['Wzmocnij', '4-6 tygodni', [['mlotekw', '3 x 10'], ['wioslohn', '3 x 10'], ['brbic', '2 x 12, lekko']], 'Uginasz tyle samo obiema rękami, bez kłucia.'],
    ['Wróć do drążka', '3-4 tygodnie', [['zwis', '3 x 30 s'], ['podciag', '3 x 8'], ['podciaganie', '4 x 3, dłonie do siebie']], 'Trzy treningi z podciąganiem bez objawów.']] },
  kolano: { n: 'Kolano z przodu', o: 'Ból wokół rzepki na schodach, zbiegach i po siedzeniu.', biegaj: 'Biegaj po płaskim, krócej i krótszym krokiem. Zbiegi wracają na końcu.', lekarz: 'Kolano spuchło, blokuje się, ucieka albo boli po skręceniu.', e: [
    ['Uspokój', '1-2 tygodnie', [['krzeslo', '4 x 40 s'], ['muszla', '2 x 15'], ['noga1', '3 x 10'], ['roludo', '90 s']], 'Zejście po schodach z bólem najwyżej 2 na 10.'],
    ['Wzmocnij', '4-6 tygodni', [['wykroktyl', '3 x 10'], ['wejscie', '3 x 10'], ['potwor', '3 x 12'], ['nordictyl', '2 x 6']], '10 siadań na krześle jedną nogą na każdą stronę.'],
    ['Wróć na zbiegi', '3-4 tygodnie', [['stopien', '3 x 8'], ['bulgar', '3 x 8'], ['lyzwiarz', '2 x 6']], '30 minut biegu z łagodnymi zbiegami bez bólu następnego dnia.']] },
  pasmo: { n: 'Bok kolana', o: 'Ból z boku kolana, który pojawia się po kilku kilometrach.', biegaj: 'Kończ bieg przed bólem. Krótszy krok i płaski teren.', lekarz: 'Ból nie mija w spoczynku albo po 6 tygodniach ćwiczeń nic się nie zmieniło.', e: [
    ['Uspokój', '1-2 tygodnie', [['nogabok', '2 x 12'], ['muszla', '2 x 15'], ['rolpos', '90 s']], 'Spacer 45 minut bez bólu.'],
    ['Wzmocnij', '4-6 tygodni', [['deskab', '3 x 20 s'], ['potwor', '3 x 12'], ['rdl1', '3 x 8'], ['stopien', '3 x 8']], '20 wolnych zejść ze stopnia bez bólu.'],
    ['Wróć do biegu', '3-4 tygodnie', [['bulgar', '3 x 8'], ['lyzwiarz', '3 x 6'], ['przeplat', '2 x 20 s']], 'Wracasz do zwykłego dystansu, dokładając po 10 minut.']] },
  achilles: { n: 'Ścięgno Achillesa', o: 'Poranna sztywność i ból nad piętą.', biegaj: 'Spokojny bieg po płaskim, jeśli ból zostaje do 3 na 10. Bez podbiegów i sprintów.', lekarz: 'Nagłe uderzenie w łydkę i brak siły do wspięcia na palce. Podejrzenie zerwania, jedź od razu.', e: [
    ['Uspokój', '1-2 tygodnie', [['lydkiz', '5 x 40 s'], ['lydki', '3 x 12, na dwóch nogach']], 'Trzymanie na palcach nie boli.'],
    ['Wzmocnij', '8-12 tygodni', [['lydka1', '3 x 12'], ['lydkis', '3 x 12'], ['rowno', '3 x 40 s']], '25 wspięć na jednej nodze, tyle samo na obu.'],
    ['Wróć do skoków', '4 tygodnie', [['pogo', '3 x 20'], ['lydka1', '3 x 12 z hantlem'], ['skok', '3 x 4']], 'Podskoki na jednej nodze bez bólu rano.']] },
  rozciegno: { n: 'Podeszwa stopy', o: 'Kłucie pod piętą przy pierwszych krokach po wstaniu.', biegaj: 'Krócej i po miękkim. W domu chodź w butach z amortyzacją.', lekarz: 'Ból w nocy, drętwienie stopy albo bolesny punkt na kości po zwiększeniu kilometrów.', e: [
    ['Uspokój', '2 tygodnie', [['stopaball', '2 x 60 s'], ['lydkas', '2 x 45 s'], ['lydkiz', '4 x 30 s']], 'Pierwsze kroki rano bolą wyraźnie mniej.'],
    ['Wzmocnij', '8-12 tygodni, co drugi dzień', [['lydka1', '3 x 12, zwinięty ręcznik pod palcami'], ['rowno', '3 x 40 s'], ['piszczel', '3 x 20']], '20 wspięć na jednej nodze bez bólu.'],
    ['Wróć do biegu', '4 tygodnie', [['pogo', '2 x 15'], ['lydka1', '3 x 12']], 'Trzy biegi w tygodniu bez porannego kłucia.']] },
  kostka: { n: 'Skręcona kostka', o: 'Po podwinięciu stopy na kamieniu albo dołku.', biegaj: 'Bieg po płaskim, gdy skaczesz na tej nodze 10 razy bez bólu.', lekarz: 'Nie możesz zrobić 4 kroków albo boli dotyk kości kostki. Potrzebne zdjęcie.', e: [
    ['Uspokój', 'pierwszy tydzień', [['piszczel', '2 x 15'], ['lydkas', '2 x 30 s'], ['rowno', '3 x 20 s, przy ścianie']], 'Chodzisz bez utykania.'],
    ['Wzmocnij', '3-4 tygodnie', [['lydka1', '3 x 10'], ['rowno', '3 x 40 s'], ['potwor', '3 x 12'], ['balpilka', '3 x 20']], 'Stoisz 30 sekund na jednej nodze z zamkniętymi oczami.'],
    ['Wróć w teren', '4 tygodnie', [['lyzwiarz', '3 x 8'], ['pogo', '3 x 20'], ['przeplat', '2 x 20 s']], 'Bieg po nierównym bez niepewności.']] },
  tyluda: { n: 'Tył uda', o: 'Naciągnięcie przy szybkim biegu lub sięganiu.', biegaj: 'Trucht wraca, gdy marsz nie boli. Szybkie odcinki na samym końcu.', lekarz: 'Duży siniak, wyczuwalna przerwa w mięśniu albo ból przy samym pośladku.', e: [
    ['Uspokój', 'pierwszy tydzień', [['noga1', '3 x 8, na dwóch nogach'], ['wymachy', '1 x 10, mały zakres']], 'Chodzisz normalnym krokiem.'],
    ['Wzmocnij', '3-5 tygodni', [['slizg', '3 x 6'], ['rdl1', '3 x 8'], ['noga1', '3 x 10']], 'Skłon na jednej nodze taki sam po obu stronach.'],
    ['Wróć do szybkości', '3-4 tygodnie', [['nordic', '3 x 4'], ['skipa', '3 x 20 s'], ['swing', '4 x 12']], 'Przyspieszenia do 90 procent bez ciągnięcia.']] },
  lydka: { n: 'Łydka', o: 'Nagłe ukłucie albo narastające spięcie łydki w biegu.', biegaj: 'Marsz, potem marsz z truchtem. Pełny bieg po 20 wspięciach na jednej nodze.', lekarz: 'Łydka spuchła, jest ciepła i boli w spoczynku. To może być zakrzep, jedź od razu.', e: [
    ['Uspokój', 'pierwszy tydzień', [['lydkiz', '4 x 30 s'], ['piszczel', '2 x 15']], 'Wspięcie na dwóch nogach nie boli.'],
    ['Wzmocnij', '3-5 tygodni', [['lydka1', '3 x 10'], ['lydkis', '3 x 12'], ['pies', '2 x 40 s']], '20 wspięć na jednej nodze.'],
    ['Wróć do biegu', '2-3 tygodnie', [['pogo', '3 x 20'], ['skipa', '3 x 20 s'], ['lydka1', '3 x 12']], 'Podbieg bez spięcia.']] },
  pachwina: { n: 'Pachwina', o: 'Ból po wewnętrznej stronie uda przy skręcie i kroku w bok.', biegaj: 'Po prostej i spokojnie. Skręty i śliski teren później.', lekarz: 'Ból w biodrze w nocy, przeskakiwanie z blokowaniem albo guzek w pachwinie.', e: [
    ['Uspokój', '1-2 tygodnie', [['noga1', '3 x 10, piłka między kolanami'], ['motylek', '2 x 40 s, lekko']], 'Ściskanie piłki kolanami boli najwyżej 2 na 10.'],
    ['Wzmocnij', '4-6 tygodni', [['kopen', '2 x 15 s, na kolanie'], ['kozak', '3 x 5'], ['deskab', '2 x 20 s']], 'Deska z nogą na ławce 20 sekund na stronę.'],
    ['Wróć do skrętów', '3 tygodnie', [['kopen', '3 x 20 s'], ['lyzwiarz', '3 x 8'], ['przeplat', '3 x 20 s']], 'Zmiana kierunku w biegu bez bólu.']] },
  bark: { n: 'Bark', o: 'Ból przy sięganiu nad głowę i leżeniu na boku.', biegaj: 'Bieganie bez ograniczeń. Kraul wraca na końcu.', lekarz: 'Nie możesz unieść ręki po urazie albo bark wyraźnie zmienił kształt.', e: [
    ['Uspokój', '1-2 tygodnie', [['aniol', '2 x 10'], ['nitka', '2 x 6'], ['wioslo', '3 x 12, lekko']], 'Śpisz na tym boku bez bólu.'],
    ['Wzmocnij', '4-6 tygodni', [['twarz', '3 x 12'], ['ygrek', '3 x 8'], ['pompkik', '3 x 10']], '15 pompek bez bólu.'],
    ['Wróć nad głowę', '4 tygodnie', [['kelner', '3 x 30 s'], ['nadglowe2', '3 x 10'], ['brprosto', '3 x 12']], 'Wyciskanie nad głowę równe po obu stronach.']] },
  szyja: { n: 'Szyja i kark', o: 'Sztywny kark po służbie, aucie albo komputerze.', biegaj: 'Bez ograniczeń.', lekarz: 'Ból po upadku, promieniowanie z osłabieniem ręki, silny nagły ból głowy.', e: [
    ['Uspokój', 'kilka dni', [['aniol', '2 x 8'], ['ksiazka', '2 x 6'], ['walek', '60 s']], 'Obracasz głowę równo w obie strony.'],
    ['Wzmocnij', '3-4 tygodnie', [['ygrek', '3 x 8'], ['odwrotne', '3 x 12'], ['twarz', '3 x 12'], ['farmer', '3 x 40 s']], 'Tydzień pracy bez sztywności.']] },
};
// Umiejętności: kroki odhacza się po kolei, wynik zapisuje się w historii
const NAUKA = {
  zonglerka: { n: 'Żonglerka trzema piłkami', o: 'Po 10 minut dziennie, najlepiej nad łóżkiem, wtedy piłki nie uciekają.', potrzeba: '3 jednakowe piłki, mogą być tenisowe', s: 'złapań z rzędu', k: [['Jedna piłka', 'zong1', 'Rzuć 20 razy z ręki do ręki, zawsze na wysokość oczu.', 20], ['Dwie piłki', 'zong2', 'Rzuć i złap obie 15 razy z rzędu, raz zaczynając prawą, raz lewą.', 15], ['Trzy rzuty', 'zong3', 'Trzy piłki, trzy rzuty, trzy złapania. Dziesięć udanych prób.', 3], ['Sześć złapań', 'zong3', 'Każda piłka leci dwa razy.', 6], ['Dwadzieścia złapań', 'zong3', 'Rzucaj wyżej, jeśli się spieszysz.', 20], ['Minuta bez przerwy', 'zong3', 'Około 100 złapań. Od tego miejsca umiesz żonglować.', 100]] },
  rece: { n: 'Stanie na rękach', o: 'Trzy razy w tygodniu po 10-15 minut, na świeżych barkach. Zwykle zajmuje kilka miesięcy.', potrzeba: 'Ściana i miękkie podłoże', s: 'sekund', k: [['Nadgarstki i łódka', 'lodka', 'Rozgrzej nadgarstki i utrzymaj łódkę 30 sekund.', 30], ['Biodra w górze', 'pompkib', 'Zrób 10 pompek z biodrami w górze.', 10], ['Kruk', 'kruk', 'Utrzymaj kruka 15 sekund.', 15], ['Nogi na ścianie', 'stanieL', 'Trzymaj ciało w kształcie litery L 40 sekund.', 40], ['Brzuchem do ściany', 'stanies', 'Utrzymaj prostą linię 45 sekund.', 45], ['Wyjście bokiem', 'wybicie', 'Pięć razy zejdź bezpiecznie bokiem, jak w niskiej gwieździe.', 5], ['Odrywanie stóp', 'stanies', 'Oderwij obie stopy od ściany na 5 sekund.', 5], ['Bez ściany', 'stanie', 'Utrzymaj 10 sekund na środku pokoju.', 10]] },
  podc: { n: 'Dziesięć podciągnięć', o: 'Dwa razy w tygodniu. Zacznij dopiero, gdy łokcie są spokojne.', potrzeba: 'Drążek', s: 'powtórzeń', k: [['Zwis', 'zwis', 'Wiś 45 sekund.', 45], ['Niski drążek', 'podciag', 'Zrób 12 powtórzeń pod niskim drążkiem.', 12], ['Samo opuszczanie', 'podciaganie', 'Pięć opuszczeń, każde po 5 sekund.', 5], ['Trzy z rzędu', 'podciaganie', 'Pełny zakres, bez szarpania.', 3], ['Sześć z rzędu', 'podciaganie', 'Ćwicz kilka krótkich serii z zapasem.', 6], ['Dziesięć z rzędu', 'podciaganie', 'Sprawdzaj najwyżej raz na dwa tygodnie.', 10]] },
  przys: { n: 'Głęboki przysiad', o: 'Codziennie po 2-3 minuty. Dobry nawyk na sztywne biodra.', potrzeba: 'Nic', s: 'sekund', k: [['Z podporą', 'glebokip', 'Siedź nisko 60 sekund, trzymając się słupka.', 60], ['Pięty na książce', 'glebokip', 'Siedź 60 sekund bez trzymania.', 60], ['Pięty na ziemi', 'glebokip', 'Siedź 30 sekund bez podpory.', 30], ['Dwie minuty', 'glebokip', 'Siedź 2 minuty i oddychaj swobodnie.', 120]] },
  sklonp: { n: 'Dłonie do podłogi', o: 'Cztery razy w tygodniu po 8 minut, zawsze na rozgrzanych nogach.', potrzeba: 'Pasek lub ręcznik', s: 'sekund', k: [['Pasek', 'tyludas', 'Prosta noga pionowo w górze przez 60 sekund.', 60], ['Pies', 'pies', 'Obie pięty blisko podłogi przez 40 sekund.', 40], ['Palce do ziemi', 'sklonst', 'Dotknij podłogi palcami i zostań 20 sekund.', 20], ['Całe dłonie', 'sklonst', 'Połóż dłonie płasko na 20 sekund.', 20]] },
  jedna: { n: 'Przysiad na jednej nodze', o: 'Dwa razy w tygodniu, przed ciężką siłą. Przy bólu kolana przerwij.', potrzeba: 'Krzesło', s: 'powtórzeń', k: [['Krzesło', 'nakrzeslo', 'Usiądź i wstań 8 razy na każdej nodze.', 8], ['Niższe siedzenie', 'nakrzeslo', 'To samo na stopniu o wysokości 30 cm, 6 razy.', 6], ['Z podporą', 'pistolet', 'Trzymaj się framugi i zejdź do samego dołu 5 razy.', 5], ['Samodzielnie', 'pistolet', 'Trzy powtórzenia na każdą nogę.', 3]] },
};
// Krótkie zestawy i pełne treningi z nowych ćwiczeń
Object.assign(T, {
  rozruch: { n: 'Rozruch poranny', r: 'mob', min: 8, f: 'laka', po: 'Osiem minut przed kawą.', cw: ['kociz', 'swiat', 'h9090', 'glebokip', 'robakch'], s: 1 },
  posluzbie: { n: 'Po nocnej służbie', r: 'mob', min: 15, f: 'laka', po: 'Spokojny ruch przed odespaniem.', cw: ['dziecko', 'ksiazka', 'czworkar', 'sfinks', 'wykrokk'], s: 1 },
  wycinka: { n: 'Po wycince drzew', r: 'mob', min: 18, f: 'las', po: 'Przedramiona, plecy i biodra po pile.', cw: ['przedramie', 'kociz', 'walek', 'czworkar', 'zwis', 'nitka'], s: 1 },
  rozciag: { n: 'Rozciąganie całego ciała', r: 'mob', min: 25, f: 'laka', po: 'Wieczorem, przy spokojnej muzyce.', cw: ['pies', 'wykrokk', 'tyludas', 'czworkar', 'motylek', 'przoduda', 'ksiazka', 'dziecko'], s: 1 },
  rolowanie: { n: 'Wałek i piłka', r: 'mob', min: 12, f: 'laka', po: 'Dzień po długim biegu.', cw: ['rollydka', 'roludo', 'rolpos', 'walek', 'stopaball'], s: 1 },
  biodra: { n: 'Ruchome biodra', r: 'mob', min: 20, f: 'laka', po: 'Dla Twojego najsztywniejszego miejsca.', cw: ['h9090', 'kozak', 'kanapa', 'swiat', 'glebokip', 'motylek'], s: 2 },
  stopy: { n: 'Stopy i kostki', r: 'mob', min: 15, f: 'park', po: 'Pewny krok na kamieniach.', cw: ['stopaball', 'rowno', 'piszczel', 'lydka1', 'balpilka'], s: 2 },
  ultra: { n: 'Siła biegacza górskiego', r: 'sila', min: 45, f: 'szczyt', po: 'Uda na zbiegi, łydki na podejścia i tułów na resztę.', cw: ['bulgar', 'stopien', 'rdl1', 'lydka1', 'piszczel', 'deskab'] },
  zbieg: { n: 'Nogi na zbiegi', r: 'sila', min: 30, f: 'szczyt', po: 'Wolne schodzenie i lądowanie. Nie rób w ostatnim tygodniu przed startem.', cw: ['stopien', 'nordictyl', 'krzeslo', 'lyzwiarz', 'piszczel'] },
  rowers: { n: 'Siła do roweru', r: 'sila', min: 35, f: 'szosa', po: 'Nogi, plecy i kark dla kolarza.', cw: ['wejscie', 'noga1', 'wioslohn', 'deskan', 'ygrek', 'kanapa'] },
  plywak: { n: 'Trening pływaka na lądzie', r: 'sila', min: 30, f: 'kettle2', po: 'Gdy basen jest za daleko.', cw: ['brprosto', 'twarz', 'ygrek', 'lodka', 'trihant', 'aniol'] },
  tulow: { n: 'Mocny tułów', r: 'sila', min: 15, f: 'laka', po: 'Kwadrans dla pleców i brzucha.', cw: ['robakm', 'piesek', 'deskab', 'lodka'], s: 2 },
  gumybarki: { n: 'Gumy: barki i góra pleców', r: 'mob', min: 12, f: 'laka', po: 'Po aucie, biurku albo pompkach.', cw: ['gprzen', 'grozc', 'gluc', 'grot', 'gtwar'], s: 2 },
  gumybiodra: { n: 'Gumy: biodra biegacza', r: 'mob', min: 15, f: 'las', po: 'Przed biegiem zrób jedną serię, w zwykły dzień dwie.', cw: ['gmost', 'gkol', 'gtyl', 'potwor', 'gmar'], s: 2 },
  gumystopy: { n: 'Gumy: stopy i kostki', r: 'mob', min: 10, f: 'park', po: 'Pewniejszy krok i luźniejsza kostka na podejściach.', cw: ['gstop', 'gkost', 'stopaball', 'rowno'], s: 2 },
  gumycale: { n: 'Gumy: całe ciało', r: 'sila', min: 25, f: 'kettle2', po: 'Guma mieści się w kieszeni, więc zrobisz to także na służbie.', cw: ['gprzys', 'gwios', 'gmart', 'gnad', 'gpal'], s: 3 },
  gumytulow: { n: 'Gumy: brzuch i tułów', r: 'sila', min: 18, f: 'laka', po: 'Mocna praca brzucha bez brzuszków.', cw: ['gpal', 'grob', 'gdrw', 'gmar'], s: 3 },
  gumyzabawa: { n: 'Gumy: coś nowego', r: 'sila', min: 20, f: 'liny', po: 'Łucznik, drwal i kraul na sucho. Ruchy, których na co dzień nie robisz.', cw: ['gluc', 'gdrw', 'gkra', 'gprzen', 'gmar', 'potwor'], s: 2 },
  gumyplecy: { n: 'Gumy: lekko dla pleców', r: 'mob', min: 14, f: 'laka', po: 'Na dzień, w którym dół pleców jest sztywny.', cw: ['kociz', 'gmost', 'grob', 'gwios', 'gpal'], s: 2 },
  kettlestart: { n: 'Kettlebell: podstawy', r: 'sila', min: 25, f: 'kettle2', po: 'Cztery ruchy, które warto umieć najpierw.', cw: ['ciagkb', 'goblet', 'wioslok', 'walizka'], s: 3 },
  kettleruch: { n: 'Kettlebell: siła i ruchomość', r: 'sila', min: 25, f: 'laka', po: 'Wolne ruchy w dużym zakresie, dobre dla bioder i barków.', cw: ['kkrag', 'kkoz', 'kwiat', 'kmost', 'kwst'], s: 2 },
  kettletulow: { n: 'Kettlebell: mocny tułów', r: 'sila', min: 20, f: 'kettle2', po: 'Trzymanie, marsz i przeciąganie.', cw: ['kmar', 'kprze', 'walizka', 'kosem'], s: 3 },
  kettlemoc: { n: 'Kettlebell: moc z bioder', r: 'sila', min: 25, f: 'liny', po: 'Szybsze ruchy. Wybierz je, gdy plecy i łokcie są spokojne.', cw: ['ciagkb', 'swing', 'kzar', 'kwyc', 'goblet'], s: 3 },
  kettle: { n: 'Kettlebell w domu', r: 'sila', min: 30, f: 'kettle2', po: 'Jeden ciężar, całe ciało.', cw: ['ciagkb', 'goblet', 'wioslok', 'swing', 'kelner', 'walizka'] },
  zwierzeta: { n: 'Zwierzęcy tor', r: 'sila', min: 20, f: 'park', po: 'Niedźwiedź, krab i gąsienica. Można z dziećmi.', cw: ['niedzwiedz', 'krab', 'robakch', 'lyzwiarz', 'padnij'] },
  gora: { n: 'Górna połowa ciała', r: 'sila', min: 40, f: 'pompki', mono: 1, po: 'Klatka, plecy, barki i ręce.', cw: ['wycishl', 'wioslohn', 'nadglowe2', 'odwrotne', 'trihant', 'lokiecizo'] },
  moc: { n: 'Skoki i rzuty', r: 'sila', min: 25, f: 'liny', po: 'Krótko i świeżo. Po czterdziestce warto podtrzymywać szybkość.', cw: ['pogo', 'skok', 'slam', 'lyzwiarz'] },
  naukarece: { n: 'Nauka stania na rękach', r: 'sila', min: 15, f: 'kettle2', po: 'Na świeżych barkach, przed innym treningiem.', cw: ['nadgarstki', 'lodka', 'kruk', 'stanieL', 'stanies'], s: 2 },
  naukazong: { n: 'Dziesięć minut żonglerki', r: 'mob', min: 10, f: 'laka', po: 'Głowa odpoczywa, ręce się uczą.', cw: ['zong1', 'zong2', 'zong3'] },
  podbiegi: { n: 'Podbiegi', r: 'mocny', min: 50, f: 'szczyt', po: 'Siła biegu bez mocnego uderzania o ziemię.', et: [['Spokojny bieg', 15, 2, 'tętno 120-140'], ['8 razy: minuta pod górę, dwie w dół', 24, 4, 'mocno, równym krokiem'], ['Trucht', 11, 1]] },
  ergo: { n: 'Ergometr', r: 'baza', min: 30, f: 'liny', po: 'Nogi, plecy i oddech na służbie.', et: [['Lekko', 5, 1], ['Równo, 20-22 pociągnięcia na minutę', 20, 2, 'tętno 120-140'], ['Lekko', 5, 1]] },
  fartlek: { n: 'Bieg z zabawą tempem', r: 'mocny', min: 45, f: 'las', po: 'Szybciej do drzewa, wolniej do zakrętu.', et: [['Spokojny bieg', 12, 2], ['Zmiany tempa według terenu', 23, 3, 'szybsze odcinki po 30-90 s'], ['Trucht', 10, 1]] },
  ciagly: { n: 'Bieg w równym tempie', r: 'mocny', min: 50, f: 'park', po: 'Tempo, które utrzymasz przez godzinę zawodów.', et: [['Rozgrzewka', 15, 1], ['Równe, żwawe tempo', 20, 3, 'tętno 150-160'], ['Trucht', 15, 1]] },
});
// Trening grupowy u kolegi: wpisuje się go jednym dotknięciem w danym dniu
const ET_GR = (co, sila) => [['Rozgrzewka z grupą', 10, 1, 'do tego Twoje 5 minut na biodra i plecy'], ['Część główna', 50, sila ? 3 : 4, co], ['Schłodzenie', 10, 1, 'marsz i rozciąganie bioder']];
Object.assign(T, {
  grcross: { n: 'Cross z grupą', r: 'mocny', min: 70, f: 'liny', ik: 'serce', wer: 1, po: 'Poniedziałkowy cross u kolegi. Zacznij na 80%, przyspiesz dopiero w drugiej połowie.', et: ET_GR('ćwiczenia według prowadzącego, pierwsza runda spokojnie') },
  grsila: { n: 'Siła z grupą', r: 'sila', min: 70, f: 'kettle2', ik: 'sila', wer: 1, po: 'Trening siłowy u kolegi. Zostaw 2 powtórzenia zapasu w każdej serii, a przy uginaniu rąk pilnuj łokcia.', et: ET_GR('ciężary według prowadzącego, plecy proste przy podnoszeniu z ziemi', 1) },
  grmocny: { n: 'Mocny crossfit z grupą', r: 'mocny', min: 70, f: 'liny', ik: 'serce', wer: 1, po: 'Piątkowy, najmocniejszy trening tygodnia. Gdy technika zaczyna się psuć, zmniejsz ciężar, a tempo zostaw.', et: ET_GR('bardzo intensywnie, przerwy według prowadzącego') },
});
// Domowe odpowiedniki, gdy nie ma czasu jechać. cwl = ćwiczenia pokazywane ze zdjęciami na ekranie treningu.
const RUNDA_D = '10 przysiadów z kettlem, 8 pompek, 8 przyciągnięć kettla na rękę, 30 s kolano do klatki; gdy zostanie czas, zacznij od nowa';
const BLOK_D = 'zmiana co minutę, 40 s pracy i 20 s przerwy: padnij i powstań, przysiad z kettlem, kolano do klatki, skok łyżwiarza; całość 2 razy';
Object.assign(T, {
  domcross: { n: 'Cross w domu', r: 'mocny', min: 40, f: 'kettle2', ik: 'serce', po: 'Domowa wersja crossu. Pięć rund po 4 minuty, pierwszą zrób spokojnie, a w każdej następnej staraj się powtórzyć ten sam wynik.', cwl: ['goblet', 'pompki', 'wioslok', 'wspinacz'], et: [['Rozgrzewka', 7, 1, 'marsz w miejscu, krążenia ramion, wymachy nóg, 10 przysiadów bez ciężaru'], ...[1, 2, 3, 4, 5].flatMap((n) => [[`Runda ${n}`, 4, 4, RUNDA_D], ['Przerwa', 1, 1, 'chodź i oddychaj nosem']]), ['Schłodzenie', 8, 1, 'marsz, potem rozciąganie bioder i ud']] },
  domsila: { ...T.siladom, n: 'Siła w domu', wer: 1 },
  dommocny: { n: 'Mocne interwały w domu', r: 'mocny', min: 45, f: 'liny', ik: 'serce', po: 'Domowa wersja mocnego crossfitu: dwa bloki ćwiczeń, a między nimi sprinty na trenażerze. Gdy dół pleców się odzywa, pomiń padnij i powstań.', cwl: ['padnij', 'goblet', 'wspinacz', 'lyzwiarz'], et: [['Rozgrzewka', 8, 1, 'lekko na trenażerze 5 min, potem wymachy nóg i 10 przysiadów'], ['Blok 1: ćwiczenia', 8, 4, BLOK_D], ['Przerwa', 2, 1, 'woda i spokojny marsz'], ['Blok 2: trenażer', 8, 4, '8 razy 30 s mocno i 30 s bardzo lekko'], ['Przerwa', 2, 1, 'woda i spokojny marsz'], ['Blok 3: ćwiczenia', 8, 4, BLOK_D], ['Schłodzenie', 9, 1, 'marsz, potem rozciąganie bioder i ud']] },
});


// ---------- KALENDARZ: plan dzień po dniu i prawdziwe treningi z zegarka ----------
const DN = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd']; const DNP = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];
const MSC = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']; const MSCM = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const dd = (iso, n) => new Date(Date.parse(iso) + n * DOBA).toISOString().slice(0, 10); const dt = (iso) => new Date(iso); const nrD = (iso) => (dt(iso).getUTCDay() + 6) % 7; const ponD = (iso) => dd(iso, -nrD(iso));
const dataS = (iso) => `${dt(iso).getUTCDate()} ${MSC[dt(iso).getUTCMonth()]}`; const czasS = (m) => { const h = Math.floor(m / 60); const r = Math.round(m % 60); return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`; };
const zakres = (p) => { const k = dd(p, 6); return dt(p).getUTCMonth() === dt(k).getUTCMonth() ? `${dt(p).getUTCDate()}-${dataS(k)}` : `${dataS(p)} - ${dataS(k)}`; };

// HIIT: 8 rund po 20 s mocno i 10 s lekko; czasy etapów są w minutach. HIIT_ETL to skrócona lista do czytania
const HIIT_RUND = 8; const SEK = 1 / 60;
const HIIT_ET = [['Rozgrzewka', 12, 2, 'od lekko do żwawo, pod koniec 3 krótkie przyspieszenia'], ...[...Array(HIIT_RUND)].flatMap((_, n) => [[`Runda ${n + 1} z ${HIIT_RUND}: mocno`, 20 * SEK, 4, 'najmocniej, jak umiesz w dobrej technice'], [`Runda ${n + 1} z ${HIIT_RUND}: lekko`, 10 * SEK, 1, 'kręć dalej, oddychaj']]), ['Schłodzenie', 14, 1, 'bardzo lekko, na koniec wolny oddech']];
const HIIT_ETL = [HIIT_ET[0], [`${HIIT_RUND} razy: 20 s mocno, 10 s lekko`, 4, 4, 'zegar sam prowadzi rundy; z czasem dojdź do 10, potem 12'], HIIT_ET.at(-1)];
CW.szyja = { nazwa: 'Szyja: nacisk dłonią', part: ['pl'], sp: 'bez sprzętu', ob: 'szyja', dawka: '2 serie po 40 sekund', opis: 'Mocna szyja trzyma głowę prosto przy komputerze i w hełmie. Głowa się nie rusza, pracuje samo napięcie.', jak: ["Usiądź prosto na krześle, barki opuść, brodę lekko cofnij.", "Połóż dłoń na czole. Naciskaj czołem na dłoń, a dłonią nie pozwól głowie się ruszyć. Użyj około jednej trzeciej siły i trzymaj 10 sekund.", "Przenieś dłoń na tył głowy i naciskaj do tyłu przez 10 sekund.", "Połóż prawą dłoń nad prawym uchem i naciskaj w bok przez 10 sekund.", "Zrób to samo lewą dłonią po lewej stronie.", "Siłę dodawaj i odpuszczaj powoli. Cały czas oddychaj."], cz: 'Napięcie z tej strony szyi, na którą naciskasz. Głowa stoi w miejscu.', nie: ['nie rób mostków na głowie', 'nie ruszaj głową, gdy naciskasz', 'nie ćwicz, gdy ból schodzi do ręki albo kręci Ci się w głowie'], lz: 'Nacisk jednym palcem', tr: 'Nacisk do połowy siły', tg: ['k'] };

Object.assign(T, {
  silaB: { n: 'Siła B', r: 'sila', min: 60, f: 'kettle2', po: 'Całe ciało, inne ruchy niż w Sile A: wykrok, wyciskanie, podciąganie, barki, łydki, ramiona i chód z ciężarem.', cw: ['wykrok', 'podciag', 'wycisk', 'sklon', 'wznosybok', 'twarz', 'lydkis', 'mlotek', 'farmer'] },
  umiark: { n: 'Cardio 35 minut żwawo', r: 'mocny', min: 50, f: 'park', po: 'Jedno równe, żwawe tempo. Ciężej niż spokojny bieg, ale daleko od sprintu. Bieg, airbike albo ergometr, wybierz to, co dziś nie boli.', et: [['Rozgrzewka', 8, 1, 'trucht, krążenia bioder i ramion'], ['Żwawo i równo', 35, 3, 'tętno 141-160, mówisz tylko krótkimi zdaniami'], ['Schłodzenie', 7, 1, 'marsz, na koniec wolny oddech']] },
  trenumiark: { n: 'Trenażer 35 minut żwawo', r: 'mocny', min: 50, f: 'szosa', po: 'Jedno równe, żwawe tempo na trenażerze. Dobre na smog, mróz i zmęczone łydki.', et: [['Rozgrzewka', 8, 1, 'lekkie przełożenie'], ['Żwawo i równo', 35, 3, 'tętno 141-160, mówisz tylko krótkimi zdaniami'], ['Schłodzenie', 7, 1, 'bardzo lekko, na koniec wolny oddech']] },
  hiitair: { n: 'HIIT na airbike', r: 'mocny', min: 30, f: 'rower', ik: 'serce', po: '8 rund: 20 sekund bardzo mocno, 10 sekund lekko. Tętno ma dojść blisko maksimum.', etl: HIIT_ETL, et: HIIT_ET },
  trenhiit: { n: 'HIIT na trenażerze', r: 'mocny', min: 30, f: 'szosa', po: '8 rund: 20 sekund bardzo mocno, 10 sekund lekko. Tętno ma dojść blisko maksimum.', etl: HIIT_ETL, et: HIIT_ET },
  rece: { n: 'Ręce, łydki i szyja', r: 'sila', min: 30, f: 'kettle2', po: 'Małe mięśnie, na które w dużych treningach brakuje czasu. Ciężary lekkie, ruch powolny. Zrób to po cardio, wtedy rozgrzewki nie powtarzaj.', cw: ['mlotekw', 'trihant', 'dipy', 'lydka1', 'piszczel', 'szyja'], s: 2 },
  hyrox: { n: 'HYROX w pracy', r: 'mocny', min: 65, f: 'liny', po: 'Pół symulacji zawodów: 8 stacji jak na HYROX, ze sprzętem z pracy. Po każdej stacji 500 m biegu. Tempo równe, takie, żebyś mógł je utrzymać do końca.', et: [['Rozgrzewka', 10, 1, 'trucht 5 min, potem wymachy nóg, krążenia ramion i 10 przysiadów bez ciężaru'], ['Stacja 1: ściąganie liny', 3, 4, 'Zamiast nart. 50 razy na bramie prostymi rękami, lekko, z pracą bioder'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 2: przysiad na suwnicy', 3, 4, 'Zamiast pchania sań. 20 razy, lekki ciężar, szybko w górę'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 3: przyciąganie linki', 3, 4, 'Zamiast ciągnięcia sań. 25 razy do brzucha na stojąco, plecy proste'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 4: padnij, powstań', 3, 4, 'Zamiast burpees ze skokiem. 15 razy, bez skoku w dal: wstań i zrób 2 kroki wykroku'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 5: airbike', 3, 4, 'Zamiast wioślarza. Mocno, ale równo, ręce pracują razem z nogami'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 6: spacer farmera', 3, 3, '4 razy po 50 m, hantle po 16 do 20 kg, barki nisko'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 7: wykrok z hantlami', 3, 4, 'Zamiast worka. 30 kroków, hantle po 8 do 10 kg, kolano nad stopą'], ['Bieg 500 m', 3, 3, 'bieżnia 1%, tempo jak na 10 km; gdy łydka marudzi, airbike 2 min'], ['Stacja 8: przysiad z wypchnięciem', 3, 4, 'Zamiast wall balls. 30 razy, jeden hantel 8 do 10 kg oburącz przy klatce, w górze wypchnij nad głowę'], ['Schłodzenie', 9, 1, 'marsz 5 min, potem łydki, uda i klatka przy ścianie'], ] },
  hyroxkr: { n: 'HYROX krótko', r: 'mocny', min: 25, f: 'liny', po: 'Gdy mało czasu albo po krótkiej sile. 3 rundy, w każdej bieg i 3 stacje.', et: [['Rozgrzewka', 5, 1, 'trucht i krążenia ramion'], ['Runda 1', 6, 4, 'bieg 400 m, 20 razy ściąganie liny, 10 przysiadów z wypchnięciem hantla, 40 m spaceru farmera'], ['Runda 2', 6, 4, 'bieg 400 m, 20 razy ściąganie liny, 10 przysiadów z wypchnięciem hantla, 40 m spaceru farmera'], ['Runda 3', 6, 4, 'bieg 400 m, 20 razy ściąganie liny, 10 przysiadów z wypchnięciem hantla, 40 m spaceru farmera'], ['Schłodzenie', 2, 1, 'marsz i spokojny oddech'], ] },
  fbw: { n: 'FBW w pracy', r: 'sila', min: 50, f: 'kettle2', po: 'Całe ciało, inne ćwiczenia niż w Sile A i B: hantle, wyciąg i ławka. Lżej niż Siła, więcej ruchu.', cw: ['wykrokh', 'wioslohn', 'pompki', 'wejscie', 'nadglowe2', 'brprosto', 'farmer', 'robakm'] },
  przysp: { n: 'Bieg z przebieżkami', r: 'baza', min: 50, f: 'park', po: 'Spokojny bieg i sześć krótkich, żywych odcinków.', et: [['Spokojny bieg', 35, 2, 'tętno 120-140'], ['6 razy: 20 s żywo, 60 s truchtu', 8, 4, 'luźno, to nie sprint'], ['Bardzo wolno', 7, 1, 'tętno poniżej 120']] },
  trenspok: { n: 'Trenażer spokojnie', r: 'baza', min: 60, f: 'szosa', po: 'Długie, równe kręcenie. Dobre na smog i mróz.', et: [['Rozgrzewka', 10, 1, 'lekkie przełożenie'], ['Równo, możesz rozmawiać', 45, 2, 'tętno 115-135'], ['Lekko', 5, 1]] },
  trenlekko: { n: 'Trenażer lekko', r: 'baza', min: 30, f: 'szosa', po: 'Rozruszanie nóg, bez zmęczenia.', et: [['Bardzo lekko', 5, 1], ['Lekko, szybkie kręcenie', 20, 1, 'tętno poniżej 120'], ['Bardzo lekko', 5, 1]] },
  marsz: { n: 'Marsz pod górę na bieżni', r: 'baza', min: 40, f: 'szczyt', po: 'Podejścia bez wychodzenia z jednostki.', et: [['Płasko', 5, 1], ['Marsz pod górę', 30, 3, 'nachylenie 8-12%, tętno 120-140'], ['Płasko', 5, 1]] },
  spacer: { n: 'Spacer', r: 'mob', min: 45, f: 'laka', po: 'Lekki dzień, tempo spokojnego marszu.', et: [['Spokojny marsz na dworze', 45, 1]] },
  gumy: { n: 'Gumy i mobilność', r: 'mob', min: 20, f: 'laka', po: 'Wersja na trudną służbę.', cw: ['potwor', 'muszla', 'piesek', 'nitka', 'aniol', 'wykrokk'], s: 1 },
  basen: { n: 'Basen', r: 'baza', min: 30, po: 'Spokojne pływanie, gdy masz okazję.', et: [['Rozpływanie', 5, 1], ['Spokojnie, przerwa co 100 m', 20, 2], ['Luźno', 5, 1]] },
});
Object.values(T).forEach((t) => { if (t.et) { t.et.forEach((e) => { const m = e[0].match(/^(.*), (tętno.*)$/); if (m) { e[0] = m[1]; e[3] = m[2]; } }); } });
T.teren.et[1][3] = 'tętno 120-145'; T.trenmocno.et.forEach((e) => { if (e[2] > 3) { e[3] = 'tętno 155-168'; } });

// Wersja treningu o innej długości lub liczbie serii, np. teren 90 minut
function w(id, min, o = {}) {
  const b = T[id]; if (b.min === min && !Object.keys(o).length) { return id; }
  const k = `${id}_${min}${o.s || ''}${o.lzej ? 'l' : ''}`; if (T[k]) { return k; }
  const t = { ...b, ...o, min, wer: 1, baz: id };
  if (b.cw && b.r === 'mob') { t.cw = b.cw.slice(0, Math.max(2, Math.round((b.cw.length * min) / b.min))); }
  if (b.et) { const naj = b.et.reduce((a, e, n) => (e[1] > b.et[a][1] ? n : a), 0); const st = b.et.map((e) => [...e]); const brak = min - b.min; st[naj][1] += brak; if (st[naj][1] < 6) { const s = min / b.min; b.et.forEach((e, n) => { st[n][1] = Math.max(1, Math.round(e[1] * s)); }); st[naj][1] += min - st.reduce((x, e) => x + e[1], 0); } t.et = st; }
  T[k] = t; return k;
}
const air25 = w('airbike', 25); const g20 = 'gumy'; const m10 = w('mob', 10); const LZ = { s: 2 };
const PLAN = [
  [['silaA'], 'fbw', 'hyroxkr'], [['spacer', m10], 'basen', m10], [[w('teren', 70)], 'trenspok', w('bieg', 30)],
  [['silaB'], 'hyrox', g20], [['trenlekko'], 'spacer', m10], [['przysp'], w('trenspok', 45), w('siladom', 20, LZ)], [[w('silaA', 45, LZ)], w('bieg', 30), g20], [['spacer'], null, m10], [[w('teren', 80)], w('trenspok', 70), w('bieg', 30)], [['silaB'], 'marsz', g20],
  [['trenmocno'], w('trenspok', 45), w('trenlekko', 25)], [['bieg'], w('trenspok', 45), m10], [['silaA'], 'airbike', g20], [['spacer', m10], null, m10], [[w('teren', 90)], w('trenspok', 75), w('spacer', 30)],
  // Od 2.01.2027 stały układ 21 dni: w każdym tygodniu 2 razy siła, długi spokojny, żwawe 35 minut, HIIT i dzień regeneracji
  // Siła i HIIT wypadają na służbach co 3 dni, a HIIT zawsze co najmniej 2 dni po nogach
  [['silaB', air25], 'fbw', g20], [[w('teren', 75)], w('trenspok', 75), w('spacer', 45)],
  [['umiark', 'rece'], 'trenumiark', w('bieg', 30)], [['silaA', air25], 'fbw', g20], [['spacer', 'mob'], null, m10], [['trenhiit'], 'trenmocno', w('trenlekko', 25)], [['silaB', air25], 'hyrox', g20], [[w('bieg', 50)], 'trenspok', m10], [[w('teren', 85)], 'gory', w('trenspok', 60)],
  [['silaA', air25], 'fbw', g20], [['spacer', 'mob'], 'basen', m10], [[w('teren', 85)], w('trenspok', 80), w('bieg', 30)], [['hiitair'], 'hyroxkr', g20], [[w('bieg', 50)], w('trenspok', 50), m10], [['trenumiark', 'rece'], 'umiark', w('trenlekko', 25)], [['silaB', air25], 'hyrox', g20],
  [['spacer', 'mob'], null, m10], [['umiark', 'rece'], 'trenumiark', w('bieg', 30)], [['silaA', air25], 'fbw', g20], [[w('trenspok', 50)], w('bieg', 50), m10], [['trenhiit'], 'trenmocno', w('trenlekko', 25)],
];
// Po 28 dniach powtarzają się ostatnie 3 tygodnie: zgadzają się i służby, i dni tygodnia
const KAL = {}; const CYKL = 21; const KONIEC_PLANU = dd(DZIS > PLAN_OD ? DZIS : PLAN_OD, 27);
function zbudujKal(przes = 0) { Object.keys(KAL).forEach((k) => { delete KAL[k]; }); for (let n = 0, iso = dd(PLAN_OD, przes); iso <= KONIEC_PLANU; n += 1, iso = dd(iso, 1)) { const [p, z, k] = PLAN[n < PLAN.length ? n : PLAN.length - CYKL + ((n - PLAN.length) % CYKL)]; KAL[iso] = { sl: n % 3 === 0, dyz: n % 3 === 0, p: [...p], z, k }; } for (let q = 0; q < przes; q += 1) { KAL[dd(PLAN_OD, q)] = { sl: false, dyz: false, p: ['spacer'], z: null, k: m10 }; } }
zbudujKal();
const GDN = {}; DANE.GAR.forEach((g) => { (GDN[g.d] = GDN[g.d] || []).push(g); });
let wybr = DZIS; let tydz = ponD(DZIS); let widok = 'tydzien'; let msc = DZIS.slice(0, 7);

// Siła z suwnicą tylko w pracy, las i trenażer tylko w wolne
const SILA_PRACA = ['silaA', 'silaB', 'fbw', 'hyrox', 'hyroxkr'];
const wPracy = ['silaA', 'silaB', 'fbw', 'hyrox', 'hyroxkr', 'umiark', 'hiitair', 'rece', 'airbike', 'marsz', 'gumy', 'bieg', 'mob', 'spacer'];
const NA_DOM = { hiitair: 'trenhiit' }; const NA_PRACE = { trenhiit: 'hiitair', trenumiark: 'umiark' };
function dopasuj(d) { d.p = d.p.map((id) => { const b = T[id].baz || id; const na = (d.sl ? NA_PRACE : NA_DOM)[b]; if (na) { return na; } if (!d.sl && b === 'airbike') { return w('trenspok', Math.max(30, T[id].min)); } if (!d.sl && SILA_PRACA.includes(b)) { return 'siladom'; } if (d.sl && !wPracy.includes(b)) { return T[id].r === 'sila' ? 'silaA' : 'marsz'; } return id; }); }
function zamienDni(a, b) { const x = KAL[a]; const y = KAL[b]; if (!x || !y || a === b) { return; } ['p', 'z', 'k'].forEach((q) => { [x[q], y[q]] = [y[q], x[q]]; }); dopasuj(x); dopasuj(y); wybr = b; tydz = ponD(b); odswiez(); }
function odswiez() { if ($('#kal').innerHTML) { rysujK(); } rysuj(true); }

const kgS = (t, c) => (maKg(c) && KG[c] ? `${prz(Math.round((KG[c] * (t.lzej ? 0.8 : 1)) / 2.5) * 2.5)} kg` : 'bez ciężaru');
const ileS = (t, c) => { if (t.daw) { return t.daw[c]; } const s = serie(c, t.s || 0); const z = CW[c].dawka.match(/po (\d+-\d+)/); return `${s.ile} x ${z ? z[1] : s.pow}${s.jed === 'sekund' ? ' s' : ''}`; };
const krotko = (id) => { const t = T[id]; return t.cw ? `${t.cw.length} ${naSl(t.cw.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}` : (t.et.find((e) => e[3] && e[2] > 1) || [])[3] || { mocny: 'mocno', dlugi: 'spokojnie' }[t.r] || 'lekko'; };
const naKazda = (c) => { const m = CW[c].dawka.match(/na (nogę|stronę|rękę)/); return m ? `, na każdą ${m[1]}` : ''; };
const razy = (n) => (n === 1 ? 'raz' : `${n} razy`); const trS = (n) => (n === 1 ? 'trening' : n < 5 ? 'treningi' : 'treningów');
const gOpis = (g) => [g.km ? `${prz(g.km)} km` : '', g.hr ? `tętno\u00a0${g.hr}` : '', g.up ? `${g.up}\u00a0m w\u00a0górę` : ''].filter(Boolean).join(', ');
const planMin = (d) => (d && !d.bez ? d.p.reduce((s, id) => s + T[id].min, 0) : 0); const zrobMin = (iso) => (GDN[iso] || []).reduce((s, g) => s + g.min, 0);
const ptak = `<span class="pt" role="img" aria-label="Zrobione">${i('ok', 15)}</span>`;

// Dokładna rozpiska jednego treningu
function rozpiska(id) {
  const t = T[id];
  const st = (l) => l.map(([a, b, c]) => `<div class="rw"><span>${a}${c ? `<small>${c}</small>` : ''}</span><b>${b}</b></div>`).join('');
  if (!t.cw) { return st((t.etl || t.et).map((e) => [e[0], `${e[1]} min`, e[3]])); }
  const cw = t.cw.map((c) => `<button class="rw" data-a="cwk" data-id="${c}">${obrazCw(c)}<span>${CW[c].nazwa}<small>${maKg(c) ? kgS(t, c) : CW[c].sp}${naKazda(c)}</small><small class="akw">W przerwach: ${[0, 1].map((n) => CW[wypelniacz(c, n)].nazwa.toLowerCase()).join(' albo ')}</small></span><b>${ileS(t, c)}</b></button>`).join(''); if (t.r === 'mob') { return cw; }
  return `<h4>Rozgrzewka, 10 minut</h4>${st([['Szybki marsz lub airbike', '6 min'], ['Koci grzbiet', '8 razy'], ['Wykrok z ręką w górze', '5 na stronę'], ['Przysiad i wspięcie na palce', '10 razy']])}
  <h4>Część główna</h4><p class="m" style="font-size:15px;margin:-2px 0 8px">${fazaOpis()}</p><p class="m" style="font-size:15px;margin:-2px 0 8px">Przerwy to active rest: przez pierwsze 30 sekund robisz proste ćwiczenie mobilności, aktywacji bioder, otwierania klatki albo core, nie siłowe. Potem dwa wdechy nosem, jeden po drugim, i długi wydech ustami.</p>${cw}
  <p class="m" style="font-size:14px;margin-top:8px">Pierwsze ciężary to propozycja. Popraw je w trakcie treningu, kolejne policzę z Twoich wyników.</p><h4>Schłodzenie, 8 minut</h4>${st([['Rozciąganie czwórki', '1 min na stronę'], ['Wykrok na kolanie', '1 min na stronę'], ['Wolny oddech', '4 min']])}`;
}
// Cały dzień: plan, wykonanie, zamienniki, przenoszenie
function dzienH(iso) {
  const d = KAL[iso]; const g = GDN[iso] || [];
  const gl = `<div class="dg"><div class="h">${DNP[nrD(iso)]}, ${dataS(iso)}</div><p class="m">${d && d.sl ? 'Służba, trening po 17:00' : iso === DZIS ? 'Dziś' : d ? 'Wolne' : g.length ? 'Z zegarka Garmin' : ''}</p></div>`;
  const wyk = g.length ? `<section>${d ? `<h3>Zrobione ${ptak}</h3>` : ''}${g.map((x) => `<div class="tb"><div class="w mz"><b class="tn">${x.n} ${ptak}</b><b class="num tm">${czasS(x.min)}</b></div>${[['Godzina', x.g], ['Dystans', x.km && `${prz(x.km)} km`], ['Średnie tempo', x.km && x.bieg && `${naMin(Math.round((x.min * 60) / x.km))} na km`], ['Średnie tętno', x.hr], ['Najwyższe tętno', x.hm], ['W górę', x.up && `${x.up} m`]].filter((r) => r[1]).map((r) => `<div class="rw"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div>`).join('')}${d ? `<p class="m">Plan ${czasS(planMin(d))}, zrobione ${czasS(zrobMin(iso))}.</p>` : ''}</section>` : '';
  if (!d) { return `${gl}${wyk || `<p class="m" style="margin-top:14px">${iso > KONIEC_PLANU ? 'Plan sięga na razie do ${dataS(KONIEC_PLANU)}. Codziennie dochodzi kolejny dzień.' : 'Bez treningu z zegarka.'}</p>`}`; }
  const dalej = [['z', 'Zamiennik'], ['k', 'Gdy mało czasu']].filter(([q]) => d[q] && d[q] !== d.p[0]);
  return `${gl}${wyk}${d.p.map((id) => `<section class="tb"><div class="w mz"><b class="tn">${T[id].n}</b><b class="num tm">${T[id].min} min</b></div><p class="m">${T[id].po}${T[id].lzej ? ' Dzień po górach, dlatego ciężar o 20% mniejszy.' : ''}${T[id].s ? ' Tym razem po 2 serie.' : ''}</p>${rozpiska(id)}</section>`).join('')}
  ${g.length ? '' : `<section><h3>Zmień ten dzień</h3>${dalej.map(([q, n]) => `<button class="zm" data-a="podmien" data-id="${iso}" data-q="${q}"><span><small>${n}</small>${T[d[q]].n}, ${T[d[q]].min} min</span>${i('zam', 20)}</button>`).join('')}<button class="zm" data-a="przenies" data-id="${iso}"><span>Przenieś na inny dzień</span>${i('plan', 20)}</button>${d.dyz ? `<button class="zm" data-a="wolne" data-id="${iso}"><span>${d.sl ? 'Biorę wolne tego dnia' : 'Jednak idę na służbę'}</span>${i('odl', 20)}</button>` : ''}</section>`}`;
}
const sumaT = (p) => { const l = [...Array(7)].map((_, n) => dd(p, n)); const g = l.flatMap((x) => GDN[x] || []); const pl = l.filter((x) => KAL[x] && !KAL[x].bez); const id = pl.flatMap((x) => KAL[x].p); return { zr: g.reduce((s, x) => s + x.min, 0), ile: g.length, km: g.reduce((s, x) => s + (x.bieg ? x.km || 0 : 0), 0), up: g.reduce((s, x) => s + (x.up || 0), 0), plan: pl.reduce((s, x) => s + planMin(KAL[x]), 0), sila: id.filter((x) => T[x].r === 'sila').length, wyt: id.filter((x) => ['baza', 'dlugi', 'mocny'].includes(T[x].r)).length }; };

// Komputer: siatka tygodni i rozpiska obok
function kafel(iso) {
  const d = KAL[iso]; const g = GDN[iso] || [];
  return g.map((x) => `<div class="kk zr"><b>${x.n}</b><span>${czasS(x.min)} ${ptak}</span><small>${gOpis(x)}</small></div>`).join('') + (d && !g.length ? d.p.map((id) => `<div class="kk" draggable="true" data-dz="${iso}"><b>${T[id].n.replace('przyspieszeniami', 'przyspie\u00adszeniami')}</b><span>${T[id].min} min</span><small>${krotko(id)}</small></div>`).join('') : '');
}
function rysujK() {
  const stary = $('.ksi'); const y = stary ? stary.scrollTop : null; let h = '';
  for (let p = '2026-11-16'; p <= '2027-01-11'; p = dd(p, 7)) {
    const s = sumaT(p); const bie = p === ponD(DZIS);
    h += `<div class="kt7 ${bie ? 'bie' : ''}" data-tydz="${p}">${[...Array(7)].map((_, n) => { const iso = dd(p, n); const d = KAL[iso]; const pierw = iso.endsWith('-01') || iso === '2026-11-16'; return `<div class="kd ${iso === DZIS ? 'dzis' : ''} ${iso === wybr ? 'wyb' : ''}" data-a="dzienk" data-id="${iso}" tabindex="0" role="button" aria-label="${DNP[n]}, ${dataS(iso)}"><div class="kn"><b>${pierw ? dataS(iso) : dt(iso).getUTCDate()}</b>${iso === DZIS ? '<em>dziś</em>' : ''}${d && d.sl ? '<i>służba</i>' : ''}</div>${kafel(iso)}</div>`; }).join('')}
    <div class="ks"><b>${zakres(p)}</b>${[s.ile && [czasS(s.zr), 'zrobione'], s.ile && [s.ile, trS(s.ile)], s.km && [`${prz(s.km)} km`, 'biegu'], s.up && [`${s.up} m`, 'w górę'], s.plan && [czasS(s.plan), bie ? 'przed Tobą' : 'w planie'], s.sila && [razy(s.sila), 'siła'], s.wyt && [razy(s.wyt), 'wytrzymałość']].filter(Boolean).map(([x, n]) => `<div><strong>${x}</strong> ${n}</div>`).join('')}</div></div>`;
  }
  $('#kal').innerHTML = `<div class="kal"><header><h1>Kalendarz</h1><p>Przeciągnij trening na inny dzień, żeby go przenieść.</p><button data-a="kdzis">Dziś</button><button class="gl" data-a="telefon">Zobacz w telefonie</button></header><div class="kuk"><div class="ksi"><div class="kg">${DN.map((x) => `<span>${x}</span>`).join('')}<span>Tydzień</span></div>${h}</div><aside>${dzienH(wybr)}</aside></div></div>`;
  sierotki($('#kal')); const ks = $('.ksi'); if (y === null) { doDzis(); } else { ks.scrollTop = y; }
}
function doDzis() { const e = $('.kt7.bie'); $('.ksi').scrollTop = e.offsetTop - 38; }

// Telefon: tydzień z pełną rozpiską albo miesiąc
E.plan = () => {
  const gl = `<div class="gora" style="margin-bottom:12px"><div class="h h1">Plan</div><button class="ko" data-a="tdzis" style="width:auto;padding:0 18px;border-radius:24px;font-weight:700">Dziś</button></div><div class="seg" style="margin-bottom:16px">${[['tydzien', 'Tydzień'], ['miesiac', 'Miesiąc']].map(([k, n]) => `<button class="${widok === k ? 'akt' : ''}" data-a="widok" data-id="${k}">${n}</button>`).join('')}</div>`;
  const pas = (t) => `<div class="w mz" style="margin-bottom:10px"><button class="ko" data-a="przes" data-id="-1" aria-label="Wcześniej">${i('wst', 20)}</button><b style="font-size:19px">${t}</b><button class="ko" data-a="przes" data-id="1" aria-label="Później">${i('dal', 20)}</button></div>`;
  if (widok === 'miesiac') {
    const p = `${msc}-01`; const ile = new Date(Date.UTC(+msc.slice(0, 4), +msc.slice(5), 0)).getUTCDate();
    return `<div class="s">${gl}${pas(`${MSCM[+msc.slice(5) - 1]} ${msc.slice(0, 4)}`)}<div class="mies">${DN.map((x) => `<span class="m">${x}</span>`).join('')}${'<span></span>'.repeat(nrD(p))}${[...Array(ile)].map((_, n) => { const iso = dd(p, n); const d = KAL[iso]; const z = zrobMin(iso); const m = z || planMin(d); return `<button class="${iso === wybr ? 'wyb' : ''} ${iso === DZIS ? 'dzis' : ''} ${d && d.sl ? 'sl' : ''}" data-a="dzient" data-id="${iso}"><b>${n + 1}</b><small class="${z ? 'zr' : ''}">${m ? Math.round(m) : ''}</small></button>`; }).join('')}</div><p class="m" style="margin:10px 4px 20px;font-size:15px">Minuty treningu. Zielone są zrobione, ramka to służba.</p><div class="dzh">${dzienH(wybr)}</div></div>`;
  }
  const s = sumaT(tydz);
  return `<div class="s">${gl}${pas(zakres(tydz))}<p class="m" style="text-align:center;margin-bottom:14px">${[s.zr ? `Zrobione ${czasS(s.zr)}` : '', s.plan ? `${s.zr ? 'zostało' : 'Plan'} ${czasS(s.plan)}` : ''].filter(Boolean).join(', ') || 'Plan powstanie około 10 stycznia'}</p>${[...Array(7)].map((_, n) => { const iso = dd(tydz, n); const d = KAL[iso]; const g = GDN[iso] || []; return `<button class="td ${iso === DZIS ? 'dzis' : ''}" data-a="dzient" data-id="${iso}"><span class="tdd"><b>${dt(iso).getUTCDate()}</b>${DN[n]}</span><span class="tdt">${g.map((x) => `<span class="pz"><b>${x.n} ${ptak}</b><b class="num">${czasS(x.min)}</b></span><small>${gOpis(x)}</small>`).join('')}${d && !g.length ? d.p.map((id) => `<span class="pz"><b>${T[id].n}</b><b class="num">${T[id].min} min</b></span>${T[id].cw ? T[id].cw.map((c) => `<small class="pz"><span>${CW[c].nazwa.split(' ').slice(0, 2).join(' ')}</span><span>${ileS(T[id], c)}${KG[c] ? `, ${kgS(T[id], c)}` : ''}</span></small>`).join('') : T[id].et.length > 5 ? `<small>${T[id].po}</small>` : T[id].et.map((e) => `<small class="pz"><span>${e[0]}${e[3] ? `, ${e[3]}` : ''}</span><span>${e[1]} min</span></small>`).join('')}`).join('') : ''}${d && d.sl ? '<i>Służba, po 17:00</i>' : ''}${!d && !g.length ? '<small>Bez treningu</small>' : ''}</span></button>`; }).join('')}</div>`;
};
E.dzien = (iso) => `<div class="s">${gora('Rozpiska dnia')}<div class="dzh">${dzienH(iso)}</div>${KAL[iso] && !GDN[iso] ? `<button class="cz kol" style="margin-top:18px" data-a="start" data-id="${KAL[iso].p[0]}">${i('gra', 22)}Zaczynam</button>` : ''}</div>`;
ZAKL.dzien = 'plan';
const pasekDni = () => `<div class="dni">${[...Array(7)].map((_, n) => { const iso = dd(ponD(DZIS), n); return `<button class="${iso === DZIS ? 'dz' : ''} ${GDN[iso] ? 'zr' : ''}" data-a="dzient" data-id="${iso}"><b>${dt(iso).getUTCDate()}</b>${DN[n]}</button>`; }).join('')}</div>`;

const zamA = () => { $('#ark').innerHTML = ''; $('#okno').innerHTML = ''; };
// Na komputerze okno na środku, w telefonie arkusz od dołu
const pokaz = (h) => { if ($('#kal').innerHTML) { $('#okno').innerHTML = `<div class="okno" data-a="zokno"><div>${h}</div></div>`; sierotki($('#okno')); } else { arkusz(h); } };
Object.assign(AK, {
  dzienk: (d) => { wybr = d; rysujK(); }, kdzis: () => { wybr = DZIS; rysujK(); doDzis(); }, telefon: () => { $('#kal').innerHTML = ''; stos = [['plan']]; rysuj(); }, kalendarz: () => rysujK(),
  dzient: (d) => { wybr = d; const tu = stos[stos.length - 1][0]; if (tu === 'plan' && widok === 'miesiac') { rysuj(true); } else { idz('dzien', d); } }, widok: (d) => { widok = d; rysuj(); }, tdzis: () => { tydz = ponD(DZIS); msc = DZIS.slice(0, 7); wybr = DZIS; rysuj(); },
  przes: (d) => { if (widok === 'tydzien') { const n = dd(tydz, 7 * d); if (n >= '2026-11-16' && n <= '2027-01-11') { tydz = n; } } else { const x = new Date(Date.UTC(+msc.slice(0, 4), +msc.slice(5) - 1 + Number(d), 1)).toISOString().slice(0, 7); if (x >= '2026-11' && x <= '2027-01') { msc = x; } } rysuj(true); },
  podmien: (d, b) => { const k = KAL[d]; const q = b.dataset.q; const st = k.p[0]; k.p = [k[q]]; k[q] = st; dopasuj(k); odswiez(); },
  wolne: (d) => { const k = KAL[d]; if (k.sl) { k.byl = k.p; k.sl = false; dopasuj(k); } else { k.sl = true; k.p = k.byl; } odswiez(); },
  przenies: (d) => pokaz(`<div class="h" style="font-size:26px;margin:0 4px 4px">Na który dzień?</div><p class="m" style="margin:0 4px 14px">Treningi zamienią się miejscami.</p>${[...Array(9)].map((_, n) => dd(d < dd(DZIS, 4) ? DZIS : dd(d, -4), n)).filter((x) => KAL[x] && x !== d).map((x) => `<button class="zm" data-a="przeniesna" data-id="${d}" data-n="${x}"><span><small>${DNP[nrD(x)]}, ${dataS(x)}${KAL[x].sl ? ', służba' : ''}</small>${T[KAL[x].p[0]].n}</span>${i('zam', 20)}</button>`).join('')}`),
  przeniesna: (d, b) => { zamA(); const e = stos[stos.length - 1]; if (e[0] === 'dzien') { e[1] = b.dataset.n; } zamienDni(d, b.dataset.n); },
  cwk: (d) => pokaz(`<div style="background:var(--sila);border-radius:20px;overflow:hidden;margin-bottom:16px">${duzeCw(d, '190px')}</div><div class="h" style="font-size:27px;margin:0 4px 10px">${CW[d].nazwa}</div><p style="margin:0 4px 6px">${CW[d].opis}</p><ol class="kr" style="margin:0 4px">${CW[d].jak.map((x, n) => `<li><span class="n">${n + 1}</span><span>${x}</span></li>`).join('')}</ol>${CW[d].cz ? `<p style="margin:12px 4px 4px"><b>Co masz czuć.</b> ${CW[d].cz}</p>` : ''}<p style="margin:10px 4px 4px"><b>Tego unikaj</b></p><ul class="kr" style="margin:0 4px">${CW[d].nie.map((x) => `<li><span class="n">${i('x', 20)}</span><span>${x}</span></li>`).join('')}</ul>`),
  zokno: (d, b, e) => { if (e.target === b) { zamA(); } },
  zapiszT: () => { const t = T[sesja.id]; GDN[DZIS] = [{ d: DZIS, g: '18:40', n: t.n, min: t.cw ? 52 : t.min, hr: 0 }]; AK.idz('dzis'); },
});
let ciag = null;
document.addEventListener('dragstart', (e) => { const k = e.target.closest('[data-dz]'); if (k) { ciag = k.dataset.dz; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text', ciag); } });
document.addEventListener('dragover', (e) => { const k = e.target.closest('.kd'); document.querySelectorAll('.kd.nad').forEach((x) => x !== k && x.classList.remove('nad')); if (ciag && k && KAL[k.dataset.id] && !GDN[k.dataset.id]) { e.preventDefault(); k.classList.add('nad'); } });
document.addEventListener('drop', (e) => { const k = e.target.closest('.kd'); if (ciag && k) { e.preventDefault(); zamienDni(ciag, k.dataset.id); } ciag = null; });
document.addEventListener('dragend', () => { ciag = null; document.querySelectorAll('.kd.nad').forEach((x) => x.classList.remove('nad')); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { zamA(); } if (e.key === 'Enter' && e.target.classList.contains('kd')) { AK.dzienk(e.target.dataset.id); } });


// ---------- FORMA, REKORDY, STARTY, BUTY (funkcje z TrainingPeaks i Map My Fitness) ----------
const BIEGI = DANE.TR.filter((t) => t.bieg && t.km); let PRZEB = Forma.przebieg(DANE.TR, dd(DZIS, -1));
let RANO = Forma.komentarz(DZIS, DANE.NOCE, DANE.TR);
const esc = (x) => x.replace(/[&<>"]/g, (z) => `&#${z.charCodeAt(0)};`);
let starty = []; let buty = [{ n: 'Buty biegowe', od: '2026-06-01', km: 0, lim: 700 }]; let okres = 182;
const dataK = (x) => `${dataS(x)}${x.slice(0, 4) === DZIS.slice(0, 4) ? '' : ` ${x.slice(0, 4)}`}`;
const zegarS = (s) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(Math.round(s % 60)).padStart(2, '0')}`; };
const odKiedy = (x) => Math.round((Date.parse(x) - Date.parse(DZIS)) / DOBA);

function wykresF() {
  const l = PRZEB.slice(-okres); const W = 345; const H = 190; const mx = Math.max(...l.flatMap((x) => [x.kondycja, x.zmeczenie])) * 1.06;
  const x = (n) => (n / (l.length - 1)) * W; const y = (v) => H - (v / mx) * H; const lin = (k) => l.map((p, n) => `${x(n).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  const mies = l.map((p, n) => [p, n]).filter(([p, n]) => p.d.endsWith('-01') && n > 8 && n < l.length - 14);
  return `<svg viewBox="0 0 ${W} ${H + 24}" style="width:100%;display:block" role="img" aria-label="Wykres kondycji i zmęczenia">${mies.map(([, n]) => `<line x1="${x(n)}" x2="${x(n)}" y1="0" y2="${H}" stroke="#ffffff14"/>`).join('')}<polyline points="${lin('zmeczenie')}" fill="none" stroke="#7d8b90" stroke-width="1.6" stroke-linejoin="round"/><polyline points="0,${H} ${lin('kondycja')} ${W},${H}" fill="#ffb42e22"/><polyline points="${lin('kondycja')}" fill="none" stroke="var(--akc)" stroke-width="3" stroke-linejoin="round"/><line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="var(--pow2)"/>${mies.map(([p, n]) => `<text x="${x(n)}" y="${H + 18}" fill="#a9b4b7" font-size="13" text-anchor="middle">${MSCM[+p.d.slice(5, 7) - 1].slice(0, 3).toLowerCase()}</text>`).join('')}</svg>`;
}
function opisF() {
  const a = PRZEB.at(-1); const b = PRZEB.at(-29); const r = Math.round(a.kondycja - b.kondycja); const s = Math.round(a.swiezosc);
  const k = Math.abs(r) < 2 ? 'Kondycja od czterech tygodni stoi w miejscu.' : `Kondycja przez cztery tygodnie ${r > 0 ? 'wzrosła' : 'spadła'} o ${Math.abs(r)}.`;
  return `${k} ${s < -15 ? 'Jesteś mocno zmęczony ostatnim tygodniem i przyda Ci się kilka lekkich dni.' : s < -3 ? 'Ostatni tydzień był cięższy niż zwykle, dlatego świeżość jest poniżej zera.' : s > 10 ? 'Jesteś wypoczęty, to dobry moment na start albo mocniejszy trening.' : 'Świeżość jest w okolicy zera, czyli trenujesz tyle co zwykle.'}`;
}
const wiersz = (a, m, b, akcja = '') => `<${akcja ? 'button' : 'div'} class="rw" ${akcja}><span>${a}${m ? `<small>${m}</small>` : ''}</span><b>${b}</b></${akcja ? 'button' : 'div'}>`;
const sekcja = (t, h, dod = '') => `<div class="w mz" style="margin:34px 4px 8px"><div class="h" style="font-size:25px">${t}</div>${dod}</div>${h}`;
const plus = (a, n) => `<button data-a="${a}" style="font-weight:600;color:var(--akc);min-height:44px;padding:0 4px">${n}</button>`;

// Start trafia do kalendarza. Przed głównym startem zostają krótkie wersje treningów.
const DNI_LZEJ = 6;
function wpiszStart(s) {
  const id = `start_${s.d}`; T[id] = { n: s.n, r: 'dlugi', min: s.m, f: 'las', po: 'Dzień startu.', et: [['Start', s.m, 3]], wer: 1 };
  if (KAL[s.d]) { KAL[s.d].p = [id]; }
  if (!s.g) { return; }
  for (let n = 1; n <= DNI_LZEJ; n += 1) { const iso = dd(s.d, -n); const k = KAL[iso]; if (k && iso > DZIS) { k.p = [n === 1 ? w('spacer', 20) : k.k || m10]; } }
}
const pole = (n, nazwa, typ, w = '', dod = '') => `<label style="display:block;margin:0 4px 14px"><span class="m" style="display:block;margin-bottom:5px;font-size:15px">${n}</span><input name="${nazwa}" type="${typ}" value="${w}" ${dod} required style="width:100%;height:52px;border-radius:15px;background:var(--pow2);padding:0 15px;color-scheme:light"></label>`;
Object.assign(AK, {
  okres: (d) => { okres = Number(d); rysuj(true); },
  coznaczy: () => arkusz(`<div class="h" style="font-size:28px;margin:0 4px 12px">Co znaczą te liczby</div><div style="margin:0 4px;display:grid;gap:12px"><p><b>Kondycja</b> rośnie powoli. Liczy się z treningów z ostatnich sześciu tygodni.</p><p><b>Zmęczenie</b> zmienia się szybko, bo liczy się z ostatnich siedmiu dni.</p><p><b>Świeżość</b> to kondycja minus zmęczenie. Przed ważnym startem dobrze mieć ją powyżej zera. Po ciężkim tygodniu spada poniżej zera i to jest normalne.</p><p class="m">Punkty za trening wynikają z czasu i tętna. Tętno z nadgarstka bywa niedokładne, szczególnie przy sile, dlatego patrz na kierunek zmian.</p></div><button class="cz" style="margin-top:20px" data-a="zamark">Zamknij</button>`),
  nowystart: () => arkusz(`<form data-f="start"><div class="h" style="font-size:28px;margin:0 4px 16px">Nowy start</div>${pole('Nazwa', 'n', 'text', '', 'maxlength="60"')}${pole('Data', 'd', 'date', '', `min="${dd(DZIS, 1)}"`)}${pole('Ile minut planujesz', 'm', 'number', 60, 'min="5" max="3000" inputmode="numeric"')}<div style="margin:0 4px 18px;display:grid;gap:10px"><label class="w"><input type="radio" name="g" value="1" checked> <span>Główny, chcę być wypoczęty</span></label><label class="w"><input type="radio" name="g" value=""> <span>Treningowy, plan bez zmian</span></label></div><button class="cz kol">Dodaj start</button></form>`),
  nowebuty: () => arkusz(`<form data-f="buty"><div class="h" style="font-size:28px;margin:0 4px 16px">Nowe buty</div>${pole('Nazwa', 'n', 'text', '', 'maxlength="60"')}${pole('Używane od', 'd', 'date', DZIS, `max="${DZIS}"`)}${pole('Wymiana po ilu kilometrach', 'lim', 'number', 700, 'min="100" max="3000" inputmode="numeric"')}<button class="cz kol">Dodaj buty</button></form>`),
});



// ---------- JASNA WERSJA: pulpit, karty treningów, prognoza formy ----------
const KOMP = () => innerWidth >= 1100; const POCZ = DANE.GAR[0].d; const POCZT = ponD(POCZ); const KONT = ponD(KONIEC_PLANU);
Object.assign(IK, {
  bieg: '<path d="M3 16.500V11l3-3.500 2.500 3 4.500 2.300 6 1.700c1.300.4 2 1.300 2 2.500v1.500H4.500A1.500 1.500 0 0 1 3 17zM10.500 11.800l1.300-1.600M13.500 13l1.200-1.600"/>', sila: '<path d="M6.500 7v10M17.500 7v10M3.500 9.500v5M20.500 9.500v5M6.500 12h11"/>', rower: '<circle cx="6" cy="16" r="3.700"/><circle cx="18" cy="16" r="3.700"/><path d="M6 16l3.500-7h6L18 16M9.500 9l3 7H6M15.500 9l-1-3h2.500M8 6.500h3"/>', gory: '<path d="m2.500 19 6.500-12 4 7 2.500-3.500L21.500 19z"/>', woda: '<path d="M3 16c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M3 20c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M6 12.500l5-4.500 4 4.500"/><circle cx="17" cy="8" r="1.800"/>', serce: '<path d="M12 20 4.500 12.500a4.600 4.600 0 0 1 6.500-6.500l1 1 1-1a4.600 4.600 0 0 1 6.500 6.500z"/>', mob: '<circle cx="12" cy="5" r="2"/><path d="M12 7.500V14M5 11l7-2 7 2M12 14c-3 0-6 2-6.500 4.500H18.500C18 16 15 14 12 14z"/>', but: '<path d="M3 16.500V11l3-3.500 2.500 3 4.500 2.300 6 1.700c1.300.4 2 1.300 2 2.500v1.500H3z"/>',
});
const RODZAJ = (ty) => (/Bieg/.test(ty) ? 'bieg' : /siłow/.test(ty) ? 'sila' : /Kolar/.test(ty) ? 'rower' : /Piesze/.test(ty) ? 'gory' : /ływan|SUP/.test(ty) ? 'woda' : /Joga|Chodz/.test(ty) ? 'mob' : 'serce');
// Plan dnia zostaje widoczny także po innym treningu; zrobione pozycje mają znaczek
const planDzis = (jest) => (KAL[DZIS].p || []).map((id) => { const zr = jest.some((g) => g.ik === IKT(id)); return `<button class="pdz" data-a="trening" data-id="${id}">${i(IKT(id), 24)}<span><b>${T[id].n}</b><small class="m">${hm(T[id].min)} h${zr ? ', zrobione' : ''}</small></span>${zr ? ptak : i('dal', 20)}</button>`; }).join('');
const IKT = (id) => { const t = T[id]; if (t.ik) { return t.ik; } const b = t.baz || id; return t.r === 'mob' ? 'mob' : t.cw ? 'sila' : /^tren/.test(b) ? 'rower' : b === 'gory' ? 'gory' : b === 'basen' ? 'woda' : t.r === 'mob' ? 'mob' : ['airbike', 'hiit'].includes(b) ? 'serce' : 'bieg'; };
const DYSC = { bieg: 'Bieg', sila: 'Siła', rower: 'Rower', gory: 'Góry pieszo', woda: 'Woda', serce: 'Kardio i HIIT', mob: 'Mobilność' };
KARTY.forEach((k) => { ['t', 'l'].forEach((q) => { k[q] = k[q].replace(/ [-–—] /g, ', '); }); });
const hm = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const PKT_H = { 1: 22, 2: 42, 3: 62, 4: 92 }; const PKT_SILY = 36; // punkty za godzinę według trudności etapu
const pktPlan = (id) => { const t = T[id]; return Math.round(t.cw ? (t.min / 60) * (t.r === 'mob' ? PKT_H[1] : PKT_SILY) : t.et.reduce((s, e) => s + (e[1] / 60) * PKT_H[e[2]], 0)); };
DANE.GAR.forEach((g) => { g.ik = RODZAJ(g.ty); g.pkt = Forma.punkty({ min: g.min, tetno: g.hr, rola: g.rola }); });

// Forma do dziś z zegarka, dalej prognoza z planu
const PRG = {}; function policzForme() { PRZEB.forEach((x) => { PRG[x.d] = x; }); let { kondycja: k, zmeczenie: z } = PRZEB.at(-1); Object.keys(KAL).sort().filter((d) => d >= DZIS).forEach((d) => { const p = GDN[d] ? GDN[d].reduce((s, g) => s + (g.pkt || 0), 0) : KAL[d].bez ? 0 : KAL[d].p.reduce((s, id) => s + pktPlan(id), 0); k += (p - k) / 42; z += (p - z) / 7; PRG[d] = { d, p, kondycja: k, zmeczenie: z, swiezosc: Math.round(k) - Math.round(z), plan: 1 }; }); }
const zPlusem = (v) => (Math.round(v) > 0 ? `+${Math.round(v)}` : Math.round(v));

const profil = (id, kl = '') => { const t = T[id]; const mb = t.r === 'mob'; if (kl && (mb || (t.et && t.et.every((e) => e[2] < 2)))) { kl += ' nis'; } return t.cw ? `<div class="prof ${kl}">${mb ? '' : '<i style="flex:8;height:26%"></i>'}${t.cw.flatMap((c) => [...Array(serie(c, t.s || 0, t).ile)].map(() => (mb ? '<i class="m1" style="flex:2.2;height:40%"></i><i style="flex:.6;height:10%"></i>' : '<i class="m1" style="flex:2.2;height:74%"></i><i style="flex:1.2;height:14%"></i>'))).join('')}${mb ? '' : '<i style="flex:5;height:20%"></i>'}</div>` : `<div class="prof ${kl}">${t.et.map((e) => `<i class="${e[2] > 3 ? 'm2' : e[2] > 1 ? 'm1' : ''}" style="flex:${e[1]};height:${[0, 28, 50, 72, 100][e[2]]}%"></i>`).join('')}</div>`; };
const liczby = (l) => `<div class="l">${l.filter(Boolean).map(([a, b]) => `<span><b class="dl">${a}</b> <small>${b}</small></span>`).join('')}</div>`;
const kartaPlan = (id, akcja, opis = 1) => `<button class="tk" ${akcja}><div class="g"><b class="n">${T[id].n}${i('dal', 20)}</b><div class="l">${i(IKT(id), 26)}${liczby([[hm(T[id].min), 'h'], [pktPlan(id), 'pkt'], T[id].cw && [T[id].cw.length, 'ćwiczeń']]).slice(15)}${opis ? `<p class="d">${T[id].po}</p>` : ''}</div>${profil(id)}</button>`;
const kartaZr = (g, akcja = '') => `<${akcja ? 'button' : 'div'} class="tk zr" ${akcja}><div class="g"><b class="n">${g.n}${ptak}</b><div class="l">${i(g.ik, 26)}${liczby([[hm(g.min), 'h'], g.km && [prz(g.km), 'km'], g.pkt && [g.pkt, 'pkt']]).slice(15)}${gOpis({ hr: g.hr, up: g.up }) ? `<p class="d">${gOpis({ hr: g.hr, up: g.up })}</p>` : ''}</div></${akcja ? 'button' : 'div'}>`;
const trojka = (x) => `<div class="tri">${[['Kondycja', x.kondycja, 'kon'], ['Świeżość', x.swiezosc, 'swi', 1], ['Zmęczenie', x.zmeczenie, 'zme']].map(([n, v, c, z]) => `<button data-a="coznaczy" style="color:var(--${c})"><span class="dl">${z ? zPlusem(v) : Math.round(v)}</span><small>${n}</small></button>`).join('')}</div>`;

const ST = { alarm: [1, 'Odpocznij', 'z'], noc: [2, 'Dziś lekko', ''], zmeczenie: [2, 'Dziś lekko', ''], dolek: [2, 'Dziś lekko', ''], praca: [3, 'Trening z planu', 'd'], dobrze: [4, 'Możesz mocniej', 'd'], brak: [3, 'Powiedz, jak się czujesz', 'd'] };
const regen = () => { const r = RANO; const ost = [0, 1, 2, 3, 4].map((n) => dd(DZIS, -n)).find((x) => DANE.NOCE[x] && DANE.NOCE[x].hrv); const spD = [0, 1, 2, 3, 4].map((n) => dd(DZIS, -n)).find((x) => DANE.NOCE[x] && DANE.NOCE[x].tetno); const spo = spD ? [spD === DZIS ? 'z zegarka, dziś rano' : `z zegarka, ${dataS(spD)}`, DANE.NOCE[spD].tetno] : DZIS.startsWith(DANE.SPOCZ.m) ? ['średnio w tym miesiącu', DANE.SPOCZ.w] : null; const hr = ost ? Forma.ranek(ost, DANE.NOCE, DANE.TR) : null; const z = (t, d) => `<span class="zn1 ${d ? '' : 'u'}">${t}</span>`; return `<div class="ka"><h3>Regeneracja</h3>${[
  ost && ['HRV w nocy', ost === DZIS ? 'z zegarka, dziś rano' : `ostatnia noc z zegarka, ${dataS(ost)}`, `${hr.hrv} <small style="display:inline">ms</small>`, hr.dol ? z(`zwykle ${Math.round(hr.dol)} do ${Math.round(hr.norma * 2 - hr.dol)}`, hr.hrv >= hr.dol) : ''], ['Sen ostatniej nocy', noc(DZIS).sen ? 'z zegarka, dziś rano' : 'zegarek jeszcze nie przesłał', noc(DZIS).sen ? `${hm(noc(DZIS).sen)} <small style="display:inline">h</small>` : '-', ''], r.sen7 && ['Średni sen', 'z ostatnich 7 nocy', `${hm(r.sen7)} <small style="display:inline">h</small>`, z(r.sen7 < 420 ? 'potrzebujesz ponad 8 h' : 'wystarczy', r.sen7 >= 420)], spo && ['Tętno spoczynkowe', spo[0], String(spo[1]), z(`zwykle ${DANE.SPOCZ.od} do ${DANE.SPOCZ.do}`, spo[1] <= DANE.SPOCZ.do)],
].filter(Boolean).map(([a, b, c, d]) => `<div class="rg"><span><b>${a}</b><small>${b}</small></span><span><b class="dl">${c}</b><br>${d}</span></div>`).join('') || '<p class="m">Brak świeżych danych z zegarka.</p>'}</div>`; };
function cele() {
  const p = ponD(DZIS); const l = [...Array(7)].map((_, n) => dd(p, n)); const g = l.flatMap((x) => GDN[x] || []); const min = g.reduce((s, x) => s + x.min, 0); const sila = g.filter((x) => x.ik === 'sila').length; const wyt = g.filter((x) => ['bieg', 'rower', 'gory', 'woda', 'serce'].includes(x.ik)).length;
  const c = (n, a, b, u) => `<div class="cel"><span>${n}</span><div class="dl">${a} z ${b}</div><div class="pa"><i class="${u >= 1 ? 'g' : ''}" style="width:${Math.min(100, u * 100)}%"></i></div></div>`;
  return `<div class="ka"><h3>Cele tygodnia</h3>${c('Czas ruchu', hm(min), '7:00', min / 420)}${c('Treningi siły', sila, 2, sila / 2)}${c('Wytrzymałość', wyt, 3, wyt / 3)}<p class="m" style="font-size:15px;margin-top:12px">${['Do niedzieli zostało 6 dni.', 'Do niedzieli zostało 5 dni.', 'Do niedzieli zostały 4 dni.', 'Do niedzieli zostały 3 dni.', 'Do niedzieli zostały 2 dni.', 'Został jeszcze jutrzejszy dzień.', 'Ostatni dzień tygodnia.'][nrD(DZIS)]}</p></div>`;
}
const pasTyg = (p) => `<div class="pas">${[...Array(7)].map((_, n) => { const x = dd(p, n); const g = GDN[x] || []; return `<button class="${x === DZIS ? 'dz' : ''}" data-a="dzient" data-id="${x}">${DN[n]}<b>${dt(x).getUTCDate()}</b><u>${bezZnak(x) || (g.length ? g.map(() => '<i class="z"></i>').join('') : KAL[x] ? KAL[x].p.map(() => '<i></i>').join('') : '')}</u></button>`; }).join('')}</div>`;

E.dzis = () => {
  const id = polecany(); const n = Math.max(0, menu.findIndex((_, k) => !zjedz.has(k))); const p = PRZ[menu[n][2]]; const kw = KARTY.find((k) => k.id === { sila: 'spokojnie-80', baza: 'po-mocnym', mob: 'superkompensacja' }[T[id].r]) || KARTY[0]; const jest = GDN[DZIS]; const j = KAL[dd(DZIS, 1)].p;
  const dalej = `${najblizsze(dd(DZIS, 1), DNI_NAJ - 1, 'Najbliższe dni')}
  ${posilkiDzis()}`; // na komputerze w lewej kolumnie, w telefonie pod treningiem
  return `<div class="s szer">${pasG()}${pasTyg(ponD(DZIS))}
  <div class="siatka"><div>${KOMP() ? dalej : ''}</div>
  <div><div class="ka"><h3>Trening na dziś<button data-a="idz" data-id="wybor">${jest ? 'Zrób jeszcze coś' : 'Zmień'}</button></h3>${slDzis()}${jest ? (odpuszczam() ? odpuscKarta(jest) : planDzis(jest)) + `<p style="font-weight:600;margin:18px 0 4px">Zrobione dzisiaj</p>` + jest.map((g) => `${kartaZr(g, g.iv ? `data-a="analiza" data-id="${g.iv}"` : '')}${g.iv && (g.bieg || g.ik === 'rower') ? `<button class="zm" data-a="analiza" data-id="${g.iv}"><span>Ocena trenera</span>${i('dal', 20)}</button>` : ''}${seWiersz(g)}${uwDzis(g)}`).join('') + `<div class="bezk">${opcjeDnia()}</div>` : bezT(DZIS) ? bezDzis() : odpuszczam() ? odpuscKarta() : `<button style="width:100%" data-a="trening" data-id="${id}"><div class="h" style="font-size:25px">${T[id].n}</div><div class="tk" style="all:unset"><div class="l" style="display:flex;gap:18px;align-items:center;margin-top:10px">${i(IKT(id), 28)}<span><b class="dl" style="font-size:34px;line-height:1">${hm(T[id].min)}</b> h</span><span><b class="dl" style="font-size:34px;line-height:1">${pktPlan(id)}</b> pkt</span></div></div><p class="m" style="margin:8px 0 12px">${T[id].po}${id !== KAL[DZIS].p[0] ? ` W planie jest ${T[KAL[DZIS].p[0]].n}.${forma === 'slabo' || RANO.stan !== 'brak' || gotP().p < PROG_LEKKO ? ' Dziś proponuję coś lżejszego.' : ''}` : ''}</p>${profil(id, 'du')}</button><button class="cz kol" style="margin-top:14px" data-a="trening" data-id="${id}">Zobacz trening</button>${domDzis()}<div style="margin-top:14px" class="bezk">${opcjeDnia()}${bezPrzycisk(DZIS)}</div>`}</div>${kartaTrener()}
${KOMP() ? '' : dalej}</div>
  <div>${regen()}${cele()}</div></div></div>`;
};

// Plan w telefonie: miesiąc na górze, pod nim wybrany tydzień jako karty
E.plan = () => {
  const p = `${msc}-01`; const ile = new Date(Date.UTC(+msc.slice(0, 4), +msc.slice(5), 0)).getUTCDate(); const s = sumaT(ponD(wybr));
  const dzien = (iso) => { const g = GDN[iso] || []; const d = KAL[iso]; return `<div class="w mz" style="margin:18px 2px 8px"><b>${iso === DZIS ? 'Dziś, ' : ''}${DNP[nrD(iso)].toLowerCase()} ${dataS(iso)}</b>${slZnak(iso)}</div>${g.map((x) => kartaZr(x, `data-a="dzient" data-id="${iso}"`)).join('')}${bezT(iso) ? `<button class="zm" data-a="dzient" data-id="${iso}"><span>Bez treningu${bezDni()[iso] ? `<small>${bezDni()[iso]}</small>` : ''}</span>${i('dal', 20)}</button>` : `${d && !g.length ? d.p.map((id) => kartaPlan(id, `data-a="dzient" data-id="${iso}"`, 0)).join('') : ''}${!d && !g.length ? `<button class="zm" data-a="dzient" data-id="${iso}"><span>Brak wpisu</span>${i('dal', 20)}</button>` : ''}`}`; };
  return `<div class="s"><div class="w mz" style="margin-bottom:12px"><button class="ko" data-a="przes" data-id="-1" aria-label="Wcześniej">${i('wst', 20)}</button><button class="h" style="font-size:23px" data-a="tdzis">${MSCM[+msc.slice(5) - 1]} ${msc.slice(0, 4)}</button><button class="ko" data-a="przes" data-id="1" aria-label="Później">${i('dal', 20)}</button></div>
  <div class="ka" style="padding:12px 8px"><div class="mi">${DN.map((x) => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(nrD(p))}${[...Array(ile)].map((_, n) => { const iso = dd(p, n); const d = KAL[iso]; const g = GDN[iso] || []; const m = g.length ? zrobMin(iso) : planMin(d); const r = m ? Math.min(34, 23 + m / 12) : 0; return `<button class="${iso === wybr ? 'wyb' : ''} ${iso === DZIS ? 'dzis' : ''} ${d && d.sl ? 'sl' : ''}" data-a="wybierz" data-id="${iso}" aria-label="${dataS(iso)}"><b style="${r ? `width:${r}px;height:${r}px` : 'background:none'}">${n + 1}</b><u>${bezZnak(iso) || (g.length ? g.map(() => '<i class="z"></i>') : d ? d.p.map(() => '<i></i>') : []).slice(0, 4).join('')}</u></button>`; }).join('')}</div><p class="m podp">Przytrzymaj trening i przeciągnij na inny dzień.</p></div>
  <div class="wybd">${dzien(wybr)}</div><div class="ka"><h3>${zakres(ponD(wybr))}</h3><div class="w" style="gap:20px;flex-wrap:wrap">${[s.zr && [hm(s.zr), 'zrobione'], s.plan && [hm(s.plan), 'w planie'], s.km && [prz(s.km), 'km biegu'], s.up && [s.up, 'm w górę']].filter(Boolean).map(([a, b]) => `<span><b class="dl" style="font-size:30px;line-height:1">${a}</b><small class="m" style="display:block">${b}</small></span>`).join('') || '<span class="m">Bez treningów</span>'}</div></div>${[...Array(7)].map((_, n) => dd(ponD(wybr), n)).filter((x) => x !== wybr).map(dzien).join('')}</div>`;
};
// Dzień: karta, przebieg, plan obok wykonania, dokładna rozpiska
dzienH = function (iso) {
  const d = KAL[iso]; const g = GDN[iso] || []; const f = PRG[iso];
  const gl = `<div class="w mz" style="align-items:flex-start"><div class="dg"><div class="h">${DNP[nrD(iso)]}, ${dataS(iso)}</div><p class="m">${[d && d.sl ? 'Służba, trening po 17:00' : d ? 'Wolne' : '', f ? `kondycja ${Math.round(f.kondycja)}, świeżość ${zPlusem(f.swiezosc)}${f.plan && !g.length ? ' (prognoza)' : ''}` : ''].filter(Boolean).join(', ')}</p></div></div>`;
  const tab = (x, id) => { const w2 = [['Czas', id && hm(T[id].min), hm(x.min)], ['Dystans', '', x.km && `${prz(x.km)} km`], ['Punkty', id && pktPlan(id), x.pkt], ['Średnie tempo', '', x.km && x.bieg && `${naMin(Math.round((x.min * 60) / x.km))} /km`], ['Średnia prędkość', '', x.km && x.ik === 'rower' && `${prz(x.km / (x.min / 60))} km/h`], ['Średnie tętno', '', x.hr], ['Najwyższe tętno', '', x.hm], ['W górę', '', x.up && `${x.up} m`], ['Kalorie', '', x.kcal && `${x.kcal} kcal`], ['Wpływ na wytrzymałość', '', x.te && `${prz(x.te)} z 5`], ['Początek', '', x.g]].filter((r) => r[2]); return `<div class="tab"><span class="th"></span><span class="th">${id ? 'Plan' : ''}</span><span class="th">Zrobione</span>${w2.map((r) => `<span>${r[0]}</span><b class="m">${r[1] || ''}</b><b>${r[2]}</b>`).join('')}</div>`; };
  // Plan porównujemy tylko z treningiem tego samego rodzaju
  const zPlanu = (x) => (d && iso >= PLAN_OD ? d.p.find((id) => IKT(id) === x.ik) : undefined); const inny = d && iso >= PLAN_OD && g.length ? d.p.filter((id) => !g.some((x) => x.ik === IKT(id))) : [];
  const bz = g.length || iso > KONIEC_PLANU ? '' : `<div style="margin-top:14px">${bezPrzycisk(iso)}</div>`;
  const wyk = g.map((x) => `<section>${kartaZr(x, x.iv ? `data-a="analiza" data-id="${x.iv}"` : '')}${tab(x, zPlanu(x))}${x.iv ? `<button class="zm" data-a="analiza" data-id="${x.iv}"><span>Analiza treningu</span>${i('dal', 20)}</button>` : ''}${x.app ? `<button class="zm" data-a="wpis" data-id="${x.app}"><span>Zobacz serie i popraw</span>${i('dal', 20)}</button>` : ''}${uwPrz(x)}</section>`).join('');
  if (!d) { return `${gl}${bz}${wyk || `<p class="m" style="margin-top:14px">${iso > KONIEC_PLANU ? 'Ten dzień rozpiszę około 10 stycznia, na podstawie tego, co zrobisz do tego czasu.' : 'Bez treningu z zegarka.'}</p>`}`; }
  const dalej = [['z', 'Zamiennik'], ['k', 'Gdy mało czasu']].filter(([q]) => d[q] && d[q] !== d.p[0]);
  return `${gl}${bz}${wyk}${inny.length ? `<p class="m" style="margin:12px 4px">W planie było: ${inny.map((x) => T[x].n).join(', ')}</p>` : ''}${g.length ? '' : d.p.map((id) => `<section>${kartaPlan(id, `data-a="trening" data-id="${id}"`)}${rozpiska(id)}</section>`).join('')}
  ${g.length ? '' : `<section><h3>Zmień ten dzień</h3>${dalej.map(([q, n]) => `<button class="zm" data-a="podmien" data-id="${iso}" data-q="${q}"><span><small>${n}</small>${T[d[q]].n}, ${T[d[q]].min} min</span>${i('zam', 20)}</button>`).join('')}<button class="zm" data-a="przenies" data-id="${iso}"><span>Przenieś na inny dzień</span>${i('plan', 20)}</button>${zmianyDnia(iso)}</section>`}`;
};

// Komputer: kalendarz z całego roku
kafel = function (iso) {
  const d = KAL[iso]; const g = GDN[iso] || [];
  return g.map((x) => `<div class="kk zr"><b>${i(x.ik, 18)}<span>${x.n}</span></b><span class="dl">${hm(x.min)}</span>${x.km ? ` <span>${prz(x.km)} km</span>` : ''}<small>${[x.pkt ? `${x.pkt} pkt` : '', x.hr ? `tętno\u00a0${x.hr}` : ''].filter(Boolean).join(', ')}</small></div>`).join('') + (bezT(iso) ? `<div class="kk bezd"><b>Bez treningu</b><small>${bezDni()[iso]}</small></div>` : d && !g.length ? d.p.map((id) => `<div class="kk" draggable="true" data-dz="${iso}"><b>${i(IKT(id), 18)}<span>${T[id].n.replace('przyspieszeniami', 'przyspie\u00adszeniami')}</span></b><span class="dl">${hm(T[id].min)}</span> <span>${pktPlan(id)} pkt</span><small>${krotko(id)}</small>${profil(id)}</div>`).join('') : '');
};
rysujK = function () {
  policzForme(); const stary = $('.ksi'); const y = stary ? stary.scrollTop : null; let h = '';
  for (let p = POCZT; p <= KONT; p = dd(p, 7)) {
    const s = sumaT(p); const bie = p === ponD(DZIS); const kon = PRG[bie ? dd(DZIS, -1) : dd(p, 6)] || PRG[KONIEC_PLANU];
    h += `<div class="kt7 ${bie ? 'bie' : ''}" data-tydz="${p}">${[...Array(7)].map((_, n) => { const iso = dd(p, n); const d = KAL[iso]; const pierw = iso.endsWith('-01') || iso === POCZT; return `<div class="kd ${iso === DZIS ? 'dzis' : ''} ${d && d.sl ? 'sluz' : ''} ${iso === wybr ? 'wyb' : ''}" data-a="dzienk" data-id="${iso}" tabindex="0" role="button" aria-label="${DNP[n]}, ${dataS(iso)}"><div class="kn"><b>${pierw ? dataK(iso) : dt(iso).getUTCDate()}</b>${iso === DZIS ? '<em>dziś</em>' : ''}${d && d.sl ? '<i>służba</i>' : ''}</div>${kafel(iso)}</div>`; }).join('')}
    <div class="ks"><div class="tri3">${[['Kondycja', kon.kondycja, 'kon'], ['Świeżość', kon.swiezosc, 'swi'], ['Zmęcz.', kon.zmeczenie, 'zme']].map(([n, v, c]) => `<div><b class="dl" style="color:var(--${c})">${c === 'swi' ? zPlusem(v) : Math.round(v)}</b>${n}</div>`).join('')}</div>${[s.ile && ['Zrobione', hm(s.zr)], s.plan && [bie ? 'Przed Tobą' : 'W planie', hm(s.plan)], s.km && ['Bieg', `${prz(s.km)} km`], s.up && ['W górę', `${s.up} m`], s.sila && ['Siła w planie', razy(s.sila)]].filter(Boolean).map(([n, x]) => `<div class="w mz"><span>${n}</span><strong>${x}</strong></div>`).join('')}</div></div>`;
  }
  $('#kal').innerHTML = `<div class="kal"><header><h1 id="kmsc"></h1><button data-a="kskok" data-id="-1" aria-label="Wcześniejszy miesiąc">${i('wst', 18)}</button><button data-a="kdzis">Dziś</button><button data-a="kskok" data-id="1" aria-label="Następny miesiąc">${i('dal', 18)}</button><p>Przeciągnij trening na inny dzień, żeby go przenieść.</p></header><div class="kuk"><div class="ksi"><div class="kg">${DNP.map((x) => `<span>${x}</span>`).join('')}<span>Tydzień</span></div>${h}</div><aside>${dzienH(wybr)}</aside></div></div>`;
  sierotki($('#kal')); const ks = $('.ksi'); const pod = () => { const t = [...document.querySelectorAll('.kt7')].find((e) => e.offsetTop + e.offsetHeight > ks.scrollTop + 60); if (t) { const x = dd(t.dataset.tydz, 3); $('#kmsc').textContent = `${MSCM[+x.slice(5, 7) - 1]} ${x.slice(0, 4)}`; } }; ks.addEventListener('scroll', pod, { passive: true }); if (y === null) { doDzis(); } else { ks.scrollTop = y; } pod();
};
doDzis = () => { const e = $('.kt7.bie'); $('.ksi').scrollTop = e.offsetTop - e.previousElementSibling.offsetHeight - 38; };

wykresF = function () {
  policzForme(); const l = [...PRZEB.slice(-okres), ...Object.keys(KAL).sort().slice(0, 21).map((d) => PRG[d])]; const W = KOMP() ? 820 : 345; const H = KOMP() ? 270 : 200; const t0 = l.findIndex((x) => x.plan); const mx = Math.max(...l.map((x) => Math.max(x.kondycja, x.zmeczenie))) * 1.05; const mn = Math.min(-20, ...l.map((x) => x.swiezosc)) * 1.05;
  const x = (n) => (n / (l.length - 1)) * W; const y = (v) => H - ((v - mn) / (mx - mn)) * H; const lin = (k, a, b) => l.slice(a, b).map((p, n) => `${x(n + a).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' '); const mies = l.map((p, n) => [p, n]).filter(([p, n]) => p.d.endsWith('-01') && n > l.length * 0.04 && n < l.length * 0.97 && (okres < 300 || +p.d.slice(5, 7) % 2));
  const para = (k, c, g) => `<polyline points="${lin(k, 0, t0)}" fill="none" stroke="var(--${c})" stroke-width="${g}" stroke-linejoin="round"/><polyline points="${lin(k, t0 - 1)}" fill="none" stroke="var(--${c})" stroke-width="${g}" stroke-dasharray="3 4"/>`;
  return `<svg viewBox="0 0 ${W} ${H + 24}" style="width:100%;display:block" role="img" aria-label="Wykres kondycji, zmęczenia i świeżości">${[0, 50, 100].filter((v) => v < mx).map((v) => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#dde3ec"/><text x="0" y="${y(v) - 4}" font-size="13" fill="#5b6779">${v}</text>`).join('')}<rect x="${x(t0 - 1)}" y="0" width="${W - x(t0 - 1)}" height="${H}" fill="#f2f4f8"/><polygon points="0,${y(0)} ${lin('kondycja', 0)} ${W},${y(0)}" fill="#1657d922"/>${para('swiezosc', 'swi', 1.6)}${para('zmeczenie', 'zme', 1.6)}${para('kondycja', 'kon', 3)}${mies.map(([p, n]) => `<text x="${x(n)}" y="${H + 19}" fill="#5b6779" font-size="13" text-anchor="middle">${MSCM[+p.d.slice(5, 7) - 1].slice(0, 3).toLowerCase()}</text>`).join('')}</svg><div class="leg"><span><i style="background:var(--kon)"></i>Kondycja</span><span><i style="background:var(--zme)"></i>Zmęczenie</span><span><i style="background:var(--swi)"></i>Świeżość</span><span>Szare pole to prognoza z planu</span></div>`;
};
const PRS = [0, 0.6, 0.7, 0.8, 0.9].map((x) => Math.floor(DANE.TETNO.maksymalne * x + 0.5)); const STREFY = ['1. Bardzo lekko', '2. Spokojnie', '3. Umiarkowanie', '4. Mocno', '5. Bardzo mocno'].map((n, k) => [n, PRS[k], PRS[k + 1] || 999]); // 60, 70, 80 i 90% tętna maksymalnego
const pasek = (ik, n, w2, u) => `<div class="spo ${ik ? '' : 'bez'}">${ik ? i(ik, 24) : ''}<span>${n}</span><b>${w2}</b><div class="pa"><i style="width:${u * 100}%"></i></div></div>`;
E.postepy = () => {
  const a = PRZEB.at(-1); const r = Forma.rekordy(BIEGI); const rok = DANE.GAR.filter((g) => g.d >= '2026'); const suma = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  const tyg = [...Array(12)].map((_, n) => dd(ponD(DZIS), -7 * (11 - n))).map((p) => [p, suma(DANE.GAR.filter((g) => g.d >= p && g.d <= dd(p, 6)), 'min')]); const mxT = Math.max(1, ...tyg.map((x) => x[1]));
  const dy = Object.keys(DYSC).map((k) => [k, suma(rok.filter((g) => g.ik === k), 'min')]).sort((x, y) => y[1] - x[1]); const ost = DANE.GAR.filter((g) => g.d >= dd(DZIS, -28) && g.hr); const st = STREFY.map(([n, o, d]) => [n, suma(ost.filter((g) => g.hr >= o && g.hr < d), 'min')]); const mxS = Math.max(1, ...st.map((x) => x[1]));
  return `<div class="s szer post"><div class="h h1" style="margin:0 2px 14px">Postępy</div>${KOMP() ? '' : trojka(a)}
  <div class="siatka"><div style="${KOMP() ? 'grid-column:span 2' : ''}"><div class="ka"><h3>Forma</h3>${wykresF()}<div class="seg" style="margin:14px 0 12px">${[[91, '3 miesiące'], [182, 'Pół roku'], [365, 'Rok']].map(([n, t]) => `<button class="${okres === n ? 'akt' : ''}" data-a="okres" data-id="${n}">${t}</button>`).join('')}</div><p>${opisF()}</p></div></div>
  <div>${KOMP() ? trojka(a) : ''}<div class="ka"><h3>Starty${plus('nowystart', 'Dodaj')}</h3>${starty.length ? starty.map((s, q) => { const n = odKiedy(s.d); return wiersz(s.n, `${dataK(s.d)}, ${s.g ? 'główny' : 'treningowy'}`, `${n < 0 ? 'za Tobą' : n === 0 ? 'dziś' : n === 1 ? 'jutro' : `za ${n} dni`} <button data-a="usunstart" data-id="${q}" aria-label="Usuń start" style="padding:8px;vertical-align:middle">${i('x', 18)}</button>`); }).join('') : '<p class="m">Nie masz wpisanego żadnego startu. Przed głównym startem plan skróci treningi przez ostatnie sześć dni.</p>'}</div>
  </div>
  <div class="ka"><h3>Godziny w tygodniu</h3><div class="sl7">${tyg.map(([p, m]) => `<div class="${p === ponD(DZIS) ? 'akt' : ''}" style="height:${(m / mxT) * 100}%" title="${zakres(p)}: ${czasS(m)}"></div>`).join('')}</div><div class="osie">${tyg.map(([, m]) => `<span>${prz(m / 60)}</span>`).join('')}</div><p class="m" style="font-size:15px;margin-top:8px">Ostatnie 12 tygodni, bieżący jeszcze trwa.</p></div>
  <div class="ka"><h3>Rekordy w biegu</h3>${r.dystanse.map((x) => wiersz(x.nazwa, `${prz(x.km)} km, ${dataK(x.data)}${x.wznios > 1000 ? `, ${x.wznios} m w górę` : ''}`, `<span class="dl" style="font-size:25px">${zegarS(x.sek)}</span>`)).join('')}${wiersz('Najdłuższy bieg', dataK(r.najdluzszy.data), `<span class="dl" style="font-size:25px">${prz(r.najdluzszy.km)} km</span>`)}${wiersz('Najwięcej w górę', dataK(r.najwyzszy.data), `<span class="dl" style="font-size:25px">${r.najwyzszy.wznios} m</span>`)}</div>
  <div class="ka"><h3>Jak mocno trenujesz</h3>${st.map(([n, m]) => pasek('', n, hm(m), m / mxS)).join('')}<p class="m" style="font-size:15px;margin-top:12px">Ostatnie 4 tygodnie, według średniego tętna całego treningu. Dokładny podział pojawi się po połączeniu z Intervals.</p></div>
  <div class="ka" style="${KOMP() ? 'grid-column:span 2' : ''}"><h3>Rok 2026</h3>${[['Czas ruchu', `${Math.round(suma(rok, 'min') / 60)} h`], ['Treningi', rok.length], ['Bieg', `${Math.round(suma(rok.filter((g) => g.bieg), 'km'))} km`], ['W górę', `${suma(rok, 'up').toLocaleString('pl-PL')} m`], ['Kalorie', `${Math.round(suma(rok, 'kcal') / 1000)} tys.`]].map(([n, v]) => `<div class="rg"><span>${n}</span><b class="dl">${v}</b></div>`).join('')}<div style="margin-top:16px">${dy.map(([k, m]) => pasek(k, DYSC[k], `${Math.round(m / 60)} h`, m / dy[0][1])).join('')}</div></div></div></div>`;
};
const stRys = rysuj; rysuj = function (z) { policzForme(); const e = stos[stos.length - 1][0]; if (KOMP() && e === 'plan') { stRys(z); if (!$('.kal')) { rysujK(); } return; } if ($('#kal').innerHTML) { $('#kal').innerHTML = ''; } stRys(z); };
odswiez = function () { if ($('#kal').innerHTML) { rysujK(); } else { rysuj(true); } };
Object.assign(AK, {
  wybierz: (d) => { wybr = d; rysuj(true); }, tdzis: () => { msc = DZIS.slice(0, 7); wybr = DZIS; rysuj(); },
  dzient: (d) => { wybr = d; if (KOMP()) { stos = [['plan']]; $('#kal').innerHTML = ''; rysuj(); return; } idz('dzien', d); },
  przes: (d) => { const x = new Date(Date.UTC(+msc.slice(0, 4), +msc.slice(5) - 1 + Number(d), 1)).toISOString().slice(0, 7); if (x < POCZ.slice(0, 7) || x > KONIEC_PLANU.slice(0, 7)) { return; } msc = x; wybr = x === DZIS.slice(0, 7) ? DZIS : `${x}-01`; rysuj(true); },
  kskok: (d) => { const ks = $('.ksi'); const t = [...document.querySelectorAll('.kt7')]; const a = t.findIndex((e) => e.offsetTop + e.offsetHeight > ks.scrollTop + 60); const c = t[Math.max(0, Math.min(t.length - 1, a + 4 * d))]; ks.scrollTop = c.offsetTop - 38; },
  kalendarz: () => { stos = [['plan']]; rysuj(); },
});
let szerO = innerWidth; addEventListener('resize', () => { if (innerWidth !== szerO) { szerO = innerWidth; rysuj(true); } });

// Dzień oznaczony przez Tomka jako „Bez treningu”, z opcjonalnym powodem
const POWODY = ['Odpoczynek', 'Brak czasu', 'Trudna służba', 'Choroba', 'Ból'];
const bezDni = () => ust('bez-treningu', { dni: {} }).dni;
const bezT = (iso) => iso in bezDni() && !(GDN[iso] || []).length;
const bezKarta = (iso) => { const pw = bezDni()[iso]; return `<div class="ka bezk"><div class="h" style="font-size:24px">Bez treningu</div><p class="m" style="margin:4px 0 12px">${pw ? `Powód: ${pw.toLowerCase()}.` : 'Możesz dodać powód. Trafi do raportu.'}</p><div class="bezp">${POWODY.map((x) => `<button class="${x === pw ? 'akt' : ''}" data-a="bezpowod" data-id="${iso}" data-n="${x}">${x}</button>`).join('')}</div><button class="zm" data-a="bezcofnij" data-id="${iso}"><span>Cofnij oznaczenie</span></button></div>`; };
// Na Dziś pełny wybór tylko do kliknięcia powodu. Potem jeden wiersz; zmiana w rozpisce dnia (Plan).
const bezDzis = () => { const pw = bezDni()[DZIS]; return pw ? `<button class="zm" data-a="dzient" data-id="${DZIS}"><span>Bez treningu<small>${pw}, zapisane</small></span>${i('dal', 20)}</button>` : bezKarta(DZIS); };
const bezPrzycisk = (iso) => `<button class="zm" data-a="bez" data-id="${iso}"><span>${iso > DZIS ? 'Tego dnia nie trenuję' : 'Nie było treningu'}</span><i class="kwa"></i></button>`;
const bezZnak = (iso) => (bezT(iso) ? '<i class="bz"></i>' : '');
const zapBez = (dni) => { zapUst('bez-treningu', { dni }); odswiez(); };
Object.assign(AK, {
  bez: (d) => { if (stos.at(-1)[0] === 'trening') { stos.pop(); } zapBez({ ...bezDni(), [d]: '' }); },
  bezpowod: (d, b) => { zapBez({ ...bezDni(), [d]: bezDni()[d] === b.dataset.n ? '' : b.dataset.n }); komunikat('Zapisane'); },
  bezcofnij: (d) => { const n = { ...bezDni() }; delete n[d]; zapBez(n); },
});
const bezStDzien = dzienH; dzienH = function (iso) {
  if (bezT(iso)) { return `<div class="dg"><div class="h">${DNP[nrD(iso)]}, ${dataS(iso)}</div><p class="m">${KAL[iso] ? (KAL[iso].sl ? 'Służba' : 'Wolne') : ''}</p></div><div style="margin-top:14px">${bezKarta(iso)}</div>${KAL[iso] ? `<p class="m" style="margin:12px 4px">W planie było: ${KAL[iso].p.map((x) => T[x].n).join(', ')}</p>` : ''}`; }
  return bezStDzien(iso);
};
const bezStEkran = E.dzien; E.dzien = (iso) => (bezT(iso) ? `<div class="s">${gora('Rozpiska dnia')}<div class="dzh">${dzienH(iso)}</div></div>` : bezStEkran(iso));
const bezStForma = policzForme; policzForme = function () { const b = bezDni(); Object.entries(KAL).forEach(([k, d]) => { d.bez = k in b; }); bezStForma(); };
E.bez = E.dzien;
// Na ekranie treningu ten sam wybór, dla dnia, z którego trening został otwarty
const dzienTr = () => { const s = [...stos].reverse().find((x) => x[0] === 'dzien' || x[0] === 'plan' || x[0] === 'dzis'); return !s ? null : s[0] === 'dzien' ? s[1] : s[0] === 'plan' ? wybr : DZIS; };
const bezNaTr = (id, h) => { const d = dzienTr(); const k = d && KAL[d]; if (!k || (GDN[d] || []).length || !(k.p.includes(id) || (d === DZIS && polecany() === id))) { return h; } return h.replace('Zaczynam</button>', (x) => `${x}<!--bez-->`).replace(/(<!--bez-->.*?<\/div>)/s, (x) => `${x}<div style="margin-top:8px">${bezPrzycisk(d)}</div>`); };

// ---------- PEŁNA WERSJA: baza ćwiczeń, urazy, nauka, przepisy, jadłospis i zapis ----------
Object.entries({ przysiad: 'g,b', mostek: 'b,g', lydkis: 'b,g', wykrok: 'g,b', sklon: 'g', lydki: 'b,g', wioslo: 'w,r', podciag: 'w', twarz: 'w,r', walizka: 'g', mostek1: 'b,r', goblet: 'g,b', pallof: 'b', deska: 'b,r,w', wioslok: 'w,r', nadglowe: 'w' }).forEach(([c, t]) => { CW[c].tg = t.split(','); });
const PART = DANE.PART; const naSl = (n, a, b, c) => (n === 1 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c);
const CELE = { g: 'Góry i ultra', b: 'Bieg', r: 'Rower', w: 'Pływanie', m: 'Ruchomość', s: 'Rozciąganie', o: 'Rolowanie', k: 'Coś innego', x: 'Skoki i tempo' };
const GUMA = /guma/; const TYLKO_PRACA = /suwnica|brama|skrzynia/; const TYLKO_DOM = /kettlebell|piłka 8|poręcze/; const BEZ_SPRZ = /^(bez sprzętu|mata|ściana|krzesło|mata, ściana|ściana, mata|miękkie podłoże|schodek|podpora)$/;
const pasujeM = (c, sl) => !(sl ? TYLKO_DOM : TYLKO_PRACA).test(CW[c].sp); const naSluzbie = () => !!(KAL[DZIS] && KAL[DZIS].sl);
const zbior = (l) => new Set(l || []);

// ----- Odczyt zapisanych rzeczy -----
let ulub = { prz: [], cw: [], ...ust('ulubione', {}) }; let nauka = ust('nauka', {}); let urazy = ust('urazy', {}); let lod = zbior(ust('lodowka', { l: [] }).l);
const KROK_KG = (c) => (/suwnica|brama/.test(CW[c].sp) ? 2.5 : /hant|ciężar/.test(CW[c].sp) ? 1 : 0); const KG0 = { ...KG };
Object.keys(CW).forEach((c) => { if (KG0[c] === undefined) { KG0[c] = /kettlebell/.test(CW[c].sp) ? 16 : /piłka 8/.test(CW[c].sp) ? 8 : /hant|ciężar/.test(CW[c].sp) ? (/lekki/.test(CW[c].sp) ? 2 : 6) : /brama/.test(CW[c].sp) ? 10 : undefined; } });
['goblet', 'wioslok', 'walizka'].forEach((c) => { KG0[c] = 16; });
const histKg = (c) => Magazyn.lista('ciezar').filter((x) => x.dane.cw === c).reverse();
function wczytajKg() { Object.keys(KG).forEach((c) => { delete KG[c]; }); Object.entries(KG0).forEach(([c, v]) => { if (v !== undefined) { KG[c] = v; } }); Magazyn.lista('ciezar').reverse().forEach(({ dane: x }) => { if (CW[x.cw]) { KG[x.cw] = Math.max(0, x.kg + (x.czysto ? KROK_KG(x.cw) : 0) - (x.mniej ? KROK_KG(x.cw) : 0)); } }); }

const GARMIN = [...DANE.GAR]; const TRG = [...DANE.TR]; const ikT = (id, r) => (T[id] ? IKT(id) : { sila: 'sila', mob: 'mob' }[r] || 'serce');
// Trening zapisany w aplikacji znika z listy, gdy ten sam przyszedł z zegarka
function przelicz() {
  const moje = Magazyn.lista('trening').map((x) => ({ d: x.data, g: x.dane.godz || '', n: x.dane.nazwa || (T[x.dane.typ] || {}).n || 'Trening', min: x.dane.min || 0, km: x.dane.km || 0, hr: x.dane.tetno || 0, hm: 0, up: x.dane.wznios || 0, bieg: 0, kcal: 0, te: 0, ty: '', rola: { sila: 'sila', mob: 'mob' }[x.dane.rola] || 'baza', ik: x.dane.ik || ikT(x.dane.typ, x.dane.rola), app: x.id }))
    .filter((x) => x.d <= DZIS).map((x) => ({ ...x, pkt: Forma.punkty({ min: x.min, tetno: 0, rola: x.rola }) })).filter((x) => !GARMIN.some((g) => g.d === x.d && g.ik === x.ik && Math.abs(g.min - x.min) <= Math.max(15, g.min * 0.4)));
  DANE.GAR = [...GARMIN, ...moje].sort((a, b) => (a.d + a.g < b.d + b.g ? -1 : 1)); Object.keys(GDN).forEach((k) => { delete GDN[k]; }); DANE.GAR.forEach((g) => { (GDN[g.d] = GDN[g.d] || []).push(g); });
  DANE.TR = [...TRG, ...moje.map((x) => ({ data: x.d, min: x.min, sek: x.min * 60, km: 0, tetno: 0, wznios: 0, rola: x.rola, bieg: false }))]; PRZEB = Forma.przebieg(DANE.TR, dd(DZIS, -1)); RANO = Forma.komentarz(DZIS, DANE.NOCE, DANE.TR); wczytajKg(); policzForme();
}

// ----- Plan: zapisujemy tylko dni inne niż w planie podstawowym -----
const opisT = (id) => { const t = T[id]; return t.baz ? [t.baz, t.min, { ...(t.s && t.s !== T[t.baz].s ? { s: t.s } : {}), ...(t.lzej ? { lzej: 1 } : {}) }] : [id]; };
const zOpisu = ([id, min, o]) => (T[id] ? (min ? w(id, min, o) : id) : null); const opisD = (d) => JSON.stringify({ sl: d.sl, p: d.p.map(opisT), z: d.z && opisT(d.z), k: d.k && opisT(d.k), byl: d.byl && d.byl.map(opisT) });
let wzorPlanu = {};
// Służby: stały rytm co 3 dni od PLAN_OD (przes = przesunięcie), a wyjątki tylko ręcznie.
// Przykład: { przes: 0, zmiany: { '2026-12-30': 'wolna', '2027-01-04': 'dodana' } }
const GRAFIK_OD = '2026-12-27'; // od tego dnia dawne, przypadkowe zapisy „bez służby” się nie liczą
const grafik = () => ({ przes: 0, zmiany: {}, ...ust('sluzby', {}) });
function slWgGrafiku(iso) {
  const z = grafik().zmiany[iso]; if (z) { return z === 'dodana'; }
  const o = ust('plan', { dni: {} }).dni[iso]; if (iso < GRAFIK_OD && KAL[iso].dyz && o && o.sl === false && o.byl) { return false; }
  return KAL[iso].dyz;
}
// Trening zapisany dla dnia wolnego nie nadaje się na służbę i odwrotnie
const slPasuje = (iso, o) => o.sl === slWgGrafiku(iso);
function wczytajPlan() {
  zbudujKal(grafik().przes); wzorPlanu = Object.fromEntries(Object.entries(KAL).map(([k, d]) => [k, opisD(d)])); starty = ust('starty', { l: [] }).l; starty.forEach(wpiszStart);
  Object.entries(ust('plan', { dni: {} }).dni).forEach(([iso, o]) => { if (!KAL[iso]) { return; } const p = o.p.map(zOpisu).filter(Boolean); if (p.length && slPasuje(iso, o)) { Object.assign(KAL[iso], { p, z: o.z && zOpisu(o.z), k: o.k && zOpisu(o.k), byl: o.byl && o.byl.map(zOpisu).filter(Boolean) }); } });
  Object.keys(KAL).forEach((iso) => { const d = KAL[iso]; const sl = slWgGrafiku(iso); if (d.sl !== sl) { d.sl = sl; dopasuj(d); } });
}
function zapiszPlan() { const dni = { ...ust('plan', { dni: {} }).dni }; Object.entries(KAL).forEach(([k, d]) => { const o = opisD(d); if (o !== wzorPlanu[k]) { dni[k] = JSON.parse(o); } else { delete dni[k]; } }); zapUst('plan', { dni }); }
const stOdsw = odswiez; odswiez = function () { zapiszPlan(); stOdsw(); };

// ----- Jadłospis: obiad na 2-3 dni, reszta codziennie inna -----
const PORY = [['8:00', 'Śniadanie'], ['13:00', 'Obiad'], ['16:00', 'Przekąska'], ['19:00', 'Kolacja'], ['21:30', 'Przekąska']]; const CEL_B = 130;
const wTyp = (t) => Object.keys(PRZ).filter((x) => PRZ[x].ty === t); const przepl = (l, k) => l.map((_, n) => l[(n * k) % l.length]); // k bez wspólnego dzielnika z długością
const nwd = (a, b) => (b ? nwd(b, a % b) : a); const rozrzuc = (l) => { let k = 7; while (nwd(k, l.length) > 1) { k += 2; } return przepl(l, k); };
// Do jadłospisu trafiają tylko szybkie dania. Dłuższe czekają w przepisach.
const minP = (x) => parseInt(PRZ[x].czas, 10); const LIMIT = { s: 10, o: 15, k: 12, p: 5 }; const szyb = (t) => rozrzuc(wTyp(t).filter((x) => minP(x) <= LIMIT[t])); const KOL = { s: szyb('s'), o: szyb('o'), k: szyb('k'), p: szyb('p') };
const OBIADY = KOL.o.flatMap((x) => Array(Math.min(3, PRZ[x].porcje)).fill(x)); const MENU_P = {}; const UZYTE = {}; const MIN_KCAL = 2150;
// Dni układamy po kolei: najpierw danie najdłużej nieużywane, a zestaw ma dać dość białka i kalorii
function ulozDzien(iso, n) {
  const d = KAL[iso]; const r = d && bezT(iso) ? 'mob' : d ? T[d.p[0]].r : 'baza'; const bl = d && d.sl; const kol = (t) => [...KOL[t]].sort((x, y) => (UZYTE[x] ?? -999) - (UZYTE[y] ?? -999)); const s = kol('s')[0]; const o = OBIADY[n % OBIADY.length];
  const k = kol('k').filter((x) => !bl || PRZ[x].tg.some((t) => ['pudelko', 'szybkie'].includes(t))).slice(0, 8); const p = kol('p').slice(0, 11); const p1 = ['dlugi', 'mocny'].includes(r) ? kol('p').filter((x) => PRZ[x].tg.includes('przed')).slice(0, 3) : p.slice(0, 4); let naj = null;
  k.forEach((kk, a) => p1.forEach((x, b) => p.forEach((y, c) => { if (x === y) { return; } const l = [s, o, x, kk, y]; const bi = l.reduce((q, z) => q + PRZ[z].bialko, 0); const kc = l.reduce((q, z) => q + PRZ[z].kcal, 0); const w2 = a + b + c + Math.max(0, CEL_B - bi) * 10 + Math.max(0, MIN_KCAL - kc) / 4; if (!naj || w2 < naj[0]) { naj = [w2, l]; } })));
  naj[1].forEach((x) => { UZYTE[x] = n; }); return naj[1];
}
function menuPlan(iso) { const ile = Math.max(0, Math.round((Date.parse(iso) - Date.parse(PLAN_OD)) / DOBA)); for (let n = 0; n <= ile; n += 1) { const x = dd(PLAN_OD, n); if (!MENU_P[x]) { MENU_P[x] = ulozDzien(x, n); } } return MENU_P[dd(PLAN_OD, ile)]; }
const menuNa = (iso) => { const m = dzien(iso).menu; return PORY.map(([g, r], n) => [g, r, m && PRZ[m[n]] ? m[n] : menuPlan(iso)[n]]); };
let jIso = DZIS; const zjedzone = (iso) => zbior(dzien(iso).zjedz);
function wczytajDzien() { const d = dzien(DZIS); forma = d.forma || 'srednio'; dzisId = d.wybrany ? zOpisu(d.wybrany) : null; menu = menuNa(DZIS); zjedz = zjedzone(DZIS); }
const sumaM = (m, k) => m.reduce((s, x) => s + PRZ[x[2]][k], 0); const razemJ = (iso) => { const m = menuNa(iso); const z = zjedzone(iso); const po = dzien(iso).poza || []; return { zk: sumaM(m.filter((_, n) => z.has(n)), 'kcal') + po.reduce((s, x) => s + x.kcal, 0), zb: sumaM(m.filter((_, n) => z.has(n)), 'bialko') + po.reduce((s, x) => s + x.b, 0), k: sumaM(m, 'kcal') + po.reduce((s, x) => s + x.kcal, 0), b: sumaM(m, 'bialko') + po.reduce((s, x) => s + x.b, 0), po }; };

// ----- Treningi po urazach powstają z opisów etapów -----
Object.entries(URAZY).forEach(([u, x]) => x.e.forEach((e, n) => { const daw = Object.fromEntries(e[2]); T[`uraz_${u}_${n}`] = { n: `${x.n}: ${e[0].toLowerCase()}`, r: 'mob', min: Math.max(8, e[2].length * 4), f: 'laka', po: `${e[1][0].toUpperCase()}${e[1].slice(1)}. ${x.o}`, cw: e[2].map((q) => q[0]), daw, wer: 1 }; }));

const chip = (l, akt, a) => `<div class="poz chp"><div class="zn" style="flex-wrap:nowrap">${l.map(([k, n]) => `<button class="${akt === k ? 'akt' : ''}" data-a="${a}" data-id="${k}" aria-pressed="${akt === k}">${n}</button>`).join('')}</div></div>`;
const wCw = (c, dod = '') => `<button class="rz" data-a="cwicz" data-id="${c}">${obrazCw(c)}<span class="sr"><b>${CW[c].nazwa}</b><span class="m">${dod || CW[c].dawka}</span></span>${i('dal', 20)}</button>`;
const wT = (id) => kartaPlan(id, `data-a="trening" data-id="${id}"`); const kaf = (a, id, t, o, ik) => `<button class="kaf" data-a="${a}" data-id="${id}">${i(ik, 26)}<b>${t}</b><small>${o}</small></button>`;
IK.uraz = '<path d="m6.500 17.500 11-11M4.500 13.500l6 6a3 3 0 0 0 4.200 0l4.800-4.800a3 3 0 0 0 0-4.200l-6-6a3 3 0 0 0-4.200 0L4.500 9.300a3 3 0 0 0 0 4.200z"/>'; IK.nauka = '<circle cx="12" cy="4.500" r="2"/><circle cx="5" cy="9" r="2"/><circle cx="19" cy="9" r="2"/><path d="M6 14c0 3.500 2.500 6 6 6s6-2.500 6-6"/>'; IK.gwia = '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z"/>';

// ----- Baza ćwiczeń -----
let bz = { q: '', p: 'wszystkie', m: 'wszedzie', c: 'wszystkie' };
function bazaL() {
  const q = bezOg(bz.q).split(/\s+/).filter(Boolean); const l = Object.keys(CW).filter((c) => { const x = CW[c]; const tx = bezOg(`${x.nazwa} ${x.sp} ${x.opis} ${x.part.map((p) => PART[p]).join(' ')} ${x.tg.map((t) => CELE[t] || '').join(' ')}`); return (bz.p === 'wszystkie' || x.part.includes(bz.p)) && (bz.c === 'wszystkie' || (bz.c === 'ulub' ? ulub.cw.includes(c) : x.tg.includes(bz.c))) && ({ wszedzie: true, dom: !TYLKO_PRACA.test(x.sp), praca: !TYLKO_DOM.test(x.sp), bez: BEZ_SPRZ.test(x.sp), guma: GUMA.test(x.sp), kettle: /kettlebell/.test(x.sp) })[bz.m] && q.every((s) => tx.includes(s.length > 5 ? s.slice(0, -1) : s)); });
  const gr = {}; l.forEach((c) => { const k = bz.p === 'wszystkie' ? CW[c].part[0] : bz.p; (gr[k] = gr[k] || []).push(c); });
  return `<p class="m" style="margin:14px 4px 0">${l.length} ${naSl(l.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}</p>${Object.keys(PART).filter((k) => gr[k]).map((k) => `<div class="h h2" style="margin-top:20px">${PART[k]}</div><div class="siat">${gr[k].map((c) => wCw(c)).join('')}</div>`).join('') || '<p style="margin:10px 4px">Nic tu nie pasuje. Zdejmij jeden z filtrów.</p>'}`;
}
E.baza = () => `<div class="s szer"><div class="h h1" style="margin:0 2px 14px">Ćwiczenia</div><div class="kafy">${kaf('idz', 'wybor', 'Treningi', `${Object.values(T).filter((t) => !t.wer).length} gotowych`, 'zeg')}${kaf('gumy', 'guma', 'Z gumami', `${Object.keys(T).filter((t) => !T[t].wer && zeSprz(t, 'guma')).length} treningów`, 'mob')}${kaf('gumy', 'kettle', 'Z kettlebell', `${Object.keys(T).filter((t) => !T[t].wer && zeSprz(t, 'kettle')).length} treningów`, 'sila')}${AK.wyzwania ? kaf('wyzwania', '', 'Wyzwania', 'Podbiegi na bieżni', 'gory') : ''}${kaf('idz', 'urazy', 'Po urazie', `${Object.keys(URAZY).length} miejsc, po 3 etapy`, 'uraz')}${kaf('idz', 'nauki', 'Nauka', 'Żonglerka, stanie na rękach', 'nauka')}</div>
  <label class="szuk">${i('szuk')}<input data-sz="baza" type="search" placeholder="Szukaj, np. łydka, kettlebell" value="${esc(bz.q)}" autocomplete="off"></label>${chip([['wszystkie', 'Całe ciało'], ...Object.entries(PART).filter(([k]) => k !== 'ca')], bz.p, 'bzp')}${bzF || bz.m !== 'wszedzie' || bz.c !== 'wszystkie' ? `${chip([['wszedzie', 'Dowolny sprzęt'], ['dom', 'W domu'], ['praca', 'W pracy'], ['bez', 'Bez sprzętu'], ['guma', 'Z gumami'], ['kettle', 'Z kettlebell']], bz.m, 'bzm')}${chip([['wszystkie', 'Każdy cel'], ...Object.entries(CELE), ['ulub', 'Ulubione']], bz.c, 'bzc')}` : '<button class="filtr" data-a="filtry">Filtry: sprzęt i cel</button>'}<div data-w="baza">${bazaL()}</div></div>`;
function wykresC(c) {
  const l = histKg(c).slice(-12); if (!l.length) { return '<p class="m" style="margin:0 4px">Po pierwszym treningu zobaczysz tu swoje ciężary.</p>'; }
  const v = l.map((x) => x.dane.kg); const mx = Math.max(...v); const mn = Math.min(...v); const x = (n) => (l.length === 1 ? 177 : 14 + (n / (l.length - 1)) * 326); const y = (k) => 100 - ((k - mn) / (mx - mn || 1)) * 80;
  return `<div class="ka"><div class="w mz"><span class="m">Ostatnio, ${dataS(l.at(-1).data)}</span><b class="dl" style="font-size:30px">${prz(v.at(-1))} kg</b></div><svg viewBox="0 0 354 114" style="width:100%" role="img" aria-label="Ciężary od ${prz(v[0])} do ${prz(v.at(-1))} kg"><polyline points="${v.map((k, n) => `${x(n)},${y(k)}`).join(' ')}" fill="none" stroke="var(--akc)" stroke-width="3"/>${v.map((k, n) => `<circle cx="${x(n)}" cy="${y(k)}" r="4.500" fill="var(--akc)"/>`).join('')}</svg><p class="m">Następnym razem ${prz(KG[c])} kg. Rekord ${prz(mx)} kg.</p></div>`;
}
E.cwicz = (id) => {
  const c = CW[id]; const u = ulub.cw.includes(id); const pod = Object.keys(CW).filter((x) => x !== id && CW[x].part[0] === c.part[0]).slice(0, 5); const ma = (dzien(DZIS).dodatki || []).includes(id);
  return `<div class="s">${gora('Ćwiczenie', `<button class="ko ${u ? 'zazn' : ''}" data-a="ulubcw" data-id="${id}" aria-label="Ulubione" aria-pressed="${u}">${i('gwia')}</button>`)}<div class="rys">${duzeCw(id, '250px')}</div><div class="h h1" style="margin:18px 4px 10px;font-size:33px">${c.nazwa}</div><div class="zn" style="margin-bottom:14px">${c.part.map((p) => `<button data-a="dopart" data-id="${p}">${PART[p]}</button>`).join('')}</div><p style="margin:0 4px">${c.opis}</p>
  <div class="ka" style="margin:16px 0"><div class="rg"><span>Ile</span><b>${c.dawka}</b></div><div class="rg"><span>Sprzęt</span><b>${c.sp}</b></div>${c.lz ? `<div class="rg"><span>Łatwiej</span><b class="pr">${c.lz}</b></div>` : ''}${c.tr ? `<div class="rg"><span>Trudniej</span><b class="pr">${c.tr}</b></div>` : ''}</div><button class="cz ${ma ? '' : 'kol'}" data-a="dodaj" data-id="${id}">${ma ? 'Usuń z dzisiejszego treningu' : 'Dodaj do dzisiejszego treningu'}</button>
  <div class="h h2">Jak zrobić</div><ol class="kr">${c.jak.map((x, n) => `<li><span class="n">${n + 1}</span><span>${x}</span></li>`).join('')}</ol>${czuc(c)}<div class="h h2">Tego unikaj</div><ul class="kr">${c.nie.map((x) => `<li><span class="n">${i('x', 22)}</span><span>${x}</span></li>`).join('')}</ul>${KROK_KG(id) ? `<div class="h h2">Twoje ciężary</div>${wykresC(id)}` : ''}${pod.length ? `<div class="h h2">Na tę samą partię</div>${pod.map((x) => wCw(x)).join('')}` : ''}</div>`;
};

// ----- Wybór treningu -----
let wb = { r: 'wszystkie', m: 'kazdy', s: 'kazdy' };
// Kategoria sprzętu wynika z ćwiczeń: wystarczy, że większość używa gumy albo kettla
const SPT = { guma: GUMA, kettle: /kettlebell/ }; const zeSprz = (id, s) => { const c = T[id].cw; return s === 'kazdy' || (!!c && (s === 'bez' ? c.every((x) => BEZ_SPRZ.test(CW[x].sp)) : c.filter((x) => SPT[s].test(CW[x].sp)).length >= c.length / 2)); };
E.wybor = () => { const l = Object.keys(T).filter((id) => !T[id].wer && (wb.r === 'wszystkie' || T[id].r === wb.r) && zeSprz(id, wb.s) && ({ kazdy: 1, k: T[id].min <= 20, s: T[id].min > 20 && T[id].min <= 45, d: T[id].min > 45 })[wb.m]); return `<div class="s szer">${gora('Wybierz trening')}${chip([['kazdy', 'Dowolny sprzęt'], ['guma', 'Z gumami'], ['kettle', 'Z kettlebell'], ['bez', 'Bez sprzętu']], wb.s, 'wbs')}${chip([['wszystkie', 'Wszystkie'], ...Object.entries(ROLE)], wb.r, 'wbr')}${chip([['kazdy', 'Dowolny czas'], ['k', 'Do 20 min'], ['s', '20-45 min'], ['d', 'Ponad 45 min']], wb.m, 'wbm')}<div class="siat" style="margin-top:14px">${l.map(wT).join('') || '<p>Nie ma takiego treningu. Zmień czas albo rodzaj.</p>'}</div></div>`; };

// Trzy propozycje do treningu: coś innego, słabe miejsce, pod sport. Codziennie inne.
const PARTIE_URAZU = { lokiec: ['bc', 'tr'], ledzwie: ['dp', 'tu'], kolano: ['ud'], pasmo: ['ud'], achilles: ['ly'], rozciegno: ['ly'], kostka: ['ly'], tyluda: ['tu'], lydka: ['ly'], pachwina: ['bi'], bark: ['ba', 'kl'], szyja: ['pl'] };
function propozycje(id) {
  const t = T[id]; const n = Math.round(Date.parse(DZIS) / DOBA); const zaj = new Set((t.cw || []).flatMap((c) => CW[c].part.slice(0, 1))); const zle = new Set(Object.keys(urazy).flatMap((u) => PARTIE_URAZU[u] || [])); const wz = [];
  const sport = { bieg: 'b', gory: 'g', rower: 'r', woda: 'w' }[IKT(id)] || 'g'; const bierz = (f, prz2) => { const l = Object.keys(CW).filter((c) => !(t.cw || []).includes(c) && !wz.some((x) => x[0] === c || CW[x[0]].part[0] === CW[c].part[0]) && pasujeM(c, naSluzbie()) && !CW[c].part.some((p) => zle.has(p)) && f(CW[c])); const l2 = l.filter((c) => !zaj.has(CW[c].part[0])); const q = l2.length ? l2 : l; return q.length ? q[(n * prz2) % q.length] : null; };
  [['Coś innego', (c) => c.tg.includes('k'), 5], ['Na biodra i górę pleców', (c) => c.tg.includes('m') && c.part.some((p) => ['bi', 'pl'].includes(p)), 3], [`Pod ${{ b: 'bieganie', g: 'góry', r: 'rower', w: 'pływanie' }[sport]}`, (c) => c.tg.includes(sport) && !c.tg.some((x) => 'mso'.includes(x)), 7]].forEach(([o, f, k]) => { const c = bierz(f, k); if (c) { wz.push([c, o]); } }); return wz;
}
const jestDod = () => (dzien(DZIS).dodatki || []).filter((c) => CW[c]); const wDod = ([c, o]) => `<div class="rz dod"><button data-a="cwicz" data-id="${c}">${obrazCw(c)}<span class="sr"><span class="m">${o}</span><b>${CW[c].nazwa}</b><span class="m">${CW[c].dawka}</span></span></button><button class="ko ${jestDod().includes(c) ? 'zazn' : ''}" data-a="dodaj" data-id="${c}" aria-label="${jestDod().includes(c) ? 'Usuń' : 'Dodaj'}: ${CW[c].nazwa}">${i(jestDod().includes(c) ? 'ok' : 'plus')}</button></div>`;
E.trening = (id) => {
  const t = T[id]; const dod = jestDod().filter((c) => !(t.cw || []).includes(c)); const s = t.cw ? t.cw.reduce((a, c) => a + serie(c, t.s || 0, t).ile, 0) : 0; const pr = propozycje(id); const ur = id.startsWith('uraz_');
  return `<div class="s" style="padding-top:0"><div class="kt ${t.mono ? 'mono na' : 'cien'}" style="height:250px;border-radius:0 0 26px 26px;margin:0 -16px 18px;width:auto"><img src="${FOTO[t.f] || FOTO.laka}" alt="" ${t.mono ? 'style="top:-6px;height:200px"' : ''}><div class="tr" style="padding:54px 20px 20px"><div class="w mz"><button class="ko" data-a="wroc" aria-label="Wróć">${i('wst')}</button><button class="ko" data-a="idz" data-id="wybor" aria-label="Zamień">${i('zam')}</button></div><div><div class="h" style="font-size:${t.n.length > 18 ? 32 : 42}px">${t.n}</div><p style="font-weight:600;margin-top:8px">${t.po}</p></div></div></div>
  <div class="ka"><div class="w" style="gap:22px;margin-bottom:12px">${[[hm(t.min), 'h'], [pktPlan(id), 'pkt'], ...(t.cw ? [[t.cw.length, naSl(t.cw.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')], [s, naSl(s, 'seria', 'serie', 'serii')]] : [])].map(([a, b]) => `<span><b class="dl" style="font-size:30px;line-height:1">${a}</b> ${b}</span>`).join('')}</div>${profil(id, 'du')}</div><div class="w" style="gap:8px"><button class="cz kol" data-a="start" data-id="${id}">${i('gra', 22)}Zaczynam</button>${ur ? '' : `<button class="ko" style="width:54px;height:54px" data-a="odloz" aria-label="Odłóż">${i('odl')}</button>`}</div>
  ${t.cw ? `${t.r === 'mob' ? '' : '<div class="h h2">Rozgrzewka, 10 minut</div><div class="rz lew"><span class="sr"><b>Szybki marsz lub airbike, 6 min</b><span class="m">Potem koci grzbiet, wykrok z ręką w górze, przysiad i wspięcie na palce</span></span></div>'}<div class="h h2">${t.r === 'mob' ? 'Ćwiczenia' : 'Część główna'}</div>${t.r === 'mob' ? '' : '<p class="m" style="margin:-4px 4px 12px">Przerwy to active rest: przez pierwsze 30 sekund robisz proste ćwiczenie mobilności, aktywacji bioder, otwierania klatki albo core, nie siłowe. Potem dwa wdechy nosem, jeden po drugim, i długi wydech ustami.</p>'}${t.cw.map((c) => wCw(c, t.daw ? t.daw[c] : `${ileS(t, c)}${maKg(c) ? `, ${kgS(t, c)}` : ''}${naKazda(c)}`) + (t.r === 'mob' ? '' : `<p class="akw">W przerwach: ${[0, 1].map((n) => CW[wypelniacz(c, n)].nazwa.toLowerCase()).join(' albo ')}</p>`)).join('')}${t.r === 'mob' ? '' : '<div class="h h2">Schłodzenie, 8 minut</div><div class="rz lew"><span class="sr"><b>Czwórka, wykrok na kolanie i wolny oddech</b><span class="m">Rozciąganie po minucie na stronę, potem 4 minuty oddechu</span></span></div>'}` : `<div class="h h2">Przebieg</div>${(t.etl || t.et).map((e) => `<div class="rz lew" style="min-height:64px"><b class="num" style="font-size:26px;min-width:48px;color:var(--akc)">${e[1]}</b><span class="sr"><b>${e[0]}</b>${e[3] ? `<span class="m">${e[3]}</span>` : ''}</span></div>`).join('')}`}
  ${ur ? '' : `<div class="h h2">Dorzuć coś innego</div>${pr.map(wDod).join('')}${dod.filter((c) => !pr.some((x) => x[0] === c)).map((c) => wDod([c, 'Dodane przez Ciebie'])).join('')}<button class="zm" data-a="idz" data-id="baza"><span>Wybierz z całej bazy</span>${i('dal', 20)}</button>`}</div>`;
};

// ----- Po urazie -----
E.urazy = () => { const a = Object.keys(urazy).filter((u) => URAZY[u]); const r = (u) => `<button class="rz lew" data-a="uraz" data-id="${u}"><span class="sr"><b>${URAZY[u].n}</b><span class="m">${urazy[u] ? `Etap ${urazy[u].e + 1}: ${URAZY[u].e[urazy[u].e][0].toLowerCase()}, od ${dataS(urazy[u].od)}` : URAZY[u].o}</span></span>${i('dal', 20)}</button>`; return `<div class="s">${gora('Po urazie')}<p style="margin:0 4px 16px">Ogólne ćwiczenia w trzech etapach. Nie zastąpią badania, dlatego przy każdym miejscu jest lista objawów, z którymi trzeba iść do lekarza.</p>${a.length ? `<div class="h h2" style="margin-top:0">W trakcie</div>${a.map(r).join('')}<div class="h h2">Pozostałe</div>` : ''}${Object.keys(URAZY).filter((u) => !urazy[u]).map(r).join('')}</div>`; };
E.uraz = (u) => {
  const x = URAZY[u]; const s = urazy[u]; const akt = s ? s.e : 0;
  return `<div class="s">${gora('Po urazie')}<div class="h h1" style="margin:0 4px 8px">${x.n}</div><p style="margin:0 4px 14px">${x.o}</p><div class="ka ost"><h3>Kiedy do lekarza</h3><p>${x.lekarz}</p></div><div class="ka"><h3>Zasady</h3><ul class="kr">${ZASADY_BOLU.map((z, n) => `<li><span class="n">${n + 1}</span><span>${z}</span></li>`).join('')}</ul></div><div class="ka"><h3>Bieganie</h3><p>${x.biegaj}</p></div>
  ${x.e.map((e, n) => `<div class="ka ${s && n === akt ? 'akte' : ''}"><h3>${n + 1}. ${e[0]}<span class="m" style="font-size:15px;font-weight:500">${s && n < akt ? 'za Tobą' : e[1]}</span></h3>${e[2].map(([c, d]) => wCw(c, d)).join('')}<p style="margin-top:12px"><b>Dalej, gdy:</b> ${e[3]}</p>${s && n === akt ? `<button class="cz kol" style="margin-top:14px" data-a="trening" data-id="uraz_${u}_${n}">Ćwicz ten etap</button><button class="cz" style="margin-top:8px;background:var(--ink);box-shadow:none" data-a="urazdalej" data-id="${u}">${n === 2 ? 'Wszystko w porządku, kończę' : 'Warunek spełniony, idę dalej'}</button>` : ''}</div>`).join('')}${s ? `<button class="zm" data-a="urazstop" data-id="${u}"><span>Przerwij ten program</span></button>` : `<button class="cz kol" data-a="urazstart" data-id="${u}">Zaczynam od etapu 1</button>`}</div>`;
};

// ----- Nauka umiejętności -----
const krokN = (u) => Math.min((nauka[u] || { krok: 0 }).krok, NAUKA[u].k.length); const wNauka = (u) => { const x = NAUKA[u]; const k = krokN(u); return `<button class="rz" data-a="nauka" data-id="${u}">${obrazCw(x.k[Math.min(k, x.k.length - 1)][1])}<span class="sr"><b>${x.n}</b><span class="m">${k === x.k.length ? 'Umiesz' : nauka[u] ? `Krok ${k + 1} z ${x.k.length}: ${x.k[k][0].toLowerCase()}` : `${x.k.length} ${naSl(x.k.length, 'krok', 'kroki', 'kroków')}`}</span></span>${i(k === x.k.length ? 'ok' : 'dal', 20)}</button>`; };
E.nauki = () => `<div class="s">${gora('Nauka')}<p style="margin:0 4px 16px">Wybierz jedną lub dwie rzeczy naraz. Krótkie próby kilka razy w tygodniu uczą szybciej niż jedna długa.</p>${Object.keys(NAUKA).map(wNauka).join('')}</div>`;
E.nauka = (u) => {
  const x = NAUKA[u]; const k = krokN(u); const w2 = (nauka[u] || { wyniki: [] }).wyniki; const ak = x.k[k];
  return `<div class="s">${gora('Nauka')}<div class="h h1" style="margin:0 4px 8px">${x.n}</div><p style="margin:0 4px 14px">${x.o}</p><div class="ka"><div class="rg"><span>Potrzebujesz</span><b class="pr">${x.potrzeba}</b></div></div>${ak ? `<div class="rys">${duzeCw(ak[1], '230px')}</div><div class="ka akte" style="margin-top:12px"><h3>Krok ${k + 1}: ${ak[0]}</h3><p>${ak[2]}</p><ol class="kr" style="margin-top:8px">${CW[ak[1]].jak.map((q, n) => `<li><span class="n">${n + 1}</span><span>${q}</span></li>`).join('')}</ol><form data-f="wynik" data-id="${u}" class="w" style="margin-top:12px"><label style="flex:1"><span class="m" style="display:block;margin-bottom:4px">Najlepszy wynik dzisiaj, ${x.s}</span><input class="inp" name="v" type="number" min="0" max="5000" inputmode="numeric" required></label><button class="cz kol" style="flex:none;width:120px;align-self:flex-end">Zapisz</button></form><p class="m" style="margin-top:8px">Do następnego kroku potrzebujesz ${ak[3]}.</p></div>` : '<div class="ka akte"><h3>Wszystkie kroki za Tobą</h3><p>Powtórz raz w tygodniu, żeby nie zapomnieć.</p></div>'}
  <div class="h h2">Cała droga</div><div class="ka">${x.k.map((q, n) => `<div class="rg"><span><b>${n + 1}. ${q[0]}</b><small>${q[2]}</small></span>${n < k ? ptak : ''}</div>`).join('')}</div>${w2.length ? `<div class="h h2">Twoje wyniki</div><div class="ka">${[...w2].reverse().slice(0, 12).map(([d, v, n]) => `<div class="rg"><span>${dataS(d)}<small>${x.k[n][0]}</small></span><b class="dl">${v}</b></div>`).join('')}</div>` : ''}${k ? `<button class="zm" data-a="naukawroc" data-id="${u}"><span>Wróć o jeden krok</span></button>` : ''}</div>`;
};

// ----- Jedzenie -----
const FPRZ = { wszystkie: ['Wszystkie', () => true], m5: ['Do 5 minut', (p) => parseInt(p.czas, 10) <= 5], m10: ['Do 10 minut', (p) => parseInt(p.czas, 10) <= 10], szybkie: ['Do 15 minut', (p) => parseInt(p.czas, 10) <= 15], s: ['Śniadania', (p) => p.ty === 's'], o: ['Obiady', (p) => p.ty === 'o'], k: ['Kolacje', (p) => p.ty === 'k'], p: ['Przekąski', (p) => p.ty === 'p'], bialko: ['Dużo białka', (p) => p.bialko >= 40], pudelko: ['Do pudełka', (p) => p.tg.includes('pudelko')], przed: ['Przed treningiem', (p) => p.tg.includes('przed')], ryba: ['Ryby', (p) => p.tg.includes('ryba')], straczki: ['Strączki', (p) => p.tg.includes('straczki')], zupa: ['Zupy', (p) => p.tg.includes('zupa')], slodkie: ['Słodkie', (p) => p.tg.includes('slodkie')], mrozenie: ['Do zamrożenia', (p) => p.tg.includes('mrozenie')], ulub: ['Ulubione', (p, id) => ulub.prz.includes(id)] };
let pf = 'wszystkie'; let pq = ''; const wPrz = (id, dod = '', akcja = 'przepis', n = '') => `<button class="rz" data-a="${akcja}" data-id="${id}" ${n !== '' ? `data-n="${n}"` : ''}>${obraz(PZD[id])}<span class="sr"><b>${PRZ[id].nazwa}</b><span class="m">${dod || `${PRZ[id].czas}, ${PRZ[id].kcal} kcal, ${PRZ[id].bialko} g białka`}</span></span></button>`;
const przL = () => { const q = bezOg(pq).split(/\s+/).filter(Boolean); const l = Object.entries(PRZ).filter(([id, p]) => FPRZ[pf][1](p, id) && q.every((s) => bezOg(`${p.nazwa} ${p.skladniki.map((x) => x.co).join(' ')}`).includes(s.length > 5 ? s.slice(0, -1) : s))).sort((a, b) => minP(a[0]) - minP(b[0])); return `<p class="m" style="margin:14px 4px 10px">${l.length} ${naSl(l.length, 'przepis', 'przepisy', 'przepisów')}, najszybsze na górze</p><div class="siat">${l.map(([id]) => wPrz(id)).join('')}</div>`; };
E.przepisy = () => `<div class="s szer">${gora('Przepisy')}<label class="szuk">${i('szuk')}<input data-sz="prz" type="search" placeholder="Szukaj dania lub składnika" value="${esc(pq)}" autocomplete="off"></label>${chip(Object.entries(FPRZ).map(([k, x]) => [k, x[0]]), pf, 'pf')}<button class="zm" style="margin-top:12px" data-a="idz" data-id="lodowka"><span>Co ugotuję z tego, co mam w domu</span>${i('dal', 20)}</button><div data-w="prz">${przL()}</div></div>`;
E.jedzenie = () => {
  const m = menuNa(jIso); const z = zjedzone(jIso); const n = m.findIndex((_, k) => !z.has(k)); const r = razemJ(jIso); const dni = [0, 1, 2, 3].map((x) => dd(DZIS, x));
  return `<div class="s"><div class="gora"><div class="h h1">Jedzenie</div><div class="w" style="gap:8px"><button class="ko" data-a="idz" data-id="przepisy" aria-label="Przepisy">${i('szuk')}</button><button class="ko" data-a="idz" data-id="zakupy" aria-label="Zakupy">${i('kosz')}</button></div></div><div class="seg" style="margin-bottom:12px">${dni.map((x, k) => `<button class="${x === jIso ? 'akt' : ''}" data-a="jdzien" data-id="${x}">${['Dziś', 'Jutro'][k] || DNP[nrD(x)]}</button>`).join('')}</div>
  <div class="ka"><div class="w" style="gap:26px">${jIso === DZIS ? `<span><b class="dl" style="font-size:32px;line-height:1">${r.zk} z ${r.k}</b><small class="m" style="display:block">kcal</small></span><span><b class="dl" style="font-size:32px;line-height:1">${r.zb} z ${r.b}</b><small class="m" style="display:block">g białka</small></span>` : `<span><b class="dl" style="font-size:32px;line-height:1">${r.k}</b><small class="m" style="display:block">kcal</small></span><span><b class="dl" style="font-size:32px;line-height:1">${r.b}</b><small class="m" style="display:block">g białka</small></span>`}</div></div>
  ${m.map(([g, ro, id], k) => { const p = PRZ[id]; const gotowe = z.has(k); return (k === n && jIso === DZIS ? `<div class="kt cien" style="height:270px;margin-bottom:8px">${FOTO[PZD[id]] ? `<img src="${FOTO[PZD[id]]}" alt="">` : ''}<div class="tr" style="justify-content:flex-end"><span>${ro}, ${g}</span><div class="h" style="font-size:28px;margin:4px 0 12px">${p.nazwa}</div><div class="w" style="gap:8px"><button class="cz" data-a="przepis" data-id="${id}">Przepis</button><button class="ko" style="width:54px;height:54px" data-a="zjedz" data-id="${k}" aria-label="Zjedzone">${i('ok')}</button><button class="ko" style="width:54px;height:54px" data-a="zampos" data-id="${k}" aria-label="Zamień">${i('zam')}</button></div></div></div>` : `<div class="rz dod"><button data-a="przepis" data-id="${id}">${obraz(PZD[id], gotowe ? 'ob maly' : 'ob')}<span class="sr"><span class="m">${ro}, ${g}${gotowe ? ', zjedzone' : ''}</span><b>${kr(p.nazwa)}</b><span class="m">${p.kcal} kcal, ${p.bialko} g białka</span></span></button><button class="ko" data-a="${gotowe ? 'zjedz' : 'zampos'}" data-id="${k}" aria-label="${gotowe ? 'Cofnij zjedzone' : 'Zamień'}">${i(gotowe ? 'ok' : 'zam', 21)}</button></div>`) + (gotowe ? '' : altP(id, k, jIso)); }).join('')}
  ${r.po.map((x, k) => `<div class="rz dod lew" style="min-height:64px"><span class="sr"><b>${x.n}</b><span class="m">${x.kcal} kcal, ${x.b} g białka</span></span><button class="ko" data-a="pozausun" data-id="${k}" aria-label="Usuń">${i('x', 20)}</button></div>`).join('')}<button class="zm" data-a="poza"><span>Zjadłem coś innego</span>${i('plus', 20)}</button>
  <div class="kafy k6" style="margin-top:16px">${kaf('sklep', 'biedronka', 'Sklepy', 'Żabka, Biedronka, Lidl, Kaufland', 'kosz')}${kaf('wdrodze', 'biedronka', 'Przekąski w drodze', 'Rower, bieg, spacer', 'bieg')}${kaf('zapas', '', 'Gotuję na zapas', 'Obiad na 2-3 dni', 'jedz')}${kaf('idz', 'przepisy', 'Przepisy', `${Object.keys(PRZ).length} dań`, 'jedz')}${kaf('idz', 'lodowka', 'Co mam w domu', 'Dobierz danie', 'szuk')}${kaf('idz', 'zakupy', 'Zakupy', 'Na 3 dni', 'kosz')}</div></div>`;
};
const mnR = (id, n) => { const p = PRZ[id]; return p.skladniki.map((s) => [s.co, (s.g * n) / p.porcje]); };
E.przepis = (id) => {
  const p = PRZ[id]; const x = porcje / p.porcje; const u = ulub.prz.includes(id); const f = DANE.AUT[id];
  return `<div class="s" style="padding-top:0"><div class="kt cien" style="height:320px;border-radius:0 0 26px 26px;margin:0 -16px;width:auto;background:var(--gr)">${FOTO[PZD[id]] ? `<img src="${FOTO[PZD[id]]}" alt="">` : ''}<div class="tr" style="padding:54px 20px 20px"><div class="w mz"><button class="ko" data-a="wroc" aria-label="Wróć">${i('wst')}</button><button class="ko ${u ? 'zazn' : ''}" data-a="ulubprz" data-id="${id}" aria-label="Ulubione" aria-pressed="${u}">${i('gwia')}</button></div><div class="h" style="font-size:34px">${p.nazwa}</div></div></div>
  <div class="ka" style="margin-top:14px"><div class="w mz" style="flex-wrap:wrap">${[[p.kcal, 'kcal'], [p.bialko, 'białko'], [p.wegle, 'węgle'], [p.tluszcz, 'tłuszcz'], [p.blonnik, 'błonnik']].map(([a, b], n) => `<span><b class="dl" style="font-size:28px;line-height:1">${a}${n ? ' g' : ''}</b><small class="m" style="display:block">${b}</small></span>`).join('')}</div><p class="m" style="margin-top:8px;font-size:15px">W jednej porcji. Gotowanie ${p.czas}.${p.skad ? ` Pomysł: ${p.skad}.` : ''}</p></div><button class="cz kol" data-a="gotuj" data-id="${id}">Gotuję krok po kroku</button><button class="cz" style="margin-top:8px" data-a="wstawprz" data-id="${id}">Wstaw do jadłospisu</button>
  <div class="w mz" style="margin:24px 4px 8px"><div class="h" style="font-size:25px">Składniki</div><div class="w" style="background:var(--pow);border-radius:12px;gap:2px"><button class="ko" style="box-shadow:none" data-a="porcje" data-id="-1" aria-label="Mniej porcji">${i('minus', 20)}</button><b>${porcje} ${naSl(porcje, 'porcja', 'porcje', 'porcji')}</b><button class="ko" style="box-shadow:none" data-a="porcje" data-id="1" aria-label="Więcej porcji">${i('plus', 20)}</button></div></div><div class="ka">${p.skladniki.map((s) => `<div class="zak"><span class="t">${s.co[0].toUpperCase() + s.co.slice(1)}</span><b class="ile">${Math.round(s.g * x)} ${PROD[s.co].ml ? 'ml' : 'g'}</b></div>`).join('')}${p.doSmaku ? `<p class="m" style="margin-top:12px">Do smaku: ${p.doSmaku}</p>` : ''}</div><div class="h h2">Przygotowanie</div><ol class="kr">${p.kroki.map((k, n) => `<li><span class="n">${n + 1}</span><span>${k}</span></li>`).join('')}</ol>${p.rada ? `<p class="ka" style="margin-top:14px">${p.rada}</p>` : ''}${f ? `<p class="m" style="font-size:14px;margin:10px 4px">Zdjęcie podglądowe: <a href="${esc(f[2])}" target="_blank" rel="noopener" style="color:inherit">${esc(f[0])}, ${f[1]}</a></p>` : ''}</div>`;
};
const dniZ = () => [0, 1, 2].map((n) => dd(DZIS, n));
// Otwarta lista zakupów utrwala jadłospis na te trzy dni
E.zakupy = () => { const s = {}; dniZ().forEach((iso) => { if (!dzien(iso).menu) { zapDzien(iso, { menu: menuPlan(iso) }); } }); dniZ().forEach((iso) => { const z = zjedzone(iso); menuNa(iso).forEach(([, , id], k) => { if (!z.has(k)) { mnR(id, 1).forEach(([c, g]) => { s[c] = (s[c] || 0) + g; }); } }); }); const d = {}; Object.entries(s).forEach(([c, g]) => { const p = PROD[c]; (d[p.dzial] = d[p.dzial] || []).push([c, `${Math.max(1, Math.ceil(g / p.opak - 0.05))} ${p.jedn}`, `potrzeba ${Math.round(g)} ${p.ml ? 'ml' : 'g'}`]); }); return `<div class="s">${gora('Zakupy na 3 dni')}<p class="m" style="margin:0 4px">Od dziś do ${dataS(dniZ()[2])}. Odhaczone: ${Object.keys(s).filter((c) => odh.has(c)).length} z ${Object.keys(s).length}.</p>${Object.entries(d).map(([n, l]) => `<div class="h h2">${n}</div><div class="ka" style="padding:4px 16px">${l.map(([c, ile, g]) => `<button class="zak ${odh.has(c) ? 'ok' : ''}" data-a="odh" data-id="${c}" aria-pressed="${odh.has(c)}"><span class="o">${odh.has(c) ? i('ok', 18) : ''}</span><span class="t">${c[0].toUpperCase() + c.slice(1)}<small class="m" style="display:block">${g}</small></span><span class="m">${ile}</span></button>`).join('')}</div>`).join('')}</div>`; };
E.lodowka = () => {
  const ile = {}; Object.values(PRZ).forEach((p) => p.skladniki.forEach((s) => { ile[s.co] = (ile[s.co] || 0) + 1; })); const l = Object.keys(ile).sort((a, b) => ile[b] - ile[a]); const w2 = Object.entries(PRZ).map(([id, p]) => { const br = p.skladniki.filter((s) => !lod.has(s.co)).map((s) => s.co); return [id, p.skladniki.length - br.length, br]; }).filter((x) => x[1] > 1).sort((a, b) => a[2].length - b[2].length || b[1] - a[1]).slice(0, 15);
  return `<div class="s">${gora('Co mam w domu')}<p style="margin:0 4px 12px">Zaznacz produkty. Niżej pojawią się dania, do których brakuje najmniej.</p><div class="zn">${l.slice(0, 48).map((c) => `<button class="${lod.has(c) ? 'akt' : ''}" data-a="lod" data-id="${c}" aria-pressed="${lod.has(c)}">${c.split(/[,(]/)[0].trim()}</button>`).join('')}</div>${w2.length ? `<div class="h h2">Możesz ugotować</div>${w2.map(([id, , br]) => wPrz(id, br.length ? `Brakuje: ${br.map((x) => x.split(/[,(]/)[0].trim()).join(', ')}` : 'Masz wszystko')).join('')}` : ''}</div>`;
};

// ----- Prowadzenie i zapis treningu -----
const KLUCZ_TRWA = 'trener-trwajacy'; const pamTrwa = () => { try { const x = JSON.parse(localStorage.getItem(KLUCZ_TRWA) || 'null'); return x && T[x.s.id] && Date.now() - x.t < 6 * 36e5 ? x : null; } catch { return null; } }; const czyscTrwa = () => { try { localStorage.removeItem(KLUCZ_TRWA); } catch { zapisDziala = false; } };
const zapTrwa = (e) => { if (sesja && sesja.od) { try { localStorage.setItem(KLUCZ_TRWA, JSON.stringify({ e, t: Date.now(), s: sesja })); } catch { zapisDziala = false; } } };
startS = function (id) { const t = T[id]; const dod = id.startsWith('uraz_') ? [] : jestDod().filter((c) => !(t.cw || []).includes(c)); stopZ(); const pods = { id, nr: 0, od: Date.now(), dod, tr: 'ok', bol: 'nie' }; if (t.cw) { const cw = [...t.cw, ...dod]; sesja = { ...pods, cw, wyn: cw.map(() => []) }; ustaw(); idz('seria'); } else { sesja = pods; etapuj(true); } };
etapuj = function (nowy) { const t = T[sesja.id]; if (sesja.nr >= t.et.length) { stopZ(); if (sesja.dod && sesja.dod.length) { sesja.cw = [...sesja.dod]; sesja.wyn = sesja.cw.map(() => []); sesja.nr = 0; sesja.poEt = 1; ustaw(); zamien('seria'); return; } zamien('koniec'); return; } sesja.pauza = false; ruszZ(t.et[sesja.nr][1] * 60, () => { sesja.nr += 1; etapuj(); }); if (nowy) { idz('etap'); } else { zamien('etap'); } };
const planS = () => serie(sesja.cw[sesja.nr], sesja.poEt || sesja.nr >= (T[sesja.id].cw || []).length ? 0 : T[sesja.id].s || 0, T[sesja.id]);
ustaw = function () { const c = sesja.cw[sesja.nr]; sesja.pow = planS().pow; sesja.kg = maKg(c) ? Math.round(((KG[c] || 0) * (T[sesja.id].lzej ? 0.8 : 1)) / 0.5) * 0.5 : 0; };
E.seria = () => {
  const c = sesja.cw[sesja.nr]; const s = planS(); const jest = sesja.wyn[sesja.nr]; const sek = s.jed === 'sekund'; const os = histKg(c).at(-1);
  return `<div class="s pelny cie"><div class="gora" style="margin-bottom:0"><button class="ko" data-a="zakoncz" aria-label="Zakończ">${i('x')}</button><b>Ćwiczenie ${sesja.nr + 1} z ${sesja.cw.length}</b><button class="ko" data-a="zamcw" aria-label="Zamień ćwiczenie">${i('zam')}</button></div><div class="rys" style="margin-top:12px">${animCw(c, 'min(210px,24dvh)')}</div><div class="w mz" style="margin:8px 4px 4px"><div class="h" style="font-size:${CW[c].nazwa.length > 18 ? 25 : 36}px">${CW[c].nazwa}</div><button class="ko" data-a="opis" data-id="${c}" aria-label="Jak zrobić">${i('opis')}</button></div><p class="m" style="margin:0 4px 10px">${[s.uw, naKazda(c).slice(2), os && maKg(c) ? `ostatnio ${prz(os.dane.kg)} kg` : ''].filter(Boolean).join(', ')}</p>
  <div class="w" style="gap:8px">${[...Array(s.ile)].map((_, n) => `<div class="ser ${n < jest.length ? 'go' : n === jest.length ? 'te' : ''}">${n < jest.length ? i('ok', 19) + jest[n][0] : n + 1}</div>`).join('')}</div>
  <div class="w mz" style="margin:auto 0 0"><button class="ko" style="width:62px;height:62px" data-a="pow" data-id="${sek ? -5 : -1}" aria-label="Mniej">${i('minus', 30)}</button><div class="num czasS" style="font-size:min(130px,15dvh)">${sesja.pow}</div><button class="ko" style="width:62px;height:62px" data-a="pow" data-id="${sek ? 5 : 1}" aria-label="Więcej">${i('plus', 30)}</button></div><p style="text-align:center;font-weight:600;margin-bottom:auto">${sek ? 'sekund' : 'powtórzeń'}</p>
  ${maKg(c) ? `<div class="w mz kgr"><button class="ko" data-a="kg" data-id="${-(KROK_KG(c) || 1)}" aria-label="Mniej kilogramów">${i('minus')}</button><b style="font-size:21px">${prz(sesja.kg)} kg</b><button class="ko" data-a="kg" data-id="${KROK_KG(c) || 1}" aria-label="Więcej kilogramów">${i('plus')}</button></div>` : ''}${sek ? `<button class="cz odl" style="flex:none;height:54px;margin-bottom:8px;background:#fff;color:var(--t)" data-a="odliczS">${i('zeg')}Odlicz ${sesja.pow} s</button>` : ''}<button class="cz" style="flex:none;height:64px;font-size:21px" data-a="zrob">${i('ok', 28)}Seria zrobiona</button></div>`;
};
const stPrz = E.przerwa; E.przerwa = () => stPrz().replace(/<p class="m" style="margin-top:10px">Ostatnio 42,5[^]*?<\/p>/, '');
const TRUD = { lekko: 'Lekko', ok: 'W sam raz', ciezko: 'Ciężko' }; const TRUD_L = { lekko: 3, ok: 5, ciezko: 8 }; const trK = (v) => (!v ? 'ok' : v <= 4 ? 'lekko' : v <= 6 ? 'ok' : 'ciezko'); // w bazie skala 1-10
const BOLE = { nie: 'Nic', lokiec: 'Łokieć', ledzwie: 'Plecy', kolano: 'Kolano', achilles: 'Achilles', bark: 'Bark', inne: 'Coś innego' };
E.koniec = () => {
  const ser = sesja.wyn ? sesja.wyn.flat() : []; const t = T[sesja.id]; const kg = Math.round(ser.reduce((s, x) => s + x[0] * x[1], 0)); if (sesja.min === undefined) { sesja.min = sesja.od ? Math.max(1, Math.min(600, Math.round((Date.now() - sesja.od) / 6e4))) : t.min; }
  return `<div class="s"><div class="h h1" style="margin:10px 4px 4px">Koniec treningu</div><p class="m" style="margin:0 4px 16px">${t.n}</p><div class="ka"><div class="w mz"><span><b>Czas</b><small class="m" style="display:block">${ser.length ? `${ser.length} ${naSl(ser.length, 'seria', 'serie', 'serii')}${kg ? `, ${kg.toLocaleString('pl-PL')} kg razem` : ''}` : `w planie ${t.min} min`}</small></span><div class="w"><button class="ko" style="background:var(--ink);box-shadow:none" data-a="kmin" data-id="-5" aria-label="5 minut mniej">${i('minus')}</button><b class="dl" style="font-size:30px;min-width:70px;text-align:center">${sesja.min} min</b><button class="ko" style="background:var(--ink);box-shadow:none" data-a="kmin" data-id="5" aria-label="5 minut więcej">${i('plus')}</button></div></div></div>
  ${skalaRPE()}<div class="ka"><h3>Czy coś bolało?</h3><div class="zn">${Object.entries(BOLE).map(([k, n]) => `<button class="${sesja.bol === k ? 'akt' : ''}" style="${sesja.bol === k ? '' : 'background:var(--ink);box-shadow:none'}" data-a="kbol" data-id="${k}">${n}</button>`).join('')}</div></div><label class="ka" style="display:block"><h3>Notatka</h3><textarea class="inp" id="uwagi" rows="3" maxlength="600" placeholder="Na przykład: lewa noga słabsza">${esc(sesja.uw || '')}</textarea></label><button class="cz kol" data-a="zapiszT">Zapisz trening</button><button class="cz" style="margin-top:8px" data-a="porzuc">Nie zapisuj</button></div>`;
};

// ----- Historia, pomiary, ustawienia -----
const wpisT = (id) => Magazyn.lista('trening').find((x) => x.id === id);
E.historia = () => { const l = Magazyn.lista('trening'); return `<div class="s">${gora('Zapisane treningi', `<button class="ko" data-a="reczny" aria-label="Dopisz trening">${i('plus')}</button>`)}${l.length ? l.map((x) => `<button class="rz lew" data-a="wpis" data-id="${x.id}"><span class="sr"><b>${x.dane.nazwa}</b><span class="m">${dataK(x.data)}, ${x.dane.min} min, ${TRUD[trK(x.dane.trudnosc)].toLowerCase()}${x.dane.bolalo ? `, bolało: ${(BOLE[x.dane.bolalo] || x.dane.bolalo).toLowerCase()}` : ''}</span></span>${i('dal', 20)}</button>`).join('') : '<p style="margin:0 4px">Nie ma jeszcze treningów zapisanych w aplikacji. Treningi z zegarka widzisz w kalendarzu.</p>'}</div>`; };
E.wpis = (id) => { const x = wpisT(id); if (!x) { return E.historia(); } const d = x.dane; return `<div class="s">${gora('Zapisany trening')}<div class="h h1" style="margin:0 4px 4px;font-size:32px">${d.nazwa}</div><p class="m" style="margin:0 4px 14px">${dataK(x.data)}${d.godz ? `, ${d.godz}` : ''}</p>${(d.serie || []).filter((s) => s.w.length).length ? `<div class="ka"><h3>Serie</h3>${d.serie.filter((s) => s.w.length).map((s) => `<div class="rg"><span>${CW[s.cw] ? CW[s.cw].nazwa : s.cw}</span><b class="pr">${s.w.map(([p, k]) => (k ? `${p} x ${prz(k)} kg` : p)).join(', ')}</b></div>`).join('')}</div>` : ''}<form data-f="wpis" data-id="${id}" class="ka">${poleJ('Ile minut', 'min', 'number', d.min, 'min="1" max="3000" inputmode="numeric" required')}<label class="pl"><span>Jak było</span><select class="inp" name="tr">${Object.entries(TRUD).map(([k, n]) => `<option value="${k}" ${trK(d.trudnosc) === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="pl"><span>Co bolało</span><select class="inp" name="bol">${Object.entries(BOLE).map(([k, n]) => `<option value="${k}" ${(d.bolalo || 'nie') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="pl"><span>Notatka</span><textarea class="inp" name="uw" rows="3" maxlength="600">${esc(d.uwagi || '')}</textarea></label><button class="cz kol">Zapisz zmiany</button></form><button class="zm" data-a="usunT" data-id="${id}"><span>Usuń ten trening</span>${i('x', 20)}</button></div>`; };
const poleJ = (n, nazwa, typ, v = '', dod = '') => `<label class="pl"><span>${n}</span><input class="inp" name="${nazwa}" type="${typ}" value="${v}" ${dod}></label>`;
const ostSl = () => { for (let n = 0; n < 4; n += 1) { const x = dd(DZIS, n); if (KAL[x] && KAL[x].dyz) { return x; } } return DZIS; };
E.ustawienia = () => `<div class="s">${gora('Ustawienia')}${zapisDziala ? '' : '<div class="ka ost"><h3>Zapis nie działa</h3><p>Przeglądarka blokuje zapisywanie. Wyłącz tryb prywatny i otwórz aplikację ponownie.</p></div>'}<div class="ka"><h3>Służby</h3><p class="m" style="margin-bottom:10px">Co trzy dni. Podaj datę najbliższej, a cały plan się do niej przesunie. Twoje ręczne zmiany w planie zostaną wtedy usunięte.</p><form data-f="sluzba" class="w"><input class="inp" style="flex:1" type="date" name="d" value="${ostSl()}" min="${DZIS}" max="${dd(DZIS, 3)}" required><button class="cz kol" style="flex:none;width:110px">Zapisz</button></form></div>
  <div class="ka"><h3>Twoje dane</h3><p class="m" style="margin-bottom:6px">${Magazyn.wszystko().filter((x) => !x.usuniety).length} wpisów. W tej próbnej wersji są tylko w tej przeglądarce, na tym urządzeniu.</p></div><button class="zm" data-a="kopia"><span>Zapisz kopię do pliku</span>${i('dal', 20)}</button><button class="zm" data-a="wgraj"><span>Wczytaj kopię z pliku</span>${i('dal', 20)}</button><button class="zm" data-a="raport"><span>Raport z ostatnich 4 tygodni</span>${i('dal', 20)}</button><button class="zm" data-a="idz" data-id="historia"><span>Zapisane treningi</span>${i('dal', 20)}</button></div>`;
const stPost = E.postepy; E.postepy = () => { const l = Magazyn.lista('pomiar'); const ka = `<div class="ka"><h3>Waga i pas${plus('pomiar', 'Dodaj')}</h3>${l.length ? l.slice(0, 5).map((x) => `<div class="rg"><span>${dataK(x.data)}</span><b class="dl">${[x.dane.waga && `${prz(x.dane.waga)} kg`, x.dane.pas && `${prz(x.dane.pas)} cm`].filter(Boolean).join(', ')}</b></div>`).join('') : '<p class="m">Raz na dwa tygodnie wystarczy, rano przed śniadaniem.</p>'}</div><div class="ka"><h3>Zapisane treningi<button data-a="idz" data-id="historia">Otwórz</button></h3><p class="m">${Magazyn.lista('trening').length ? `Razem ${Magazyn.lista('trening').length}. Możesz je poprawić albo usunąć.` : 'Tu trafią treningi zrobione z aplikacją.'}</p></div>`; return stPost().replace('<div class="ka"><h3>Godziny w tygodniu', `${ka}<div class="ka"><h3>Godziny w tygodniu`).replace(/(<div class="dl">\d+ z \d+ km<\/div><div class="pa"><i style="width:[\d.]+%"><\/i><\/div><\/div>)/g, '$1'); };

// ----- Dziś: trwający trening, nauka i uraz na wierzchu -----
const stDzis = E.dzis; E.dzis = () => {
  const tr = pamTrwa(); const ak = Object.keys(nauka).filter((u) => NAUKA[u] && krokN(u) < NAUKA[u].k.length); const ur = Object.keys(urazy).filter((u) => URAZY[u]); const o = Magazyn.lista('trening').find((x) => x.dane.bolalo && x.data >= dd(DZIS, -3) && URAZY[x.dane.bolalo] && !urazy[x.dane.bolalo]);
  const g = `${zapisDziala ? '' : '<div class="ka ost"><h3>Zapis nie działa</h3><p>Przeglądarka blokuje zapisywanie. Nic z dzisiejszych wpisów nie zostanie.</p></div>'}${tr ? `<div class="ka akte"><h3>Trening w trakcie</h3><p style="margin-bottom:12px">${T[tr.s.id].n}</p><div class="w"><button class="cz kol" data-a="wznowT">Wróć do treningu</button><button class="cz" style="background:var(--ink);box-shadow:none" data-a="porzuc">Porzuć</button></div></div>` : ''}${o ? `<button class="rz lew" data-a="uraz" data-id="${o.dane.bolalo}"><span class="sr"><span class="m">Zapisałeś ból, ${dataS(o.data)}</span><b>${URAZY[o.dane.bolalo].n}: zobacz spokojne ćwiczenia</b></span>${i('dal', 20)}</button>` : ''}`;
  const d = `${ur.length ? `<div class="ka"><h3>Po urazie</h3>${ur.map((u) => `<button class="rw" data-a="uraz" data-id="${u}"><span>${URAZY[u].n}<small>Etap ${urazy[u].e + 1}: ${URAZY[u].e[urazy[u].e][0].toLowerCase()}</small></span>${i('dal', 20)}</button>`).join('')}</div>` : ''}`;
  return stDzis().replace('<div class="siatka">', `${g}<div class="siatka">`).replace('<div class="ka"><h3>Fundamenty tygodnia', `${d}<div class="ka"><h3>Fundamenty tygodnia`);
};
function naukaKarta() { const ak = Object.keys(nauka).filter((u) => NAUKA[u] && krokN(u) < NAUKA[u].k.length); return `<div class="ka"><h3>Nauka<button data-a="idz" data-id="nauki">Wszystkie</button></h3>${(ak.length ? ak : ['zonglerka', 'rece']).slice(0, 2).map((u) => `<button class="rw" data-a="nauka" data-id="${u}"><span>${NAUKA[u].n}<small>${nauka[u] ? `Krok ${krokN(u) + 1}: ${NAUKA[u].k[krokN(u)][0].toLowerCase()}` : 'Zacznij od pierwszego kroku'}</small></span>${i('dal', 20)}</button>`).join('')}</div>`; }

const raport = () => { const od = dd(DZIS, -28); const l = DANE.GAR.filter((g) => g.d >= od); const b = PRZEB.at(-1); const t = Magazyn.lista('trening').filter((x) => x.data >= od); const p = Magazyn.lista('pomiar')[0]; return [`Raport treningowy od ${dataK(od)} do ${dataK(DZIS)}`, `Kondycja ${Math.round(b.kondycja)}, zmęczenie ${Math.round(b.zmeczenie)}, świeżość ${zPlusem(b.swiezosc)}`, p ? `Ostatni pomiar (${dataS(p.data)}): ${[p.dane.waga && `${prz(p.dane.waga)} kg`, p.dane.pas && `pas ${prz(p.dane.pas)} cm`].filter(Boolean).join(', ')}` : '', '', 'Treningi:', ...l.map((g) => `${g.d} ${g.n}, ${g.min} min${g.km ? `, ${prz(g.km)} km` : ''}${g.hr ? `, tętno ${g.hr}` : ''}${g.up ? `, ${g.up} m w górę` : ''}`), ...Object.entries(bezDni()).filter(([k]) => k >= od && k <= DZIS && bezT(k)).map(([k, w]) => `${k} Bez treningu${w ? `, ${w.toLowerCase()}` : ''}`), '', t.some((x) => x.dane.uwagi || x.dane.bolalo) ? 'Uwagi i ból:' : '', ...t.filter((x) => x.dane.uwagi || x.dane.bolalo).map((x) => `${x.data} ${x.dane.nazwa}: ${[x.dane.bolalo && `bolało: ${BOLE[x.dane.bolalo] || x.dane.bolalo}`, x.dane.uwagi].filter(Boolean).join(', ')}`), '', 'Ciężary:', ...[...new Set(Magazyn.lista('ciezar').filter((x) => x.data >= od).map((x) => x.dane.cw))].map((c) => `${CW[c] ? CW[c].nazwa : c}: ${histKg(c).filter((x) => x.data >= od).map((x) => `${prz(x.dane.kg)} kg`).join(', ')}`)].filter((x, n, a) => x || a[n - 1]).join('\n'); };
const komunikat = (t) => { const e = document.createElement('div'); e.className = 'kom'; e.setAttribute('role', 'status'); e.textContent = t; document.querySelectorAll('.kom').forEach((x) => x.remove()); document.body.append(e); setTimeout(() => e.remove(), 2600); };
const zapNauka = () => zapUst('nauka', nauka); const zapUrazy = () => zapUst('urazy', urazy); const flt = (o, k) => (d) => { o[k] = d; const x = [...document.querySelectorAll('.chp')].map((e) => e.scrollLeft); rysuj(true); document.querySelectorAll('.chp').forEach((e, n) => { e.scrollLeft = x[n] || 0; }); };
const wrocDo = (...a) => { stos.pop(); stos.push(a); rysuj(); };
let plikK = null;
Object.assign(AK, {
  start: (d) => startS(d), bzp: flt(bz, 'p'), bzm: flt(bz, 'm'), bzc: flt(bz, 'c'), wbr: flt(wb, 'r'), wbs: flt(wb, 's'), gumy: (d) => { wb = { r: 'wszystkie', m: 'kazdy', s: d }; idz('wybor'); }, wbm: flt(wb, 'm'), pf: (d) => { pf = d; flt({}, 'x')(d); }, dopart: (d) => { bz.p = d; bz.q = ''; bz.c = 'wszystkie'; bz.m = 'wszedzie'; stos = [['baza']]; rysuj(); },
  idz: (d) => { stopZ(); filtr = 'wszystkie'; if (['wybor', 'przepisy', 'zakupy', 'slownik', 'ustawienia', 'urazy', 'nauki', 'lodowka', 'historia', 'biegi'].includes(d) || (d === 'baza' && stos.at(-1)[0] === 'trening')) { idz(d); } else { stos = [[d]]; if (d === 'jedzenie') { jIso = DZIS; } rysuj(); } },
  uraz: (d) => idz('uraz', d), nauka: (d) => idz('nauka', d), ulubcw: (d) => { ulub.cw = ulub.cw.includes(d) ? ulub.cw.filter((x) => x !== d) : [...ulub.cw, d]; zapUst('ulubione', ulub); rysuj(true); }, ulubprz: (d) => { ulub.prz = ulub.prz.includes(d) ? ulub.prz.filter((x) => x !== d) : [...ulub.prz, d]; zapUst('ulubione', ulub); rysuj(true); },
  dodaj: (d) => { const l = jestDod(); zapDzien(DZIS, { dodatki: l.includes(d) ? l.filter((x) => x !== d) : [...l, d] }); rysuj(true); },
  urazstart: (d) => { urazy[d] = { e: 0, od: DZIS }; zapUrazy(); rysuj(); }, urazstop: (d) => { delete urazy[d]; zapUrazy(); rysuj(); }, urazdalej: (d) => { if (urazy[d].e >= 2) { delete urazy[d]; komunikat('Program zakończony'); } else { urazy[d] = { e: urazy[d].e + 1, od: DZIS }; } zapUrazy(); rysuj(); }, naukawroc: (d) => { nauka[d].krok -= 1; zapNauka(); rysuj(); },
  forma: (d) => { forma = d; dzisId = null; zapDzien(DZIS, { forma: d, wybrany: null }); rysuj(true); komunikat('Zapisane, dziękuję'); },
  jdzien: (d) => { jIso = d; rysuj(true); }, zjedz: (d) => { const z = zjedzone(jIso); const n = Number(d); if (z.has(n)) { z.delete(n); } else { z.add(n); } zapDzien(jIso, { zjedz: [...z], menu: menuNa(jIso).map((x) => x[2]) }); wczytajDzien(); rysuj(true); },
  zampos: (d) => { const id = menuNa(jIso)[d][2]; const ty = PRZ[id].ty; const n = Math.round(Date.parse(jIso) / DOBA); const l = [...KOL[ty].filter((x) => x !== id && ulub.prz.includes(x)), ...KOL[ty].filter((x) => x !== id && !ulub.prz.includes(x)).map((_, q, a) => a[(q + n) % a.length])].slice(0, 12); arkusz(`<div class="h" style="font-size:26px;margin:0 4px 14px">Zamiast: ${PRZ[id].nazwa.toLowerCase()}</div>${l.map((x) => wPrz(x, '', 'nowypos', d)).join('')}`); },
  nowypos: (d, b) => { const m = menuNa(jIso).map((x) => x[2]); m[b.dataset.n] = d; zapDzien(jIso, { menu: m }); wczytajDzien(); zamA(); rysuj(true); },
  wstawprz: (d) => arkusz(`<div class="h" style="font-size:26px;margin:0 4px 14px">Kiedy chcesz to zjeść?</div>${[0, 1, 2].flatMap((n) => { const iso = dd(DZIS, n); return menuNa(iso).map(([, r, id], k) => (PRZ[id].ty === PRZ[d].ty ? `<button class="zm" data-a="wstawna" data-id="${d}" data-n="${iso}|${k}"><span><small>${['Dziś', 'Jutro'][n] || DNP[nrD(iso)]}, ${r.toLowerCase()}</small>zamiast: ${kr(PRZ[id].nazwa)}</span></button>` : '')); }).join('')}`),
  wstawna: (d, b) => { const [iso, k] = b.dataset.n.split('|'); const m = menuNa(iso).map((x) => x[2]); m[k] = d; zapDzien(iso, { menu: m }); wczytajDzien(); zamA(); komunikat('Wstawione do jadłospisu'); },
  poza: () => arkusz(`<form data-f="poza"><div class="h" style="font-size:26px;margin:0 4px 16px">Co zjadłeś?</div>${poleJ('Nazwa', 'n', 'text', '', 'maxlength="60" required')}${poleJ('Kalorie, w przybliżeniu', 'kcal', 'number', '', 'min="0" max="5000" inputmode="numeric" required')}${poleJ('Białko w gramach', 'b', 'number', '0', 'min="0" max="300" inputmode="numeric"')}<button class="cz kol">Dodaj</button></form>`), pozausun: (d) => { zapDzien(jIso, { poza: (dzien(jIso).poza || []).filter((_, n) => n !== Number(d)) }); rysuj(true); },
  odh: (d) => { if (odh.has(d)) { odh.delete(d); } else { odh.add(d); } zapUst('zakupy', { od: DZIS, l: [...odh] }); rysuj(true); }, lod: (d) => { if (lod.has(d)) { lod.delete(d); } else { lod.add(d); } zapUst('lodowka', { l: [...lod] }); rysuj(true); },
  zapisz: (d) => { if (zapisane.has(d)) { zapisane.delete(d); } else { zapisane.add(d); } zapUst('karty', { l: [...zapisane] }); rysuj(true); },
  odliczS: () => { let s = sesja.pow; const e = document.querySelector('.odl'); if (zeg) { stopZ(); rysuj(true); return; } const kon = Date.now() + s * 1000; const t = () => { s = Math.ceil((kon - Date.now()) / 1000); const c = $('.czasS'); if (!c) { stopZ(); return; } if (s <= 0) { stopZ(); AK.zrob(); return; } c.textContent = s; }; e.textContent = 'Zatrzymaj'; zeg = setInterval(t, 200); },
  zrob: () => { stopZ(); const wyn = sesja.wyn[sesja.nr]; wyn.push([sesja.pow, sesja.kg]); const zr = sesja.cw[sesja.nr]; const krotka = T[sesja.id].r === 'mob' || (!sesja.poEt && !T[sesja.id].cw); if (wyn.length >= planS().ile) { if (sesja.nr + 1 >= sesja.cw.length) { zamien('koniec'); return; } sesja.nr += 1; ustaw(); } sesja.pauza = false; ruszZ(krotka ? 15 : przerwaPo(zr), () => zamien('seria')); zamien('przerwa'); },
  zamcw: () => { const c = sesja.cw[sesja.nr]; const l = Object.keys(CW).filter((x) => !sesja.cw.includes(x) && CW[x].part[0] === CW[c].part[0] && pasujeM(x, naSluzbie())).sort((a, b) => Number(/^(m|s|o)$/.test(CW[a].tg[0])) - Number(/^(m|s|o)$/.test(CW[b].tg[0]))).slice(0, 10); arkusz(`<div class="h" style="font-size:26px;margin:0 4px 14px">Zamień ćwiczenie</div>${l.map((x) => `<button class="rz" data-a="wstcw" data-id="${x}">${obrazCw(x)}<span class="sr"><b>${CW[x].nazwa}</b><span class="m">${CW[x].dawka}</span></span></button>`).join('')}<button class="zm" data-a="pomincw"><span>Pomiń to ćwiczenie</span></button>`); },
  pomincw: () => { zamA(); stopZ(); if (sesja.nr + 1 >= sesja.cw.length) { zamien('koniec'); return; } sesja.nr += 1; ustaw(); zamien('seria'); },
  zakoncz: () => arkusz(`<div class="h" style="font-size:26px;margin:0 4px 14px">Kończysz?</div><button class="zm" data-a="dokonca"><span>Zakończ i zapisz to, co zrobiłem</span></button><button class="zm" data-a="potem"><span>Wrócę do niego później</span></button><button class="zm" data-a="zamark"><span>Ćwiczę dalej</span></button>`), dokonca: () => { zamA(); stopZ(); zamien('koniec'); }, potem: () => { zapTrwa(stos.at(-1)[0]); zamA(); stopZ(); sesja = null; stos = [['dzis']]; rysuj(); }, porzuc: () => { stopZ(); czyscTrwa(); sesja = null; stos = [['dzis']]; rysuj(); },
  wznowT: () => { const x = pamTrwa(); if (!x) { rysuj(); return; } sesja = x.s; stos = [['dzis']]; if (x.e === 'etap') { const t = T[sesja.id]; let min = sesja.pauza ? 0 : (Date.now() - x.t) / 1000; let z = sesja.zost; while (min >= z && sesja.nr < t.et.length) { min -= z; sesja.nr += 1; z = (t.et[sesja.nr] || [0, 0])[1] * 60; } const cal = (t.et[sesja.nr] || [0, 0])[1] * 60; etapuj(true); if (sesja.nr < t.et.length && !sesja.poEt) { sesja.zost = Math.max(1, z - min); sesja.cal = cal; poziom(); } return; } idz(x.e === 'koniec' ? 'koniec' : 'seria'); },
  kmin: (d) => { sesja.uw = $('#uwagi').value; sesja.min = Math.max(1, sesja.min + Number(d)); rysuj(true); }, ktr: (d) => { sesja.uw = $('#uwagi').value; sesja.tr = d; rysuj(true); }, kbol: (d) => { sesja.uw = $('#uwagi').value; sesja.bol = d; rysuj(true); },
  zapiszT: () => {
    const t = T[sesja.id]; const id = `t-${Date.now()}`; const bol = sesja.bol === 'nie' ? '' : sesja.bol; const g = new Date().toTimeString().slice(0, 5);
    const l = [{ rodzaj: 'trening', id, data: DZIS, dane: { typ: t.baz || sesja.id, nazwa: t.n, rola: t.r, ik: IKT(sesja.id), min: sesja.min, godz: g, trudnosc: sesja.rpe || TRUD_L[sesja.tr], bolalo: bol, uwagi: $('#uwagi').value.trim(), serie: (sesja.cw || []).map((cw, n) => ({ cw, w: sesja.wyn[n] })) } }];
    (sesja.cw || []).forEach((cw, n) => { const w2 = sesja.wyn[n]; if (!w2.length || !maKg(cw)) { return; } const p = serie(cw, T[sesja.id].s || 0, T[sesja.id]); const kg = Math.max(...w2.map((x) => x[1])); l.push({ rodzaj: 'ciezar', id: `${id}-${cw}`, data: DZIS, dane: { cw, kg, czysto: w2.length >= p.ile && w2.every((x) => x[0] >= p.pow && x[1] === kg) && (sesja.rpe || TRUD_L[sesja.tr]) <= RPE_DODAJ && !bol && !t.lzej, mniej: (sesja.rpe || 0) >= RPE_UJMIJ } }); });
    try { Magazyn.zapiszWiele(l); } catch { zapisDziala = false; } zapDzien(DZIS, { dodatki: [] }); czyscTrwa(); sesja = null; przelicz(); stos = [['dzis']]; rysuj(); komunikat(zapisDziala ? poZapisie(l) : 'Nie udało się zapisać');
  },
  wpis: (d) => idz('wpis', d), usunT: (d) => { const x = wpisT(d); arkusz(`<div class="h" style="font-size:26px;margin:0 4px 10px">Usunąć trening?</div><p class="m" style="margin:0 4px 16px">${x.dane.nazwa}, ${dataS(x.data)}. Znikną też zapisane w nim ciężary.</p><button class="cz kol" data-a="usunTak" data-id="${d}">Usuń</button><button class="cz" style="margin-top:8px;background:var(--ink);box-shadow:none" data-a="zamark">Zostaw</button>`); },
  usunTak: (d) => { const x = wpisT(d); [x, ...Magazyn.lista('ciezar').filter((c) => c.id.startsWith(`${d}-`))].forEach(Magazyn.usun); zamA(); przelicz(); stos.pop(); rysuj(); komunikat('Trening usunięty'); },
  reczny: () => arkusz(`<form data-f="reczny"><div class="h" style="font-size:26px;margin:0 4px 16px">Dopisz trening</div>${poleJ('Nazwa', 'n', 'text', '', 'maxlength="60" required')}${poleJ('Data', 'd', 'date', DZIS, `max="${DZIS}" required`)}${poleJ('Ile minut', 'min', 'number', 45, 'min="1" max="3000" inputmode="numeric" required')}<label class="pl"><span>Rodzaj</span><select class="inp" name="ik">${Object.entries(DYSC).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><button class="cz kol">Dopisz</button></form>`),
  pomiar: () => arkusz(`<form data-f="pomiar"><div class="h" style="font-size:26px;margin:0 4px 16px">Nowy pomiar</div>${poleJ('Waga w kilogramach', 'waga', 'number', '', 'min="40" max="200" step="0.1" inputmode="decimal"')}${poleJ('Obwód pasa w centymetrach', 'pas', 'number', '', 'min="50" max="180" step="0.5" inputmode="decimal"')}<button class="cz kol">Zapisz</button></form>`),
  odlozone: (d) => { zamA(); const k = KAL[DZIS]; const id = k.p[0]; const cel = [1, 2, 3, 4].map((n) => dd(DZIS, n)).find((x) => KAL[x] && KAL[x].sl === k.sl && T[KAL[x].p[0]].r === 'mob') || [1, 2, 3].map((n) => dd(DZIS, n)).find((x) => KAL[x] && T[KAL[x].p[0]].r === 'mob'); zapDzien(DZIS, { odlozone: d }); stos = [['dzis']]; if (cel && T[id].r !== 'mob') { zamienDni(DZIS, cel); wybr = DZIS; komunikat(`Przeniesione na ${dataS(cel)}`); } else { k.p = [m10]; odswiez(); komunikat('Dziś zostaje 10 minut ruchu'); } forma = 'srednio'; zapDzien(DZIS, { forma: 'srednio' }); rysuj(); },
  kopia: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ wersja: 2, dnia: DZIS, wpisy: Magazyn.wszystko() })], { type: 'application/json' })); a.download = `trener-kopia-${DZIS}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); komunikat('Kopia jest w pobranych plikach'); },
  wgraj: () => { if (!plikK) { plikK = document.createElement('input'); plikK.type = 'file'; plikK.accept = '.json,application/json'; plikK.hidden = true; plikK.id = 'plikK'; document.body.append(plikK); plikK.addEventListener('change', async () => { const f = plikK.files[0]; if (!f) { return; } try { const d = JSON.parse(await f.text()); const l = (d.wpisy || []).filter((x) => ['trening', 'ciezar', 'pomiar', 'dzien', 'ustawienia'].includes(x.rodzaj) && typeof x.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(x.data) && x.dane && typeof x.dane === 'object'); if (!l.length) { throw new Error('pusty'); } Magazyn.zapiszWiele(l); wczytajWszystko(); rysuj(); komunikat(`Wczytane wpisy: ${l.length}`); } catch { komunikat('To nie jest plik kopii z tej aplikacji'); } plikK.value = ''; }); } plikK.click(); },
  raport: () => arkusz(`<div class="h" style="font-size:26px;margin:0 4px 12px">Raport</div><textarea class="inp" id="rap" rows="12" readonly style="font-size:15px">${esc(raport())}</textarea><button class="cz kol" style="margin-top:12px" data-a="kopiujR">Kopiuj</button>`), kopiujR: async () => { const t = $('#rap'); try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); } komunikat('Skopiowane'); },
  usunstart: (d) => { const s = starty[Number(d)]; const dni = { ...ust('plan', { dni: {} }).dni }; for (let n = 0; n <= DNI_LZEJ; n += 1) { delete dni[dd(s.d, -n)]; } zapUst('plan', { dni }); zapUst('starty', { l: starty.filter((_, n) => n !== Number(d)) }); wczytajPlan(); przelicz(); rysuj(true); komunikat('Start usunięty, plan wrócił'); },
});
AK.zokno = AK.zark = (d, b, e) => { if (e.target === b) { zamA(); } };

// Szukanie odświeża tylko wyniki, żeby klawiatura nie znikała
document.addEventListener('input', (e) => { const k = e.target.dataset.sz; if (!k) { return; } if (k === 'baza') { bz.q = e.target.value; } else { pq = e.target.value; } const x = document.querySelector(`[data-w="${k}"]`); x.innerHTML = k === 'baza' ? bazaL() : przL(); sierotki(x); });
const FORMY = {
  start: (f) => { const s = { n: esc(f.get('n').trim()), d: f.get('d'), g: f.get('g'), m: Number(f.get('m')) }; if (!s.n) { return false; } starty = [...starty, s].sort((a, b) => (a.d < b.d ? -1 : 1)); zapUst('starty', { l: starty }); wpiszStart(s); zapiszPlan(); return true; },
  buty: (f) => { const n = esc(f.get('n').trim()); if (!n) { return false; } buty = [{ n, od: f.get('d'), km: 0, lim: Number(f.get('lim')) }, ...buty]; zapUst('buty', { l: buty }); return true; },
  poza: (f) => { const n = esc(f.get('n').trim()); if (!n) { return false; } zapDzien(jIso, { poza: [...(dzien(jIso).poza || []), { n, kcal: Number(f.get('kcal')), b: Number(f.get('b')) }] }); return true; },
  pomiar: (f) => { const waga = Number(f.get('waga')) || null; const pas = Number(f.get('pas')) || null; if (!waga && !pas) { return false; } const st = Magazyn.daj('pomiar', DZIS) || {}; zap('pomiar', DZIS, DZIS, { waga: waga || st.waga || null, pas: pas || st.pas || null }); return true; },
  reczny: (f) => { const n = esc(f.get('n').trim()); if (!n) { return false; } const ik = f.get('ik'); zap('trening', `t-${Date.now()}`, f.get('d'), { typ: 'reczny', nazwa: n, rola: { sila: 'sila', mob: 'mob' }[ik] || 'baza', ik, min: Number(f.get('min')), trudnosc: TRUD_L.ok, bolalo: '', uwagi: '' }); przelicz(); return true; },
  wpis: (f, id) => { const x = wpisT(id); zap('trening', id, x.data, { ...x.dane, min: Number(f.get('min')), trudnosc: TRUD_L[f.get('tr')], bolalo: f.get('bol') === 'nie' ? '' : f.get('bol'), uwagi: f.get('uw').trim() }); przelicz(); stos.pop(); komunikat('Zmiany zapisane'); return true; },
  wynik: (f, u) => { const v = Number(f.get('v')); const k = krokN(u); const s = nauka[u] || { krok: 0, wyniki: [] }; nauka[u] = { krok: v >= NAUKA[u].k[k][3] ? k + 1 : k, wyniki: [...s.wyniki, [DZIS, v, k]] }; zapNauka(); komunikat(nauka[u].krok > k ? 'Zaliczone, przechodzisz dalej' : 'Wynik zapisany'); return true; },
  sluzba: (f) => { const r = Math.round((Date.parse(f.get('d')) - Date.parse(PLAN_OD)) / DOBA); zapUst('sluzby', { ...grafik(), przes: ((r % 3) + 3) % 3 }); zapUst('plan', { dni: {} }); wczytajPlan(); przelicz(); wczytajDzien(); komunikat('Plan przesunięty'); return true; },
};
document.addEventListener('submit', (e) => { e.preventDefault(); const n = e.target.dataset.f; if (FORMY[n] && FORMY[n](new FormData(e.target), e.target.dataset.id)) { zamA(); rysuj(true); } });
const stRys2 = rysuj; rysuj = function (z) { stRys2(z); const e = stos.at(-1)[0]; if (['seria', 'przerwa', 'etap', 'koniec'].includes(e)) { zapTrwa(e); } };
Object.assign(ZAKL, { baza: 'sila', wybor: 'sila', cwicz: 'sila', urazy: 'sila', uraz: 'sila', nauki: 'sila', nauka: 'sila', lodowka: 'jedz', historia: 'post', wpis: 'post' });
function wczytajWszystko() { ulub = { prz: [], cw: [], ...ust('ulubione', {}) }; nauka = ust('nauka', {}); urazy = ust('urazy', {}); lod = zbior(ust('lodowka', { l: [] }).l); buty = ust('buty', { l: buty }).l; zapisane = zbior(ust('karty', { l: [] }).l); const z = ust('zakupy', null); odh = z && z.od > dd(DZIS, -3) ? zbior(z.l) : new Set(); wczytajPlan(); przelicz(); wczytajDzien(); }
wczytajWszystko();
// Po północy i po powrocie do karty pokazujemy właściwy dzień
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (sesja && sesja.od) { zapTrwa(stos.at(-1)[0]); } } else if (!DZIS_TEST && dzisLok() > DZIS && !(sesja && sesja.od)) { location.reload(); } });


// ===== Cała historia biegów: eksport z Garmina od 2020 roku i plik z ostatnich miesięcy =====
const BG = DANE.BG.B.map(([d, g, ty, n, km, sek, up, hr, hm]) => ({ d, g, ty, n, km, sek, up, hr, hm })); const TYB = { a: 'Ulica i las', u: 'Góry i ultra', b: 'Bieżnia', s: 'Stadion' };
const PIKT = { a: 'bieg', u: 'gory', b: 'bieg', s: 'bieg' }; const DLB = { 0: ['Do 5 km', 0, 5], 1: ['5-10 km', 5, 10], 2: ['10-21 km', 10, 21], 3: ['Ponad 21 km', 21, 999] }; const LATA = [...new Set(BG.map((b) => b.d.slice(0, 4)))]; const ILE_B = 25;
// Najdłuższy bieg danego dnia to start, jeśli data jest na liście zawodów
const startB = (b) => { const z = DANE.BG.ZAW[b.d]; return z && !BG.some((x) => x.d === b.d && x.km > b.km) ? z : null; };
const nazB = (b) => { const z = startB(b); return z ? z[0] : b.n || TYB[b.ty]; }; const tempoB = (b) => naMin(Math.round(b.sek / b.km)); const sumB = (l, k) => l.reduce((s, b) => s + b[k], 0); const tys = (x) => Math.round(x).toLocaleString('pl-PL'); const srod = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
let bf = { rok: 'wszystkie', ty: 'wszystkie', dl: 'wszystkie', ile: ILE_B };
const wBieg = (b) => { const k = BG.indexOf(b); return `<button class="rz lew wb" data-a="bieg" data-id="${k}"><span class="ikb ${startB(b) ? 'st' : ''}">${i(PIKT[b.ty], 24)}</span><span class="sr"><b>${nazB(b)}</b><span class="m">${dataK(b.d)}${b.up > 100 ? `, ${tys(b.up)} m w górę` : ''}</span></span><span class="pb"><b class="dl">${prz(b.km)} km</b><small class="m">${zegarS(b.sek)}</small></span></button>`; };
const filtrB = () => BG.filter((b) => (bf.rok === 'wszystkie' || b.d.startsWith(bf.rok)) && (bf.ty === 'wszystkie' || (bf.ty === 'start' ? startB(b) : b.ty === bf.ty)) && (bf.dl === 'wszystkie' || (b.km >= DLB[bf.dl][1] && b.km < DLB[bf.dl][2]))).reverse();
function slupkiB() {
  const r = bf.rok; const l = r === 'wszystkie' ? LATA.map((x) => [x, x, sumB(BG.filter((b) => b.d.startsWith(x)), 'km')]) : MSCM.map((m, n) => { const p = `${r}-${String(n + 1).padStart(2, '0')}`; return [p, m.slice(0, 3).toLowerCase(), sumB(BG.filter((b) => b.d.startsWith(p)), 'km')]; }); const mx = Math.max(1, ...l.map((x) => x[2]));
  return `<div class="slb" style="--n:${l.length}">${l.map(([k, n, v]) => `<${r === 'wszystkie' ? `button data-a="brok" data-id="${k}"` : 'div'} aria-label="${n}: ${Math.round(v)} km"><b>${v ? Math.round(v) : ''}</b><i style="height:${Math.max(v ? 3 : 0, (v / mx) * 130)}px"></i><span>${n}</span></${r === 'wszystkie' ? 'button' : 'div'}>`).join('')}</div><p class="m" style="font-size:15px;margin-top:8px">Kilometry ${r === 'wszystkie' ? 'w kolejnych latach. Dotknij roku, żeby zobaczyć miesiące.' : `w ${r} roku.`}</p>`;
}
// Wnioski liczone z samych danych
function wnioskiB() {
  const w = []; const rok = DZIS.slice(0, 4); const pop = String(+rok - 1); const t = BG.filter((b) => b.d.startsWith(rok)); const p = BG.filter((b) => b.d.startsWith(pop) && b.d.slice(5) <= DZIS.slice(5)); const gr = (l) => sumB(l, 'up') / Math.max(1, sumB(l, 'km'));
  w.push(['Ten rok i poprzedni', `Do ${dataS(DZIS)} przebiegłeś ${tys(sumB(t, 'km'))} km i ${tys(sumB(t, 'up'))} m w górę. Rok wcześniej o tej porze było ${tys(sumB(p, 'km'))} km i ${tys(sumB(p, 'up'))} m.${gr(t) > gr(p) * 1.15 ? ' Na każdy kilometr przypada teraz więcej podejść.' : ''}`]);
  const dl = BG.filter((b) => b.km >= 40); const po = dl.filter((b) => b.d < dd(DZIS, -28)).map((b) => sumB(BG.filter((x) => x.d > b.d && x.d <= dd(b.d, 28)), 'km') / 4); if (po.length > 3) { w.push(['Po długich startach', `Masz za sobą ${dl.length} biegów ponad 40 km. W czterech tygodniach po takim biegu robiłeś zwykle około ${Math.round(srod(po))} km tygodniowo. Plan zakłada podobny odpoczynek.`]); }
  const przed = DANE.BG.ZAW ? BG.filter((b) => startB(b) && b.km > 40).map((b) => [nazB(b), sumB(BG.filter((x) => x.d < b.d && x.d >= dd(b.d, -56)), 'km') / 8]).sort((a, b) => b[1] - a[1]) : []; if (przed.length > 2) { w.push(['Przed długimi startami', `W ośmiu tygodniach przed startem biegałeś średnio od ${Math.round(przed.at(-1)[1])} do ${Math.round(przed[0][1])} km tygodniowo, najwięcej przed: ${przed[0][0]}. Resztę wytrzymałości dały inne treningi.`]); }
  const bz2 = t.filter((b) => b.ty === 'b').length; w.push(['Bieżnia', `${bz2} z ${t.length} tegorocznych biegów odbyło się na bieżni. Kostki i stopy potrzebują też nierównego podłoża, dlatego w planie zostaje jeden bieg w terenie tygodniowo.`]); return w.map(([a, b]) => [a, b.replace(/(\d) (?=\d{3}|km|m )/g, '$1\u00a0')]);
}
E.biegi = () => {
  const l = filtrB(); const w = BG.filter((b) => bf.rok === 'wszystkie' || b.d.startsWith(bf.rok)); const naj = (k) => w.reduce((a, b) => (b[k] > a[k] ? b : a), w[0]); const starty2 = BG.filter(startB).reverse(); const rek = (n, o, v, k) => `<button class="rw" data-a="bieg" data-id="${k}"><span>${n}<small>${o}</small></span><b class="dl" style="font-size:24px">${v}</b></button>`;
  const gl = bf.rok === 'wszystkie'; const bezF = bf.ty === 'wszystkie' && bf.dl === 'wszystkie';
  return `<div class="s szer">${gora('Twoje biegi')}${chip([['wszystkie', 'Wszystkie lata'], ...[...LATA].reverse().map((x) => [x, x])], bf.rok, 'brok')}
  <div class="siatka" style="margin-top:14px"><div><div class="ka"><div class="cz4">${[[w.length, naSl(w.length, 'bieg', 'biegi', 'biegów')], [tys(sumB(w, 'km')), 'kilometrów'], [tys(sumB(w, 'up')), 'metrów w górę'], [tys(sumB(w, 'sek') / 3600), 'godzin']].map(([a, b]) => `<span><b class="dl">${a}</b><small class="m">${b}</small></span>`).join('')}</div>${slupkiB()}</div></div>
  <div><div class="ka"><h3>${gl ? 'Najwięcej w życiu' : `Najwięcej w ${bf.rok}`}</h3>${[['Najdłuższy bieg', 'km', (b) => `${prz(b.km)} km`], ['Najwięcej w górę', 'up', (b) => `${tys(b.up)} m`], ['Najdłużej w ruchu', 'sek', (b) => `${hm(Math.round(b.sek / 60))} h`]].map(([n, k, f]) => { const b = naj(k); return rek(n, `${nazB(b)}, ${dataK(b.d)}`, f(b), BG.indexOf(b)); }).join('')}</div></div>
  ${gl ? `<div><div class="ka"><h3>Najszybsze odcinki</h3>${DANE.BG.REK.map(([n, s, d]) => wiersz(n, dataK(d), `<span class="dl" style="font-size:24px">${zegarS(s)}</span>`)).join('')}<p class="m" style="font-size:15px;margin-top:8px">Najszybszy fragment dowolnego biegu, według Garmina. Stan na czerwiec 2026.</p></div></div><div><div class="ka"><h3>Co z tego wynika</h3>${wnioskiB().map(([a, b]) => `<div class="wn"><b>${a}</b><p>${b}</p></div>`).join('')}</div></div>` : ''}</div>
  ${gl && bezF ? `<div class="h h2">Starty</div><div class="siat">${starty2.map(wBieg).join('')}</div><div class="h h2">HYROX</div><div class="ka">${[...DANE.BG.HYR].reverse().map(([d, n, c, u]) => wiersz(n, `${d.length > 4 ? dataK(d) : d}${u ? `, ${u}` : ''}`, `<span class="dl" style="font-size:24px">${c}</span>`)).join('')}</div>` : ''}
  <div class="h h2">${gl ? 'Wszystkie biegi' : `Biegi w ${bf.rok}`}</div>${chip([['wszystkie', 'Każde miejsce'], ...Object.entries(TYB), ['start', 'Starty']], bf.ty, 'bty')}${chip([['wszystkie', 'Każda długość'], ...Object.entries(DLB).map(([k, x]) => [k, x[0]])], bf.dl, 'bdl')}<p class="m" style="margin:14px 4px 10px">${l.length} ${naSl(l.length, 'bieg', 'biegi', 'biegów')}, ${tys(sumB(l, 'km'))} km</p><div class="siat">${l.slice(0, bf.ile).map(wBieg).join('')}</div>${l.length > bf.ile ? `<button class="zm" data-a="bwiecej"><span>Pokaż starsze biegi</span>${i('plus', 20)}</button>` : ''}</div>`;
};
const podobneB = (b) => BG.filter((x) => x !== b && x.ty === b.ty && Math.abs(x.km - b.km) <= b.km * 0.12 && (b.ty !== 'u' || Math.abs(x.up - b.up) <= b.up * 0.35));
E.bieg = (id) => {
  const b = BG[id]; const z = startB(b); const pod = podobneB(b); const sz = pod.filter((x) => x.sek / x.km < b.sek / b.km).length; const ok = (od, d) => BG.filter((x) => x.d >= dd(b.d, od) && x.d <= dd(b.d, d));
  return `<div class="s">${gora(z ? 'Start' : 'Bieg')}<div class="h h1" style="margin:0 4px 4px;font-size:33px">${nazB(b)}</div><p class="m" style="margin:0 4px 14px">${DNP[nrD(b.d)]}, ${dataK(b.d)}, ${b.g}</p><div class="ka">${[['Dystans', `${prz(b.km)} km`], [z && z[2] ? 'Czas oficjalny' : 'Czas z zegarka', z && z[2] ? z[2] : zegarS(b.sek)], z && z[1] && ['Miejsce', z[1]], ['Średnie tempo', `${tempoB(b)} /km`], b.up && ['W górę', `${tys(b.up)} m`], b.hr && ['Średnie tętno', b.hr], b.hm && ['Najwyższe tętno', b.hm]].filter(Boolean).map(([n, v]) => `<div class="rg"><span>${n}</span><b class="dl">${v}</b></div>`).join('')}</div>
  ${pod.length > 1 ? `<div class="ka"><h3>Na tle podobnych biegów</h3><p>${sz ? `Szybciej było ${razy(sz)}, wolniej ${razy(pod.length - sz)}.` : `To Twój najszybszy z ${pod.length + 1} biegów tej długości.`} Porównuję biegi podobnej długości${b.ty === 'u' ? ' i z podobną sumą podejść' : ''}.</p></div>` : ''}
  <div class="ka"><h3>Tygodnie przed i po</h3>${[['4 tygodnie przed', ok(-28, -1)], ['4 tygodnie po', ok(1, 28)]].map(([n, l]) => `<div class="rg"><span>${n}<small>${l.length} ${naSl(l.length, 'bieg', 'biegi', 'biegów')}</small></span><b class="dl">${Math.round(sumB(l, 'km'))} km</b></div>`).join('')}</div>${pod.length ? `<div class="h h2">Podobne biegi</div>${pod.slice(-5).reverse().map(wBieg).join('')}` : ''}</div>`;
};
const fltB = (k) => (d) => { bf.ile = ILE_B; flt(bf, k)(d); }; Object.assign(AK, { biegi: () => idz('biegi'), bieg: (d) => idz('bieg', d), brok: fltB('rok'), bty: fltB('ty'), bdl: fltB('dl'), bwiecej: () => { bf.ile += 50; rysuj(true); } }); Object.assign(ZAKL, { biegi: 'post', bieg: 'post' });

// Postępy: rekordy z całej historii zamiast z ostatniego roku
const postB = E.postepy; E.postepy = () => postB().replace(/<div class="ka"><h3>Rekordy w biegu<\/h3>[\s\S]*?(?=<div class="ka"><h3>Jak mocno)/, `<div class="ka"><h3>Twoje biegi<button data-a="biegi">Wszystkie</button></h3><div class="cz4">${[[BG.length, naSl(BG.length, 'bieg', 'biegi', 'biegów')], [tys(sumB(BG, 'km')), 'kilometrów']].map(([a, b]) => `<span><b class="dl">${a}</b><small class="m">${b}</small></span>`).join('')}</div>${DANE.BG.REK.map(([n, s, d]) => wiersz(n, dataK(d), `<span class="dl" style="font-size:24px">${zegarS(s)}</span>`)).join('')}</div>\n  `);

// Przed biegiem trener podaje Twoje własne liczby
const trenB = E.trening; E.trening = (id) => {
  const ik = IKT(id); const h = trenB(id); if (!['bieg', 'gory'].includes(ik)) { return h; }
  const od = dd(DZIS, -365); const gor = ik === 'gory' || /teren/.test(T[id].baz || id); const l = BG.filter((b) => b.d >= od && (gor ? b.ty === 'u' && !startB(b) : b.ty === 'a' && b.km >= 4 && b.hr && b.hr <= 130 && b.up / b.km < 15)); if (l.length < 3) { return h; }
  const t = gor ? `Przez ostatni rok zrobiłeś w górach ${l.length} ${naSl(l.length, 'bieg treningowy', 'biegi treningowe', 'biegów treningowych')}, najczęściej około ${Math.round(srod(l.map((b) => b.km)))} km i ${tys(srod(l.map((b) => b.up)))} m w górę.` : `Twoje spokojne biegi z ostatniego roku miały zwykle tempo ${naMin(Math.round(srod(l.map((b) => b.sek / b.km))))} na kilometr przy tętnie ${srod(l.map((b) => b.hr))}. Policzyłem to z ${l.length} biegów.`;
  return h.replace('<div class="h h2">Przebieg</div>', `<div class="ka" style="margin-top:14px"><h3>Z Twojej historii<button data-a="biegi">Biegi</button></h3><p>${t}</p></div><div class="h h2">Przebieg</div>`);
};


// ===== Sklepy: gotowe zestawy, większe zakupy, wszystkie produkty =====
// Zestawy na rower, bieg i spacer mają w nazwie „W drodze:” i stoją w osobnej zakładce
const WDROGE = (z) => z[0].startsWith('W drodze: ');
const DROGA_RADY = [['Do godziny wysiłku', 'Wystarczy woda. Jedzenie nie jest potrzebne, jeśli jadłeś 2-3 godziny wcześniej.'], ['Ponad 60-90 minut', 'Co 20-30 minut mała porcja czegoś słodkiego i łatwego: banan, daktyle, mus w tubce. Popijaj wodą albo izotonikiem.'], ['Po wysiłku', 'Do godziny białko i węglowodany: jogurt pitny proteinowy z bananem albo kabanosy z bułką.'], ['Na spacer', 'Owoc albo warzywo w zupełności wystarczy.']];
const SK = DANE.SK.S; const PS = DANE.SK.P; const ZRS = DANE.SK.ZR; const DZS = DANE.SK.DZ; let sw = { co: 'szybko', f: 'wszystkie' };
const listaS = () => ust('lista-sklep', { l: [] }).l.filter(([id]) => PS[id]); const naLiscie = (id) => listaS().some((x) => x[0] === id); const zapLS = (l) => zapUst('lista-sklep', { l });
const wartS = (p) => [p.kcal !== null && `${p.kcal} kcal`, p.b !== null && `${p.b} g białka`, p.bl ? `${p.bl} g błonnika` : ''].filter(Boolean).join(', ');
const tabSk = (a) => `<div class="seg sks">${[['', 'Jadłospis'], ...Object.entries(SK).map(([k, s]) => [k, s.n])].map(([k, n]) => `<button class="${a === k ? 'akt' : ''}" data-a="sklep" data-id="${k}">${n}</button>`).join('')}</div>`;
const wPS = (id, ile = '') => { const p = PS[id]; const j = naLiscie(id); return `<div class="rz dod lew"><button data-a="produkt" data-id="${id}"><span class="sr"><b>${p.n}</b><span class="m">${ile || p.por}</span><span class="m">${wartS(p)}</span></span></button><button class="ko ${j ? 'zazn' : ''}" data-a="nalist" data-id="${id}" aria-label="${j ? 'Zdejmij z listy' : 'Dodaj do listy'}: ${p.n}">${i(j ? 'ok' : 'plus')}</button></div>`; };
const sumZ = (l, k) => l.reduce((s, x) => s + (PS[x][k] || 0), 0); const raz = (l) => [...new Set(l)].map((x) => [x, l.filter((y) => y === x).length]);
const wZes = ([n, k, l], nr, s) => `<div class="ka zes"><h3>${n}</h3><p class="m">${k}</p>${raz(l).map(([x, ile]) => `<button class="rw" data-a="produkt" data-id="${x}"><span>${PS[x].n}<small>${ile > 1 ? `${ile} razy ` : ''}${PS[x].por}</small></span>${i('dal', 18)}</button>`).join('')}<div class="w mz" style="margin:12px 0"><span><b class="dl" style="font-size:26px;line-height:1">${sumZ(l, 'kcal')}</b> kcal</span><span><b class="dl" style="font-size:26px;line-height:1">${sumZ(l, 'b')}</b> g białka</span></div><div class="w" style="gap:8px"><button class="cz kol" data-a="zeslist" data-id="${s}" data-n="${nr}">Na listę</button><button class="cz" style="background:var(--ink);box-shadow:none" data-a="zeszj" data-id="${s}" data-n="${nr}">Zjadłem</button></div></div>`;
E.sklep = (s) => {
  const x = SK[s]; const moje = Object.keys(PS).filter((id) => PS[id].s === s); const dz = Object.keys(DZS).filter((d) => moje.some((id) => PS[id].d === d)); const ile = listaS().filter(([id]) => PS[id].s === s).length;
  const war = {
    szybko: () => `<div class="siat zsi">${x.zes.map((z, n) => (WDROGE(z) ? '' : wZes(z, n, s))).join('')}</div>`,
    droga: () => `<div class="ka" style="margin-top:14px"><h3>Jak jeść w drodze</h3>${DROGA_RADY.map(([a, b]) => `<div class="wn"><b>${a}</b><p>${b}</p></div>`).join('')}</div><div class="siat zsi">${x.zes.map((z, n) => (WDROGE(z) ? wZes([z[0].charAt(10).toUpperCase() + z[0].slice(11), z[1], z[2]], n, s) : '')).join('')}</div>`,
    duze: () => `<p style="margin:14px 4px">${s === 'zabka' ? 'Większe zakupy wyjdą taniej w markecie. Gdy zostaje Żabka, ta lista wystarczy na dwa dni.' : 'Lista na około cztery dni dla jednej osoby. Pasuje do szybkich przepisów w aplikacji.'}</p><button class="cz kol" data-a="duzelist" data-id="${s}">Dodaj całą listę do zakupów</button>${dz.filter((d) => x.duze.some(([id]) => PS[id].d === d)).map((d) => `<div class="h h2">${DZS[d]}</div><div class="siat">${x.duze.filter(([id]) => PS[id].d === d).map(([id, n]) => wPS(id, n)).join('')}</div>`).join('')}`,
    prod: () => `${chip([['wszystkie', 'Wszystko'], ...dz.map((d) => [d, DZS[d]])], sw.f, 'skf')}${dz.filter((d) => sw.f === 'wszystkie' || sw.f === d).map((d) => `<div class="h h2" style="margin-top:20px">${DZS[d]}</div><div class="siat">${moje.filter((id) => PS[id].d === d).sort((a, b) => (PS[b].b || 0) - (PS[a].b || 0)).map((id) => wPS(id)).join('')}</div>`).join('')}`,
    nie: () => `<div class="ka" style="margin-top:14px">${x.nie.map(([n, d, z]) => `<div class="wn"><b>${n}</b><p>${d}</p><small class="m">${ZRS[z][0]}</small></div>`).join('')}</div><div class="ka"><h3>Jak czytać etykietę</h3>${[['Białko', 'W gotowym daniu szukaj co najmniej 20 g w opakowaniu.'], ['Błonnik', 'Dobre pieczywo ma ponad 6 g na 100 g.'], ['Sól', 'Powyżej 1,5 g na 100 g to już dużo.'], ['Cukier w nabiale', 'Naturalny skyr i jogurt mają około 4 g. Wszystko ponad to ktoś dosypał.'], ['Skład', 'Pierwszego składnika jest najwięcej.']].map(([a, b]) => `<div class="wn"><b>${a}</b><p>${b}</p></div>`).join('')}</div>`,
  };
  return `<div class="s szer"><div class="gora"><div class="h h1">${x.n}</div><button class="ko" data-a="idz" data-id="zakupy" aria-label="Zakupy">${i('kosz')}</button></div>${tabSk(s)}${chip([['szybko', 'Coś na szybko'], ['droga', 'W drodze'], ['duze', 'Większe zakupy'], ['prod', 'Wszystkie produkty'], ['nie', 'Czego unikać']], sw.co, 'skco')}${ile ? `<button class="zm" style="margin-top:12px" data-a="idz" data-id="zakupy"><span>Na liście: ${ile} ${naSl(ile, 'produkt', 'produkty', 'produktów')}</span>${i('dal', 20)}</button>` : ''}<div style="margin-top:14px">${war[sw.co]()}</div><p class="m" style="font-size:15px;margin:18px 4px">Asortyment zależy od sklepu i zmienia się co kilka tygodni. Przed zakupem zerknij na etykietę.</p></div>`;
};
const stJedz = E.jedzenie; E.jedzenie = () => stJedz().replace('<div class="seg" style="margin-bottom:12px">', `${tabSk('')}<div class="seg" style="margin-bottom:12px">`);
const zjadlem = (l) => { zapDzien(DZIS, { poza: [...(dzien(DZIS).poza || []), ...l] }); wczytajDzien(); };
// Produkty ze sklepów stoją na górze tej samej listy zakupów
const stZak = E.zakupy; E.zakupy = () => { const h = stZak(); const l = listaS(); if (!l.length) { return h.replace('<div class="h h2">', `<button class="zm" style="margin-top:12px" data-a="sklep" data-id="biedronka"><span>Dobierz produkty w sklepie</span>${i('dal', 20)}</button><div class="h h2">`); }
  const b = Object.keys(SK).filter((s) => l.some(([id]) => PS[id].s === s)).map((s) => `<div class="h h2">${SK[s].n}</div><div class="ka" style="padding:4px 16px">${l.filter(([id]) => PS[id].s === s).map(([id, ile]) => `<button class="zak ${odh.has(id) ? 'ok' : ''}" data-a="odh" data-id="${id}" aria-pressed="${odh.has(id)}"><span class="o">${odh.has(id) ? i('ok', 18) : ''}</span><span class="t">${PS[id].n}</span><span class="m">${ile || '1 sztuka'}</span></button>`).join('')}</div>`).join(''); return h.replace('<div class="h h2">', `${b}<button class="zm" data-a="czysclist"><span>Wyczyść listę ze sklepów</span>${i('x', 18)}</button><div class="h h1" style="font-size:28px;margin:26px 4px 0">Do jadłospisu</div><div class="h h2">`); };
const dodajLS = (l) => { const s = listaS(); l.forEach(([id, ile]) => { if (!s.some((x) => x[0] === id)) { s.push([id, ile]); } odh.delete(id); }); zapLS(s); zapUst('zakupy', { od: DZIS, l: [...odh] }); };
Object.assign(AK, {
  sklep: (d) => { if (stos.at(-1)[0] === 'sklep') { stos.pop(); } if (!d) { stos = [['jedzenie']]; rysuj(); return; } if (stos.at(-1)[0] !== 'jedzenie') { stos = [['jedzenie']]; } sw.f = 'wszystkie'; idz('sklep', d); }, skco: flt(sw, 'co'), skf: flt(sw, 'f'),
  nalist: (d) => { const l = listaS(); if (naLiscie(d)) { zapLS(l.filter((x) => x[0] !== d)); } else { const q = SK[PS[d].s].duze.find((x) => x[0] === d); dodajLS([[d, sw.co === 'duze' && q ? q[1] : '']]); } zamA(); rysuj(true); },
  zeslist: (d, b) => { dodajLS(raz(SK[d].zes[b.dataset.n][2]).map(([id, n]) => [id, n > 1 ? `${n} sztuki` : ''])); rysuj(true); komunikat('Dodane do zakupów'); }, duzelist: (d) => { dodajLS(SK[d].duze); rysuj(true); komunikat('Cała lista jest w zakupach'); }, czysclist: () => { zapLS([]); rysuj(true); },
  zeszj: (d, b) => { const [n, , l] = SK[d].zes[b.dataset.n]; zjadlem([{ n: `${SK[d].n}: ${n.toLowerCase()}`, kcal: sumZ(l, 'kcal'), b: sumZ(l, 'b') }]); komunikat('Dopisane do dzisiejszego jedzenia'); }, zjprod: (d) => { const p = PS[d]; zjadlem([{ n: p.n, kcal: p.kcal || 0, b: p.b || 0 }]); zamA(); rysuj(true); komunikat('Dopisane do dzisiejszego jedzenia'); },
  produkt: (d) => { const p = PS[d]; const z = ZRS[p.zr]; arkusz(`<div class="h" style="font-size:26px;margin:0 4px 4px">${p.n}</div><p class="m" style="margin:0 4px 12px">${SK[p.s].n}, ${p.por}</p><div class="ka">${[['Kalorie', p.kcal, 'kcal'], ['Białko', p.b, 'g'], ['Błonnik', p.bl, 'g']].map(([n, v, j]) => `<div class="rg"><span>${n}</span><b class="dl">${v === null ? 'brak danych' : `${v} ${j}`}</b></div>`).join('')}</div>${p.uw ? `<p style="margin:0 4px 12px">${p.uw}.</p>` : ''}<p class="m" style="font-size:15px;margin:0 4px 14px">Źródło: ${z[1] ? `<a href="${z[1]}" target="_blank" rel="noopener" style="color:inherit">${z[0]}</a>` : z[0]}</p><button class="cz kol" data-a="nalist" data-id="${d}">${naLiscie(d) ? 'Zdejmij z listy zakupów' : 'Dodaj do listy zakupów'}</button>${p.kcal === null ? '' : `<button class="cz" style="margin-top:8px;background:var(--ink);box-shadow:none" data-a="zjprod" data-id="${d}">Zjadłem to dzisiaj</button>`}`); },
}); Object.assign(ZAKL, { sklep: 'jedz' });

// ===== WYZWANIA NA BIEŻNI (Domyos Run500) =====
// Wyzwanie to lista odcinków [km, nachylenie w %]. Czas każdego odcinka liczy się z prędkości.
// h i hk to prawdziwa wysokość startu i końca, m to miejsca po drodze.
// Nowe wyzwanie: dopisz wpis do WZ, resztę (trening, profil, głos, zapis) moduł robi sam.
const WZ_MAX = { p: 10, v: 16 }; const WZ_MIN_V = 3; const WZ_KROK_V = 0.5; const WZ_V0 = 6;
const WZ_ROZGRZ = { min: 5, v: 5 }; const WZ_UPRZEDZ = 15; // sekundy przed zmianą nachylenia
const WZ = {
  morskie: { n: 'Morskie Oko', f: 'szczyt', h: 984, hk: 1404, po: 'Asfalt z Palenicy Białczańskiej do schroniska.', o: [[0.7, 2], [1.3, 5], [0.6, 6], [1.3, 2], [1.1, 6], [2.8, 7], [0.4, 5], [0.4, 3]], m: [[3, 'Wodogrzmoty Mickiewicza'], [7, 'Włosienica'], [8.6, 'Schronisko']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK, zaokrąglone do pełnych procentów.' },
  morskie1: { n: 'Morskie Oko, pierwsza część', f: 'las', h: 984, hk: 1118, po: 'Początek tej samej drogi, do miejsca, gdzie zaczyna się długi podbieg. Dobry na pierwszy raz.', o: [[0.7, 2], [1.3, 5], [0.6, 6], [1.3, 2]], m: [[3, 'Wodogrzmoty Mickiewicza'], [3.9, 'Początek długiego podbiegu']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK, zaokrąglone do pełnych procentów.' },
  rownica: { n: 'Równica', f: 'laka', h: 371, hk: 769, po: 'Droga z Ustronia pod szczyt. Krótsza od Morskiego Oka, ale bardziej stroma.', o: [[0.4, 5], [0.6, 10], [0.3, 6], [0.6, 9], [1.4, 8], [0.4, 6], [1.2, 8], [0.3, 4], [0.3, 1]], m: [[5.5, 'Koniec drogi']], zr: 'Profil drogi: OpenStreetMap i dane wysokościowe GUGiK. Krótkie odcinki powyżej 10% są przycięte, bo tyle ma bieżnia.' },
  pion: { n: '250 metrów w pionie', f: 'szczyt', h: 0, po: 'Cały czas najwyższe nachylenie. Cztery takie treningi dają kilometr w górę.', o: [[2.5, 10]], m: [] },
  piramida: { n: 'Piramida', f: 'park', h: 0, po: 'Co 250 metrów inne nachylenie: najpierw rośnie do 10%, potem spada.', o: [[0.25, 2], [0.25, 4], [0.25, 6], [0.25, 8], [0.25, 10], [0.25, 8], [0.25, 6], [0.25, 4], [0.25, 2]], m: [] },
};
const wzUst = () => ({ v: {}, glos: 1, ...ust('bieznia', {}) });
const wzV = (id) => wzUst().v[id] || WZ_V0;
const wzKm = (id) => WZ[id].o.reduce((s, x) => s + x[0], 0);
const wzWzn = (id) => Math.round(WZ[id].o.reduce((s, [km, p]) => s + km * p * 10, 0));
const wzL = (x, po = 1) => x.toFixed(po).replace('.', ',');
const wzLv = (v) => (v % 1 ? wzL(v) : String(v));

// Trudność etapu (1-4) do wykresu i punktów: rośnie z nachyleniem i prędkością
const wzTrud = (p, v) => { const t = v * (1 + p * 0.09); return t < 6 ? 1 : t < 9 ? 2 : t < 12 ? 3 : 4; };

// Zamienia wyzwanie na zwykły trening z etapami, żeby działał zapis i wznawianie z reszty aplikacji
function wzBuduj(id) {
  const v = wzV(id); const spokojnie = (n) => [n, WZ_ROZGRZ.min, 1, '', { p: 0, v: WZ_ROZGRZ.v, km: 0 }];
  const et = [spokojnie('Rozgrzewka'), ...WZ[id].o.map(([km, p]) => [`${p}%`, (km / v) * 60, wzTrud(p, v), '', { p, v: 0, km }]), spokojnie('Schłodzenie')];
  T[`wyz_${id}`] = { n: WZ[id].n, r: 'mocny', min: Math.round(et.reduce((s, e) => s + e[1], 0)), f: WZ[id].f, po: WZ[id].po, et, wer: 1, wyz: id };
}
Object.keys(WZ).forEach(wzBuduj);
const wzSesja = () => !!(sesja && T[sesja.id] && T[sesja.id].wyz);
const wzTrwa = () => wzSesja() && stos.at(-1)[0] === 'etap';

// Miejsce na trasie: ile km i metrów w górę od startu wyzwania (bez rozgrzewki)
function wzMiejsce() {
  let km = 0; let up = 0;
  T[sesja.id].et.forEach((e, n) => {
    if (n > sesja.nr) { return; }
    const czesc = n < sesja.nr ? 1 : 1 - Math.max(0, sesja.zost) / sesja.cal;
    km += e[4].km * czesc; up += e[4].km * e[4].p * 10 * czesc;
  });
  return { km, up };
}

// ----- Profil trasy -----
function wzProfil(id, km = null, wys = 110) {
  const W = 340; const suma = wzKm(id); const gora2 = Math.max(wzWzn(id), 1); const x = (k) => (k / suma) * W; const y = (u) => wys - 6 - (u / gora2) * (wys - 26);
  let k = 0; let u = 0; const pola = WZ[id].o.map(([d, p]) => { const a = [k, u]; k += d; u += d * p * 10; return `<polygon points="${x(a[0])},${wys} ${x(a[0])},${y(a[1])} ${x(k)},${y(u)} ${x(k)},${wys}" fill="color-mix(in srgb,var(--akc) ${18 + p * 8}%,#fff)"/>`; }).join('');
  return `<svg class="wz-prof" viewBox="0 -8 ${W} ${wys + 8}" role="img" aria-label="Profil: ${wzL(suma)} km, ${wzWzn(id)} m w górę">${pola}${km === null ? '' : `<g id="wzpkt" data-w="${wys}"><line y1="0" y2="${wys}" stroke="var(--t)" stroke-width="2"/><circle r="7" fill="var(--t)" stroke="#fff" stroke-width="2.5"/></g>`}</svg>`;
}

// ----- Ekrany -----
const wzHist = (id) => Magazyn.lista('trening').filter((x) => x.dane.typ === `wyz_${id}`);
E.wyzwania = () => `<div class="s szer">${gora('Wyzwania na bieżni')}<p style="margin:0 4px 14px">Prawdziwe drogi i podbiegi. Trener podaje nachylenie i mówi, kiedy je zmienić.</p><div class="siat">${Object.keys(WZ).map((id) => { const ile = wzHist(id).length; return `<button class="tk" data-a="wzpokaz" data-id="${id}"><div class="g"><b class="n">${WZ[id].n}${i('dal', 20)}</b><div class="l">${liczby([[wzL(wzKm(id)), 'km'], [wzWzn(id), 'm w górę'], [hm(T[`wyz_${id}`].min), 'h']]).slice(15)}<p class="d">${ile ? `Zrobione ${ile} ${ile === 1 ? 'raz' : 'razy'}` : WZ[id].po}</p></div>${wzProfil(id, null, 70)}</button>`; }).join('')}</div></div>`;

E.wyzwanie = (id) => {
  const z = WZ[id]; const t = T[`wyz_${id}`]; const v = wzV(id); let czas = WZ_ROZGRZ.min * 60; let km = 0;
  const wiersze = z.o.map(([d, p]) => { const r = `<tr><td>${wzL(km, d < 0.3 ? 2 : 1)} km</td><td>${naMin(Math.round(czas))}</td><td><b>${p}%</b></td><td>${naMin(Math.round((d / v) * 3600))}</td></tr>`; km += d; czas += (d / v) * 3600; return r; }).join('');
  const h = wzHist(id);
  return `<div class="s">${gora('Wyzwanie')}<div class="h h1" style="margin:0 4px 6px">${z.n}</div><p style="margin:0 4px 14px">${z.po}</p>
  <div class="ka">${wzProfil(id)}<div class="wz-licz">${[[wzL(wzKm(id)), 'km'], [wzWzn(id), 'm w górę'], [hm(t.min), 'h razem']].map(([a, b]) => `<span><b class="dl">${a}</b> ${b}</span>`).join('')}</div></div>
  <div class="ka w mz"><span><b>Prędkość</b><small class="m" style="display:block">${v < 7 ? 'marsz' : v < 8 ? 'trucht' : 'bieg'}</small></span>${wzPredkosc(v)}</div>
  <button class="cz kol" style="margin-bottom:12px" data-a="start" data-id="wyz_${id}">${i('gra', 22)}Zaczynam</button>
  <div class="ka"><h3>Kiedy zmienić nachylenie</h3><table class="wz-tab"><thead><tr><th>Trasa</th><th>Zegar</th><th>Ustaw</th><th>Przez</th></tr></thead><tbody><tr><td>rozgrzewka</td><td>0:00</td><td><b>0%</b></td><td>${WZ_ROZGRZ.min}:00</td></tr>${wiersze}<tr><td>schłodzenie</td><td>${naMin(Math.round(czas))}</td><td><b>0%</b></td><td>${WZ_ROZGRZ.min}:00</td></tr></tbody></table></div>
  ${h.length ? `<div class="ka"><h3>Poprzednie próby</h3>${h.slice(0, 5).map((x) => `<div class="rg"><span>${dataS(x.data)}<small>${esc(x.dane.uwagi || '')}</small></span><b>${x.dane.min} min</b></div>`).join('')}</div>` : ''}
  <p class="m" style="margin:4px">Klips bezpieczeństwa przypięty do ubrania przez cały czas.${z.zr ? ` ${z.zr}` : ''}</p></div>`;
};
const wzPredkosc = (v) => `<div class="w wz-v"><button class="ko" data-a="wzv" data-id="-${WZ_KROK_V}" aria-label="Wolniej">${i('minus')}</button><b class="dl">${wzLv(v)} <small>km/h</small></b><button class="ko" data-a="wzv" data-id="${WZ_KROK_V}" aria-label="Szybciej">${i('plus')}</button></div>`;

const wzStEtap = E.etap;
E.etap = () => {
  if (!wzSesja()) { return wzStEtap(); }
  const t = T[sesja.id]; const id = t.wyz; const e = t.et[sesja.nr][4]; const na = t.et[sesja.nr + 1]; const glos = wzUst().glos; const trasa = !!e.km;
  return `<div class="s pelny wz-bieg"><div class="gora"><button class="ko" data-a="zakoncz" aria-label="Zakończ">${i('x')}</button><b>${trasa ? WZ[id].n : t.et[sesja.nr][0]}</b><button class="ko wz-glos ${glos ? 'akt' : ''}" data-a="wzglos" aria-pressed="${!!glos}">Głos</button></div>
  <div class="wz-duze"><span>Nachylenie</span><b class="num">${e.p}%</b></div>
  <div class="ka w mz"><b>Prędkość</b>${trasa ? wzPredkosc(wzV(id)) : `<b class="dl wz-stala">${e.v} <small>km/h</small></b>`}</div>
  <div class="ka wz-nast" id="wznast"><span><small>${na ? 'Zmiana za' : 'Koniec za'}</small><b class="dl" id="wzczas"></b></span><span><small>${na ? 'Potem' : ''}</small><b class="dl">${na ? `${na[4].p}%` : ''}</b></span></div>
  <div class="ka">${wzProfil(id, 0, 84)}<div class="w mz wz-gdzie"><b id="wzkm"></b><b id="wzwys"></b></div><p class="m" id="wzcel"></p></div>
  <div class="w" style="gap:8px;margin-top:auto"><button class="cz" data-a="pauza">${sesja.pauza ? `${i('gra', 20)}Wznów` : `${i('pau', 20)}Pauza`}</button><button class="cz kol" data-a="nast">${na ? 'Pomiń odcinek' : 'Koniec'}</button></div></div>`;
};

// Odświeża liczby i kropkę na profilu bez rysowania całego ekranu
function wzOdswiez() {
  const c = $('#wzczas'); if (!c) { stopZ(); return; }
  const z = WZ[T[sesja.id].wyz]; const suma = wzKm(T[sesja.id].wyz); const { km, up } = wzMiejsce(); const g = $('#wzpkt'); const wys = Number(g.dataset.w); const cel = z.m.find(([k]) => k > km + 0.005);
  c.textContent = naMin(Math.ceil(Math.max(0, sesja.zost))); $('#wznast').classList.toggle('zaraz', sesja.zost <= WZ_UPRZEDZ);
  const x = (km / suma) * 340; const y = wys - 6 - (up / Math.max(1, wzWzn(T[sesja.id].wyz))) * (wys - 26);
  g.setAttribute('transform', `translate(${x} 0)`); g.querySelector('circle').setAttribute('cy', y); g.querySelector('line').setAttribute('y1', y);
  $('#wzkm').textContent = `${wzL(km, 2)} z ${wzL(suma)} km`; $('#wzwys').textContent = z.h ? `${Math.round(z.h + (up / wzWzn(T[sesja.id].wyz)) * (z.hk - z.h))} m n.p.m.` : `${Math.round(up)} m w górę`;
  $('#wzcel').textContent = cel ? `${cel[1]} za ${wzL(cel[0] - km)} km` : '';
}
const wzStPoziom = poziom; poziom = function () { if (wzSesja()) { wzOdswiez(); } else { wzStPoziom(); } };

// ----- Głos i niegasnący ekran -----
function wzMow(tekst) {
  if (!wzUst().glos || !window.speechSynthesis) { return; }
  const m = new SpeechSynthesisUtterance(tekst); m.lang = 'pl-PL'; speechSynthesis.cancel(); speechSynthesis.speak(m);
}
let wzEkran = null;
async function wzNieGas() {
  if (wzEkran || !wzTrwa()) { return; }
  try { const b = await navigator.wakeLock.request('screen'); if (!wzTrwa()) { b.release(); return; } wzEkran = b; b.addEventListener('release', () => { wzEkran = null; }); } catch { if (!sesja.wzInfo) { sesja.wzInfo = 1; komunikat('Wyłącz wygaszanie ekranu w telefonie'); } }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { wzNieGas(); } });
const wzStRys = rysuj; rysuj = function (z) { wzStRys(z); if (!wzTrwa() && wzEkran) { wzEkran.release(); } };

// ----- Zegar -----
// Gdy telefon przyśnie, zaległy czas przechodzi na kolejne odcinki, bo bieżnia i tak jedzie dalej
function wzZegar() {
  stopZ(); let t = Date.now(); const { et } = T[sesja.id];
  zeg = setInterval(() => {
    const n = Date.now(); const minelo = (n - t) / 1000; t = n;
    if (sesja.pauza) { return; }
    sesja.zost -= minelo; let zmiana = false;
    while (sesja.zost <= 0) {
      sesja.nr += 1; zmiana = true;
      if (sesja.nr >= et.length) { etapuj(); return; }
      sesja.cal = T[sesja.id].et[sesja.nr][1] * 60; sesja.zost += sesja.cal;
    }
    if (zmiana) { zamien('etap'); wzMow(`Teraz ${et[sesja.nr][4].p} procent`); return; }
    const na = et[sesja.nr + 1];
    if (na && sesja.zost <= WZ_UPRZEDZ && sesja.wzZap !== sesja.nr) { sesja.wzZap = sesja.nr; wzMow(`Za chwilę nachylenie ${na[4].p} procent`); }
    poziom();
  }, 250);
}
const wzStEtapuj = etapuj; etapuj = function (nowy) {
  if (wzSesja() && sesja.nr >= T[sesja.id].et.length && !sesja.wzWynik) { sesja.zost = 0; sesja.cal = 1; wzPodsumuj(); }
  wzStEtapuj(nowy);
  if (wzTrwa()) { wzZegar(); wzNieGas(); wzMow(`Nachylenie ${T[sesja.id].et[sesja.nr][4].p} procent`); }
};

// ----- Koniec: wynik trafia do notatki, a z nią do historii -----
function wzPodsumuj() {
  const { km, up } = wzMiejsce(); const pom = sesja.wzPom || { km: 0, up: 0 }; const id = T[sesja.id].wyz;
  sesja.wzWynik = `${wzL(Math.max(0, km - pom.km))} z ${wzL(wzKm(id))} km, ${Math.round(Math.max(0, up - pom.up))} m w górę, prędkość ${wzLv(wzV(id))} km/h`;
  if (!sesja.uw) { sesja.uw = sesja.wzWynik; }
}
const wzStKoniec = E.koniec; E.koniec = () => { if (wzSesja() && !sesja.wzWynik) { wzPodsumuj(); } return wzStKoniec(); };
const wzStTrening = E.trening; E.trening = (id) => (T[id].wyz ? E.wyzwanie(T[id].wyz) : wzStTrening(id));

const wzStNast = AK.nast;
Object.assign(AK, {
  wyzwania: () => idz('wyzwania'), wzpokaz: (d) => idz('wyzwanie', d),
  wzglos: () => { const u = wzUst(); zapUst('bieznia', { ...u, glos: u.glos ? 0 : 1 }); if (u.glos && window.speechSynthesis) { speechSynthesis.cancel(); } rysuj(true); },
  // Zmiana prędkości w trakcie skraca albo wydłuża resztę odcinka, miejsce na trasie zostaje to samo
  wzv: (d) => {
    const id = wzTrwa() ? T[sesja.id].wyz : T[stos.at(-1)[1]] ? T[stos.at(-1)[1]].wyz : stos.at(-1)[1]; const u = wzUst(); const v = Math.min(WZ_MAX.v, Math.max(WZ_MIN_V, wzV(id) + Number(d)));
    zapUst('bieznia', { ...u, v: { ...u.v, [id]: v } }); wzBuduj(id);
    if (wzTrwa()) { const cal = T[sesja.id].et[sesja.nr][1] * 60; sesja.zost *= cal / sesja.cal; sesja.cal = cal; }
    rysuj(true);
  },
  nast: (...a) => {
    if (wzTrwa()) { const e = T[sesja.id].et[sesja.nr][4]; const km = (e.km * Math.max(0, sesja.zost)) / sesja.cal; const p = sesja.wzPom || { km: 0, up: 0 }; sesja.wzPom = { km: p.km + km, up: p.up + km * e.p * 10 }; }
    wzStNast(...a);
  },
});

// Musi być na końcu, po wszystkich zmianach ekranu treningu
const bezStTr = E.trening; E.trening = (id) => bezNaTr(id, bezStTr(id));

// ----- Gotowość do treningu 0-100: obciążenie 40, HRV 35, sen 25. Gdy czegoś brakuje, liczy się reszta. -----
const WAGI = { obc: 40, hrv: 35, sen: 25 }; const MIN_NOCY = 14; const PROG_LEKKO = 50;
const SUFIT = { alarm: 24, noc: 49, zmeczenie: 49, dolek: 49 }; // ocena nocy zawsze ma pierwszeństwo przed samą liczbą
const ogrG = (x) => Math.max(0, Math.min(100, x)); const srG = (l) => l.reduce((a, b) => a + b, 0) / l.length;
function gotP() {
  const N = DANE.NOCE; const f = PRZEB.find((x) => x.d === dd(DZIS, -1)) || PRZEB.at(-1); const cz = [];
  const r = f.zmeczenie / Math.max(1, f.kondycja); cz.push(['Obciążenie', WAGI.obc, ogrG(100 - (r - 0.8) * 83), `Zmęczenie ${Math.round(f.zmeczenie)} przy kondycji ${Math.round(f.kondycja)}.`]);
  const noc = [0, 1].map((n) => dd(DZIS, -n)).find((x) => N[x] && N[x].hrv); const bz = [...Array(42)].map((_, n) => N[dd(DZIS, -n - 3)]).filter((x) => x && x.hrv).map((x) => x.hrv);
  if (noc && bz.length >= MIN_NOCY) { cz.push(['HRV w nocy', WAGI.hrv, ogrG(80 + (N[noc].hrv / srG(bz) - 1) * 250), `${N[noc].hrv} ms, zwykle około ${Math.round(srG(bz))}.`]); }
  const sn = [0, 1, 2].map((n) => N[dd(DZIS, -n)]).filter((x) => x && x.sen).map((x) => x.sen);
  if (sn.length) { cz.push(['Sen', WAGI.sen, ogrG(100 - Math.max(0, 480 - srG(sn)) * 0.42), sn.length > 1 ? `Średnio ${hm(srG(sn))} h z ostatnich ${sn.length} nocy.` : `${hm(sn[0])} h z jednej nocy.`]); }
  const p = Math.round(cz.reduce((a, x) => a + x[1] * x[2], 0) / cz.reduce((a, x) => a + x[1], 0)); const s = SUFIT[RANO.stan];
  return { p: s === undefined ? p : Math.min(p, s), sufit: s !== undefined && p > s, cz };
}
const POZG = [[25, 'Czas na odpoczynek', 'Ostatnie dni dużo Cię kosztowały. Odpuść trening albo wyjdź na krótki spacer.', '#8f1414', '#e0261d', '#ff8a5c'], [50, 'Niska gotowość', 'Organizm jeszcze się regeneruje. Wybierz coś lekkiego i połóż się wcześniej.', '#a33a05', '#ef5a0c', '#ffb14a'], [70, 'Umiarkowana gotowość', 'Trenuj zgodnie z planem, bez dokładania serii i kilometrów.', '#0a7a1c', '#12b52c', '#d8ff3e'], [85, 'Wysoka gotowość', 'Możesz zrobić cały trening z planu, także mocniejszy.', '#0566a6', '#0a8fe0', '#8fe6ff'], [101, 'Pełna gotowość', 'Jesteś wypoczęty. To dobry dzień na mocny trening albo start.', '#7a0fa8', '#b012e6', '#ffb0f6']];
function pasG() {
  const { p } = gotP(); const [, n, t, a, b, c] = POZG.find((x) => p < x[0]);
  const zost = GDN[DZIS] ? (KAL[DZIS].p || []).filter((id) => !GDN[DZIS].some((g) => g.ik === IKT(id))) : []; const op = odpuszczam() ? odpuscTekst() : GDN[DZIS] && zost.length ? `W planie zostało: ${zost.map((id) => T[id].n).join(', ')}. ${p < PROG_LEKKO ? 'Przy tej gotowości zrób to spokojniej albo krócej.' : 'Możesz to zrobić według planu.'}` : GDN[DZIS] ? 'Dzisiejszy trening masz zrobiony. Zjedz porządny posiłek i połóż się o swojej porze.' : RANO.stan in SUFIT ? RANO.tekst.join(' ') : [t, RANO.malySen ? RANO.tekst[1] : ''].filter(Boolean).join(' ');
  return `<div class="goto" style="--c1:${a};--c2:${b};--c3:${c};--p:${p}%"><div class="tlo"></div><div class="wyp"></div><div class="gl"><div><div class="h">Dziś<span>${dataS(DZIS)}</span></div><div class="dzt">${DNP[nrD(DZIS)]}</div>${slZnak(DZIS)}</div><button class="ko" data-a="idz" data-id="ustawienia" aria-label="Ustawienia">${DANE.IMIE[0]}</button></div><button class="pasg" data-a="skadgot" aria-label="Gotowość ${p} procent, skąd ten wynik"><i></i><b>${p}<small>%</small></b></button><div class="op"><div class="h">${n}</div><p>${op}</p><button data-a="skadgot">Skąd ten wynik</button><button data-a="nocjak">${nocPowody().length ? 'Ocena nocy' : 'Miałem złą noc'}</button></div></div>`;
}
AK.skadgot = () => { const g = gotP(); arkusz(`<div class="h" style="font-size:28px;margin:0 4px 6px">Gotowość ${g.p}%</div><div style="margin:0 4px">${g.cz.map(([n, w, v, o]) => `<div class="cel" style="margin-top:16px"><div class="w mz"><b>${n}</b><b>${Math.round(v)}%</b></div><div class="pa"><i style="width:${v}%"></i></div><p class="m" style="font-size:15px;margin-top:5px">${o} Waga ${w} na 100.</p></div>`).join('')}${g.sufit ? '<p style="margin-top:16px">Wynik jest obniżony, bo raport poranny zaleca dziś lżejszy dzień.</p>' : ''}${g.cz.length < 3 ? '<p style="margin-top:16px">Brakuje części danych z nocy, więc wynik liczy się z tego, co jest.</p>' : ''}<p class="m" style="margin-top:16px">To wskazówka liczona z treningów i danych z zegarka. Gdy czujesz się inaczej, zaufaj sobie.</p></div><button class="cz" style="margin-top:20px" data-a="zamark">Zamknij</button>`); };

// ----- Postępy: osiem tygodni w kropkach i podział intensywności -----
const KOLS = ['#16b8a6', '#129bff', '#2fb84a', '#ffb31f', '#ff4b2e'];
function kropki() {
  const ty = [...Array(8)].map((_, n) => dd(ponD(DZIS), -7 * (7 - n))); const t = ty.map((p) => [...Array(7)].map((_, n) => zrobMin(dd(p, n)) || 0)); const mx = Math.max(1, ...t.flat());
  return `<div class="ka"><h3>Ostatnie 8 tygodni</h3><div class="mac"><span></span>${DN.map((x) => `<span class="m">${x}</span>`).join('')}<span></span>${ty.map((p, n) => `<span class="m l">${dt(p).getUTCDate()}.${p.slice(5, 7)}</span>${t[n].map((v) => `<span class="krp"><i style="--s:${v ? 5 + 17 * Math.sqrt(v / mx) : 2}px"></i></span>`).join('')}<b>${hm(t[n].reduce((a, b) => a + b, 0))}</b>`).join('')}</div><p class="m" style="font-size:15px">Im większa kropka, tym dłużej ćwiczyłeś. Po prawej czas z całego tygodnia.</p></div>`;
}
function strefyP() {
  const o = DANE.GAR.filter((g) => g.d >= dd(DZIS, -28) && g.hr); const st = STREFY.map(([n, a, b], q) => [n, o.filter((g) => g.hr >= a && g.hr < b).reduce((s, g) => s + g.min, 0), KOLS[q]]); const s = st.reduce((a, x) => a + x[1], 0) || 1;
  return `<div class="ka"><h3>Jak mocno trenujesz</h3><div class="pasS">${st.filter((x) => x[1]).map((x) => `<i style="flex:${x[1]};background:${x[2]}"></i>`).join('')}</div>${st.map((x) => `<div class="str2"><i style="background:${x[2]}"></i><span>${x[0]}</span><small class="m">${hm(x[1])} h</small><b>${Math.round((x[1] / s) * 100)}%</b></div>`).join('')}<p class="m" style="font-size:15px;margin-top:10px">Ostatnie 4 tygodnie, według średniego tętna całego treningu.</p></div>`;
}
const gotPost = E.postepy; E.postepy = () => gotPost().replace(/<div class="ka"><h3>Godziny w tygodniu[\s\S]*?(?=<div class="ka")/, '').replace(/<div class="ka"><h3>Jak mocno trenujesz[\s\S]*?(?=<div class="ka")/, '').replace('<div class="siatka">', () => `<div class="dwa">${kropki()}${strefyP()}</div><div class="siatka">`);


// ----- Analiza treningu z zegarka: liczby, wykresy, kilometry, porównanie i wnioski trenera -----
const AN_PRZED = 'trener-an-'; const AN_MAKS = 25; // tyle analiz trzymamy w telefonie
const PROG = { dryfDobry: 3, dryfWysoki: 5, kadNiska: 163, kadSpadek: 4, nadPlanem: 20, wPlanie: 10, efLepiej: 3, efGorzej: -5, slabnie: 6, przyspiesza: 2 };
const PODOBNY = 0.35; const MIN_PODOBNYCH = 2; const MIN_STALY = 30; // minut biegu, od których dryf tętna ma sens
const KM_AUTO = [900, 1100]; // okrążenia co kilometr ustawione w zegarku pokazujemy jako kilometry
const anTrwa = {}; const anBlad = {};

// Garmin podaje kadencję biegu na jedną nogę, czyli o połowę mniejszą
const kadB = (v, bieg) => (v && bieg && v < 120 ? v * 2 : v);
const tempoS = (mps) => (mps > 0 ? Math.round(1000 / mps) : null); // sekundy na kilometr
const anDaj = (iv) => { try { return przeliczSz(iv, JSON.parse(localStorage.getItem(AN_PRZED + iv))); } catch { return null; } };
function anZapisz(iv, sz) {
  const klucze = Object.keys(localStorage).filter((k) => k.startsWith(AN_PRZED)); if (klucze.length >= AN_MAKS) { localStorage.removeItem(klucze[0]); }
  try { localStorage.setItem(AN_PRZED + iv, JSON.stringify(sz)); } catch { /* pełna pamięć: analiza i tak się pokaże */ }
}
async function anPobierz(iv) {
  if (anTrwa[iv]) { return; } anTrwa[iv] = true; delete anBlad[iv];
  try { const o = await Magazyn.funkcja('intervals', { szczegoly: iv }); if (!o || !o.szczegoly) { throw new Error('stara funkcja'); } anZapisz(iv, o.szczegoly); } catch (e) { anBlad[iv] = e.message; }
  anTrwa[iv] = false; if (stos.at(-1)[0] === 'analiza' && stos.at(-1)[1] === iv) { rysuj(); }
}

// Zakres tętna z planu na ten dzień, np. „tętno 120-145” albo „tętno poniżej 120”
function zakresPlanu(g) {
  const d = KAL[g.d]; if (!d) { return null; } const id = d.p.find((x) => IKT(x) === g.ik); if (!id || !T[id].et) { return null; }
  const e = T[id].et.filter((x) => /tętno/.test(x[3] || '')).sort((a, b) => b[1] - a[1])[0]; if (!e) { return null; }
  const m = e[3].match(/(\d+)-(\d+)/); const p = e[3].match(/poniżej (\d+)/);
  return m ? { od: +m[1], do: +m[2], n: T[id].n } : p ? { od: 0, do: +p[1], n: T[id].n } : null;
}
const anPodobne = (g, sz) => (sz.podobne || []).filter((x) => x.ruch > 0 && (g.km ? x.metry > 0 && Math.abs(x.metry / (g.km * 1000) - 1) <= PODOBNY : Math.abs(x.ruch / 60 / g.min - 1) <= PODOBNY));
const naUderzenie = (mps, hr) => (mps > 0 && hr > 0 ? (mps * 60) / hr : null); // metry na jedno uderzenie serca
const p2 = (x) => (Math.round(x * 100) / 100).toFixed(2).replace('.', ','); const srA = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const procW = (a, b) => Math.round((a / b - 1) * 100);

// Wnioski: najpierw to, nad czym warto pracować, potem to, co wyszło dobrze
function wnioski(g, sz) {
  const w = []; const bieg = !!g.bieg; const t = sz.trening || {}; const wy = sz.wykres || {}; const odc = (sz.odcinki || []).filter((o) => o.metry >= 500); const biez = g.bieznia || /bieżni/i.test(g.ty);
  const plan = zakresPlanu(g); const hr = (wy.tetno || []).filter((x) => x > 0);
  if (plan && hr.length) {
    const nad = Math.round((hr.filter((x) => x > plan.do).length / hr.length) * 100);
    if (nad > PROG.nadPlanem) { w.push(['uw', 'Tętno ponad planem', `Przez ${nad}% czasu tętno było powyżej ${plan.do}, a plan na ${plan.n.toLowerCase()} zakładał ${plan.od ? `${plan.od}-${plan.do}` : `poniżej ${plan.do}`}. Następnym razem zwolnij na podbiegach i w drugiej połowie, nawet do marszu.`]); } else if (nad <= PROG.wPlanie) { w.push(['ok', 'Tętno zgodne z planem', `Prawie cały trening zmieścił się w zakresie z planu, tylko ${nad}% czasu wyżej. Tak buduje się wytrzymałość bez zbędnego zmęczenia.`]); }
  }
  if (bieg && g.min >= MIN_STALY && g.dryf !== undefined && !biez) {
    if (g.dryf > PROG.dryfWysoki) { w.push(['uw', 'Tętno rosło w drugiej połowie', `Dryf tętna wyniósł ${prz(g.dryf)}%: przy podobnym tempie serce biło coraz szybciej. Przy spokojnym biegu dobrze, gdy zostaje poniżej 5%. Pomagają picie w trakcie, chłodniejsza pora i więcej spokojnych, długich biegów.`]); } else if (g.dryf <= PROG.dryfDobry) { w.push(['ok', 'Równe tętno do końca', `Dryf tętna tylko ${prz(g.dryf)}%. Organizm dobrze znosi ten wysiłek przez cały czas jego trwania.`]); }
  }
  const kad = kadB(t.kadencja || g.kad, bieg);
  if (bieg && kad && kad < PROG.kadNiska) { w.push(['uw', 'Niska kadencja', `Średnio ${Math.round(kad)} kroków na minutę. Spróbuj kroków krótszych i o 5% częstszych, około ${Math.round(kad * 1.05)}. Przy zbiegach mniej obciąża to kolana.`]); }
  if (bieg && odc.length >= 4) {
    const tr = Math.max(1, Math.floor(odc.length / 3)); const kp = srA(odc.slice(0, tr).map((o) => kadB(o.kadencja, 1)).filter(Boolean)); const kk = srA(odc.slice(-tr).map((o) => kadB(o.kadencja, 1)).filter(Boolean));
    if (kp && kk && kp - kk >= PROG.kadSpadek) { w.push(['uw', 'Krok słabnie w końcówce', `Kadencja spadła z ${Math.round(kp)} na początku do ${Math.round(kk)} na końcu. To znak zmęczenia. Kiedy to poczujesz, skróć krok i pilnuj wyprostowanej sylwetki.`]); }
    if (!biez) {
      const pol = Math.floor(odc.length / 2); const tem = (l) => l.reduce((a, o) => a + o.sek, 0) / l.reduce((a, o) => a + o.metry, 0) * 1000; const t1 = tem(odc.slice(0, pol)); const t2 = tem(odc.slice(pol)); const h1 = srA(odc.slice(0, pol).map((o) => o.tetno).filter(Boolean)); const h2 = srA(odc.slice(pol).map((o) => o.tetno).filter(Boolean)); const z = procW(t2, t1);
      if (z >= PROG.slabnie && h2 >= h1) { w.push(['uw', 'Za szybki początek', `Druga połowa wyszła wolniej o ${naMin(Math.round(t2 - t1))} na kilometr, a tętno było wyższe. Zacznij spokojniej, a przyspiesz dopiero po połowie.`]); } else if (z <= -PROG.przyspiesza) { w.push(['ok', 'Szybsza druga połowa', `Drugą połowę pobiegłeś szybciej o ${naMin(Math.round(t1 - t2))} na kilometr. Tak wygląda dobrze rozłożony bieg.`]); }
    }
  }
  const pod = anPodobne(g, sz).map((x) => naUderzenie(x.metry / x.ruch, x.tetno)).filter(Boolean); const ten = naUderzenie((g.km * 1000) / (g.sek || g.min * 60), g.hr);
  if (bieg && ten && pod.length >= MIN_PODOBNYCH) {
    const z = procW(ten, srA(pod)); const ile = `${pod.length} ${naSl(pod.length, 'podobnym biegu', 'podobnych biegach', 'podobnych biegach')} z ostatnich 90 dni`;
    if (z >= PROG.efLepiej) { w.push(['ok', 'Forma idzie w górę', `Na jedno uderzenie serca pokonujesz ${p2(ten)} m, o ${z}% więcej niż średnio w ${ile}.`]); } else if (z <= PROG.efGorzej) { w.push(['uw', 'Słabszy dzień', `Na jedno uderzenie serca wyszło ${p2(ten)} m, o ${-z}% mniej niż średnio w ${ile}. Zdarza się po służbie, przy upale albo zmęczeniu. Jeśli powtórzy się w trzech biegach z rzędu, odpuść mocny trening.`]); }
  }
  if (biez && bieg) { w.push(['in', 'Bieżnia', bzSkad(g)]); }
  return [...w.filter((x) => x[0] === 'uw'), ...w.filter((x) => x[0] === 'ok'), ...w.filter((x) => x[0] === 'in')].slice(0, 5);
}

// Wykres liniowy wzdłuż dystansu albo czasu; odwr = szybsze tempo wyżej
function anWykres(x, y, o = {}) {
  const p = x.map((a, n) => [a, y[n]]).filter(([a, b]) => a !== null && b > 0 && b >= (o.min || 0) && b <= (o.max || 1e9)); if (p.length < 3) { return ''; }
  const W = 340; const H = 120; const ys = p.map((q) => q[1]); const mn = o.od ?? Math.min(...ys); const mx = o.do ?? Math.max(...ys); const x0 = p[0][0]; const x1 = p.at(-1)[0];
  const X = (a) => ((a - x0) / (x1 - x0 || 1)) * W; const Y = (b) => { const u = (b - mn) / (mx - mn || 1); return 6 + (H - 12) * (o.odwr ? u : 1 - u); };
  const pas = (o.pasy || []).map(([a, b, k]) => `<rect x="0" width="${W}" y="${Math.min(Y(a), Y(b))}" height="${Math.abs(Y(a) - Y(b))}" fill="${k}" opacity=".16"/>`).join('');
  const li = o.kropki ? p.map(([a, b]) => `<circle cx="${X(a).toFixed(1)}" cy="${Y(b).toFixed(1)}" r="1.600" fill="${o.k}"/>`).join('') : `<polyline points="${p.map(([a, b]) => `${X(a).toFixed(1)},${Y(b).toFixed(1)}`).join(' ')}" fill="none" stroke="${o.k}" stroke-width="2" stroke-linejoin="round"/>`;
  const zak = o.odwr ? `${o.f(mn)} do ${o.f(mx)}` : `${o.f(mn)} do ${o.f(mx)}`;
  return `<div class="anw"><div class="w mz"><b>${o.t}</b><span class="m">${zak}${o.j ? ` ${o.j}` : ''}</span></div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${o.t}, od ${zak}">${pas}${li}</svg><div class="w mz m anos"><span>${o.x(x0)}</span><span>${o.x(x1)}</span></div></div>`;
}

E.analiza = (iv) => {
  const g = DANE.GAR.find((x) => x.iv === iv); if (!g) { return `<div class="s">${gora('Analiza treningu')}<p class="m">Nie znalazłem tego treningu.</p></div>`; }
  const sz = anDaj(iv); if (!sz && !anTrwa[iv] && !anBlad[iv] && navigator.onLine) { setTimeout(() => anPobierz(iv), 0); }
  const bieg = !!g.bieg; const biez = g.bieznia || /bieżni/i.test(g.ty); const t = (sz && sz.trening) || {}; const kad = kadB(t.kadencja || g.kad, bieg); const krok = t.krok || g.krok; const sek = g.sek || g.min * 60;
  const L = [['Czas', hm(g.min), 'h'], g.km && ['Dystans', prz(g.km), 'km'], bieg && g.km && ['Średnie tempo', naMin(Math.round(sek / g.km)), '/km'], bieg && !biez && (t.gap || g.gap) && ['Tempo po płaskim', naMin(tempoS(t.gap || g.gap)), '/km'], !bieg && g.km && ['Średnia prędkość', prz(g.km / (sek / 3600)), 'km/h'], g.hr && ['Średnie tętno', g.hr, ''], g.hm && ['Najwyższe tętno', g.hm, ''], kad && [bieg ? 'Kadencja' : 'Kadencja pedałowania', Math.round(kad), bieg ? 'kroków/min' : 'obr./min'], bieg && krok && ['Długość kroku', Math.round(krok * 100), 'cm'], g.up && !biez && ['W górę', g.up, 'm'], g.dryf !== undefined && bieg && ['Dryf tętna', prz(g.dryf), '%'], ['Punkty', g.pkt, 'pkt'], g.kcal && ['Energia', g.kcal, 'kcal']].filter((x) => x && x[1] !== '' && x[1] !== undefined);
  const gl = `<div class="s">${gora('Analiza treningu')}<div class="h h1" style="margin:0 4px 2px">${g.n}</div><p class="m" style="margin:0 4px 14px">${DNP[nrD(g.d)]}, ${dataS(g.d)}, ${g.g}${biez && bieg ? ', bieżnia' : ''}</p><div class="ka anl">${L.map(([a, b, c]) => `<div><small>${a}</small><b class="dl">${b}</b> <small>${c}</small></div>`).join('')}</div>`;
  if (!sz) { return `${gl}<div class="ka"><p>${anTrwa[iv] || (!anBlad[iv] && navigator.onLine) ? 'Pobieram szczegóły z zegarka.' : 'Nie udało się pobrać szczegółów. Sprawdź internet i spróbuj jeszcze raz.'}</p>${anBlad[iv] ? '<button class="cz" style="margin-top:12px" data-a="anznowu">Spróbuj jeszcze raz</button>' : ''}</div></div>`; }
  const wy = sz.wykres || {}; const zDyst = bieg && wy.metry && wy.metry.some((x) => x > 0); const os = zDyst ? wy.metry.map((x) => (x === null ? null : x / 1000)) : (wy.czas || []).map((x) => x / 60);
  const osX = (v) => (zDyst ? `${prz(v)} km` : `${Math.round(v)} min`); 
  const wk = [
    bieg && wy.predkosc && anWykres(os, wy.predkosc.map(tempoS), { t: 'Tempo', k: '#0a84ff', odwr: 1, min: 150, max: 900, f: (v) => naMin(Math.round(v)), j: '/km', x: osX }),
    !bieg && wy.predkosc && anWykres(os, wy.predkosc.map((v) => v * 3.6), { t: 'Prędkość', k: '#0a84ff', f: prz, j: 'km/h', x: osX }),
    wy.tetno && anWykres(os, wy.tetno, { t: 'Tętno', k: '#ff375f', min: 40, pasy: STREFY.slice(1).map(([, a, b], q) => [a, Math.min(b, 220), KOLS[q + 1]]), f: Math.round, x: osX }),
    wy.kadencja && anWykres(os, wy.kadencja.map((v) => kadB(v, bieg)), { t: 'Kadencja', k: '#30d158', kropki: 1, min: bieg ? 120 : 30, f: Math.round, j: bieg ? 'kroków/min' : 'obr./min', x: osX }),
    !biez && wy.wysokosc && anWykres(os, wy.wysokosc.map((v) => v + 1000), { t: 'Wysokość', k: '#a1a1a6', f: (v) => Math.round(v - 1000), j: 'm n.p.m.', x: osX }),
  ].filter(Boolean).join('');
  const hr = (wy.tetno || []).filter((x) => x > 0); const st = STREFY.map(([n, a, b], q) => [n, hr.filter((x) => x >= a && x < b).length, KOLS[q]]);
  const odc = sz.odcinki || []; const najT = odc.filter((o) => o.metry >= 900).map((o) => o.sek / o.metry); const fT = Math.min(...najT); const wT = Math.max(...najT);
  const okr = (sz.okrazenia || []).filter((o) => o.metry > 0 || o.ruch > 0); const autoKm = okr.length < 2 || okr.slice(0, -1).every((o) => o.metry >= KM_AUTO[0] && o.metry <= KM_AUTO[1]);
  const pod = anPodobne(g, sz); const sP = (f) => srA(pod.map(f).filter((x) => x > 0));
  const por = pod.length >= MIN_PODOBNYCH ? [bieg && ['Tempo', naMin(Math.round(sek / g.km)), naMin(Math.round(srA(pod.map((x) => (x.ruch / x.metry) * 1000))))], ['Tętno', g.hr, Math.round(sP((x) => x.tetno))], bieg && kad && ['Kadencja', Math.round(kad), Math.round(sP((x) => kadB(x.kadencja, 1)))], bieg && ['Metrów na uderzenie serca', p2(naUderzenie((g.km * 1000) / sek, g.hr)), p2(sP((x) => naUderzenie(x.metry / x.ruch, x.tetno)))], bieg && !biez && g.dryf !== undefined && ['Dryf tętna', `${prz(g.dryf)}%`, `${prz(sP((x) => x.dryf))}%`]].filter((x) => x && x[1] && x[2] && x[2] !== 'NaN') : [];
  return `${gl}
  ${bieg ? raportT(g, sz) : g.ik === 'rower' ? raportR(g, sz) : ''}
  ${wk ? `<div class="ka">${wk}</div>` : ''}
  ${hr.length ? `<div class="ka"><h3>Czas w strefach tętna</h3><div class="pasS">${st.filter((x) => x[1]).map((x) => `<i style="flex:${x[1]};background:${x[2]}"></i>`).join('')}</div>${st.map((x) => `<div class="str2"><i style="background:${x[2]}"></i><span>${x[0]}</span><small class="m">${Math.round(((x[1] / hr.length) * sek) / 60)} min</small><b>${Math.round((x[1] / hr.length) * 100)}%</b></div>`).join('')}</div>` : ''}
  ${odc.length > 1 && bieg ? `<div class="ka"><h3>Kilometry</h3><table class="ant"><tr><th>km</th><th>Tempo</th><th>Tętno</th><th>Kadencja</th>${biez ? '' : '<th>W górę</th>'}</tr>${odc.map((o, n) => { const tp = o.sek / o.metry; return `<tr><td>${o.metry < 950 ? prz((n * 1000 + o.metry) / 1000) : n + 1}</td><td class="${najT.length > 2 && tp === fT ? 'naj' : najT.length > 2 && tp === wT ? 'naw' : ''}">${naMin(Math.round(tp * 1000))}</td><td>${o.tetno ? Math.round(o.tetno) : ''}</td><td>${o.kadencja ? Math.round(kadB(o.kadencja, 1)) : ''}</td>${biez ? '' : `<td>${o.wznios ? `${o.wznios} m` : ''}</td>`}</tr>`; }).join('')}</table>${najT.length > 2 ? '<p class="m" style="font-size:14px;margin-top:8px">Na zielono najszybszy kilometr, na pomarańczowo najwolniejszy.</p>' : ''}</div>` : ''}
  ${autoKm ? '' : `<div class="ka"><h3>Okrążenia z zegarka</h3><table class="ant"><tr><th></th><th>Dystans</th><th>Czas</th><th>${bieg ? 'Tempo' : 'Prędkość'}</th><th>Tętno</th></tr>${okr.map((o, n) => `<tr><td>${n + 1}</td><td>${o.metry ? `${prz(o.metry / 1000)} km` : ''}</td><td>${naMin(Math.round(o.ruch || 0))}</td><td>${o.predkosc ? (bieg ? naMin(tempoS(o.predkosc)) : prz(o.predkosc * 3.6)) : ''}</td><td>${o.tetno ? Math.round(o.tetno) : ''}</td></tr>`).join('')}</table></div>`}
  ${por.length ? `<div class="ka"><h3>Na tle podobnych treningów</h3><p class="m" style="font-size:15px;margin-bottom:8px">Średnia z ${pod.length} ${naSl(pod.length, 'treningu', 'treningów', 'treningów')} tego rodzaju i podobnej długości z ostatnich 90 dni.</p><table class="ant por"><tr><th></th><th>Teraz</th><th>Średnio</th></tr>${por.map(([a, b, c]) => `<tr><td>${a}</td><td><b>${b}</b></td><td>${c}</td></tr>`).join('')}</table></div>` : ''}
  </div>`;
};
Object.assign(AK, { analiza: (iv) => idz('analiza', iv), anznowu: () => { const iv = stos.at(-1)[1]; delete anBlad[iv]; anPobierz(iv); rysuj(); } });


// ----- Ocena trenera po biegu: cel, wykonanie, co dobrze, co poprawić, technika, co dalej -----
// Reguły opierają się na zasadach treningu biegowego (strefy tętna, dryf tętna, kadencja, rozkład tempa).
const OC = { wZakresie: 10, nadZakres: 25, dryfDobry: 5, dryfWysoki: 8, kadNiska: 160, kadDobra: 170, kadSpadek: 4, rownoKm: 4, nierownoKm: 8, gory: 25, dlugiMin: 75, mocnyUdzial: 40, efLepiej: 3, efGorzej: -5, tmaxLatwy: 0.92, zmeczony: -15, spadekPol: 4, interwRozrzut: 5 };
const UDZ_LATWY = 0.75; // górna granica spokojnego biegu bez planu: 75% tętna maksymalnego

const RODZ = {
  spokojny: ['Spokojny bieg', 'budowanie bazy tlenowej, czyli wytrzymałości, na której opiera się każdy inny trening'],
  dlugi: ['Długi bieg', 'wytrzymałość na długim dystansie i oszczędne gospodarowanie energią'],
  mocny: ['Mocny bieg', 'podniesienie tempa, które utrzymasz przez dłuższy czas'],
  interwaly: ['Interwały', 'praca nad szybkością i pułapem tlenowym na powtarzanych odcinkach'],
  gory: ['Bieg w terenie', 'siła nóg i wytrzymałość na podbiegach i zbiegach'],
  bieznia: ['Bieg na bieżni', 'spokojna praca tlenowa w stałych warunkach'],
};

// Przypomnienia techniki. Najpierw te, których dotyczą dane, potem kolejne według dnia, żeby się nie powtarzały.
const TECH = {
  kadencja: ['Krok', 'Dłuższy krok nie daje większej prędkości, kluczem jest częstotliwość. Stopa ma lądować pod ciałem, a nie przed nim. Kadencję podnoś małymi krokami, o 6-8 kroków na minutę naraz, i trzymaj tak przez kilka tygodni, zanim dodasz kolejne.'],
  sylwetka: ['Sylwetka', 'Głowa, tułów, biodra i kostki w jednej linii. Pierś lekko do przodu, biodra do przodu, bez „siedzenia w wiadrze”. Wzrok 10-20 metrów przed sobą, broda ani w górę, ani w dół.'],
  rece: ['Ręce', 'Łokieć zgięty pod stałym kątem około 80-90 stopni, ręce nisko i blisko ciała. Dłoń luźna, kciuk oparty o palec wskazujący, nadgarstek prosty. Ręce pracują w przód i w tył, nie przez środek ciała. Gdy się spinasz, opuść je na kilkadziesiąt metrów i potrząśnij.'],
  barki: ['Barki', 'Barki luźne i opuszczone, linia barków pozioma i prostopadła do kierunku biegu. Skręcanie barków to najczęstszy błąd i znak słabego środka ciała. Pomagają ćwiczenia brzucha i pleców po treningu.'],
  oddech: ['Oddech', 'Oddychaj ustami. Na spokojnym biegu wystarczy rytm wdech na 3 kroki, wydech na 3 kroki. Jeśli nie możesz powiedzieć pełnego zdania, zwolnij. Ciężki oddech na początku biegu znaczy, że ruszyłeś za szybko.'],
  zbieg: ['Zbiegi', 'Pozwól, żeby pracowała grawitacja. Krok krótki, stopy nisko, ciało lekko pochylone ze zboczem. Nie wbijaj pięty daleko przed siebie, bo wtedy hamuje kolano.'],
  podbieg: ['Podbiegi', 'Pod górę trzymaj ten sam wysiłek co na płaskim, a nie to samo tempo. Krótszy krok, mocniejsza praca rąk, przy szczycie lekko przyspiesz i przebiegnij przez szczyt. Na stromych podejściach szybki marsz jest w porządku.'],
  bieznia: ['Bieżnia', 'Ustaw nachylenie na 1%, wtedy wysiłek jest bliższy biegowi na zewnątrz. Nie trzymaj się poręczy i nie patrz na stopy. Bieżnia dobrze nadaje się do ćwiczenia kadencji, bo tempo jest stałe.'],
  start: ['Początek biegu', 'Pierwsze 10 minut biegnij wolniej, niż masz ochotę. Tętno potrzebuje kilku minut, żeby się ustabilizować. Skurcze i ciężkie nogi na końcu biegu to zwykle skutek za szybkiego startu.'],
  jedzenie: ['Długie biegi', 'Przy biegu ponad godzinę zabierz wodę, a po 60 minutach coś słodkiego: żel, daktyle albo kilka żelków. Pij małymi łykami co 15-20 minut, a dzień wcześniej pilnuj nawodnienia.'],
  stopa: ['Praca stóp', 'Stopy nisko nad ziemią, ciche lądowanie. Lądowanie na pięcie jest w porządku, jeśli nie hamujesz: przetocz stopę na śródstopie i odbij się z kostki. Nie zmieniaj nagle sposobu lądowania na przodostopie.'],
  luz: ['Luz', 'Twarz, szczęka i barki luźne. Gdy czujesz, że technika się rozpada, powiedz sobie jedno słowo: „luz”. Spięte mięśnie zużywają energię, która przydałaby się nogom.'],
  przyspieszenia: ['Przebieżki', 'Dwa razy w tygodniu po spokojnym biegu zrób 4-6 przebieżek po 80-100 metrów, najlepiej z lekkiej górki. Szybsza kadencja, nie dłuższy krok, nigdy pełny sprint. To najprostszy sposób na lepszą technikę.'],
  buty: ['Buty', 'Raz na jakiś czas obejrzyj podeszwy. Zużyta wewnętrzna strona przodostopia oznacza, że stopa zapada się do środka, a zewnętrzna, że stopa jest sztywna. Buty biegowe wymieniaj co około 600-800 km.'],
};

const sumaOd = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0);
function faktyBiegu(g, sz) {
  const wy = sz.wykres || {}; const hr = (wy.tetno || []).filter((x) => x > 0); const odc = (sz.odcinki || []).filter((o) => o.metry >= 500); const t = sz.trening || {}; const sek = g.sek || g.min * 60;
  const plan = zakresPlanu(g); const dz = KAL[g.d]; const pid = dz && dz.p.find((x) => IKT(x) === 'bieg'); const maxT = DANE.TETNO.maksymalne;
  const gora = plan ? plan.do : Math.round(maxT * UDZ_LATWY); const f = { g, sek, hr, odc, plan, pid, gora, biez: !!(g.bieznia || /bieżni/i.test(g.ty)) };
  f.nad = hr.length ? Math.round((hr.filter((x) => x > gora).length / hr.length) * 100) : null;
  f.strefy = STREFY.map(([, a, b]) => (hr.length ? hr.filter((x) => x >= a && x < b).length / hr.length : 0)); f.mocno = Math.round((f.strefy[3] + f.strefy[4]) * 100); f.z3 = Math.round(f.strefy[2] * 100);
  f.tempo = g.km ? sek / g.km : null; f.kad = kadB(t.kadencja || g.kad, 1); f.krok = t.krok || g.krok; f.dryf = g.dryf; f.upKm = g.km ? (g.up || 0) / g.km : 0; f.tmax = g.hm ? g.hm / maxT : null;
  const tk = odc.map((o) => o.sek / o.metry); const sr = srA(tk) || 1; f.rozrzut = tk.length >= 3 ? Math.round((Math.sqrt(srA(tk.map((x) => (x - sr) ** 2))) / sr) * 1000) / 10 : null;
  if (odc.length >= 4) {
    const pol = Math.floor(odc.length / 2); const tp = (l) => (sumaOd(l, 'sek') / sumaOd(l, 'metry')) * 1000; f.t1 = tp(odc.slice(0, pol)); f.t2 = tp(odc.slice(pol)); f.h1 = srA(odc.slice(0, pol).map((o) => o.tetno).filter(Boolean)); f.h2 = srA(odc.slice(pol).map((o) => o.tetno).filter(Boolean));
    const tr = Math.max(1, Math.floor(odc.length / 3)); f.kp = srA(odc.slice(0, tr).map((o) => kadB(o.kadencja, 1)).filter(Boolean)); f.kk = srA(odc.slice(-tr).map((o) => kadB(o.kadencja, 1)).filter(Boolean));
  }
  const prac = (sz.okrazenia || []).filter((o) => o.typ === 'WORK' && o.predkosc > 0); f.prace = prac.length >= 3 ? prac : null;
  const pod = anPodobne(g, sz); const ef = (x) => naUderzenie(x.metry / x.ruch, x.tetno); f.ten = naUderzenie((g.km * 1000) / sek, g.hr); f.pod = pod.length;
  if (f.ten && pod.length >= MIN_PODOBNYCH) { f.efZ = procW(f.ten, srA(pod.map(ef).filter(Boolean))); f.tempoPod = srA(pod.map((x) => (x.ruch / x.metry) * 1000)); }
  f.swiezosc = PRG[g.d] ? Math.round(PRG[g.d].kondycja - PRG[g.d].zmeczenie) : null; f.poSluzbie = !!(KAL[dd(g.d, -1)] && KAL[dd(g.d, -1)].sl); f.wSluzbe = !!(dz && dz.sl);
  return f;
}
function rodzajBiegu(f) {
  const t = f.pid && T[f.pid]; if (f.biez && (!t || t.r !== 'mocny')) { return 'bieznia'; }
  if (t) { if (t.r === 'dlugi') { return f.upKm >= OC.gory ? 'gory' : 'dlugi'; } if (t.r === 'mocny') { return /podbieg/i.test(t.n) ? 'gory' : (t.et || []).filter((e) => e[2] >= 4).length >= 2 ? 'interwaly' : 'mocny'; } }
  if (f.upKm >= OC.gory) { return 'gory'; } if (f.prace || (f.rozrzut || 0) > OC.nierownoKm * 1.5) { return 'interwaly'; } if (f.mocno >= OC.mocnyUdzial) { return 'mocny'; } if (f.g.min >= OC.dlugiMin) { return 'dlugi'; } return 'spokojny';
}

function raportT(g, sz) {
  const f = faktyBiegu(g, sz); const r = rodzajBiegu(f); const latwy = ['spokojny', 'dlugi', 'bieznia', 'gory'].includes(r); const dob = []; const pop = []; const tech = []; let wazne = 0;
  const zak = f.plan ? `${f.plan.od ? `${f.plan.od}-${f.plan.do}` : `poniżej ${f.plan.do}`}` : `do ${f.gora}`;
  // Intensywność względem celu
  if (latwy && f.nad !== null) {
    if (f.nad <= OC.wZakresie) { dob.push(`Intensywność trafiona: ${100 - f.nad}% czasu w tętnie ${zak}. Dokładnie tak powinien wyglądać bieg, który ma budować wytrzymałość, a nie zmęczenie.`); } else if (f.nad <= OC.nadZakres) { pop.push(`Przez ${f.nad}% czasu tętno było powyżej ${f.gora}. To jeszcze nie błąd, ale na spokojnym biegu wystarczy, że zwolnisz o 10-15 sekund na kilometr, a tętno zostanie w zakresie.`); } else { pop.push(`Bieg wyszedł za mocno jak na swój cel: ${f.nad}% czasu powyżej ${f.gora}. Taki trening męczy prawie jak mocny, a nie daje tego, co spokojny. Zwolnij, nawet jeśli tempo wyda Ci się śmiesznie wolne. Na podbiegach przejdź do marszu.`); wazne += 1; tech.push('oddech'); }
  }
  if (r === 'mocny') { if (f.mocno >= OC.mocnyUdzial) { dob.push(`Mocna część była naprawdę mocna: ${f.mocno}% czasu w strefie 4 i wyżej.`); } else if (f.z3 + f.mocno < OC.mocnyUdzial) { pop.push(`Jak na mocny trening, tętno było niskie: tylko ${f.mocno}% czasu w strefie 4 i wyżej. Jeśli czułeś się dobrze, następnym razem dociśnij odcinki. Jeśli byłeś zmęczony, dobrze zrobiłeś, odpuszczając.`); } }
  if (r === 'interwaly' && f.prace) { const v = f.prace.map((o) => 1000 / o.predkosc); const z = Math.round(((Math.max(...v) - Math.min(...v)) / srA(v)) * 100); const ost = procW(v.at(-1), v[0]); if (z <= OC.interwRozrzut) { dob.push(`Równe odcinki: ${f.prace.length} powtórzeń w tempie od ${naMin(Math.round(Math.min(...v)))} do ${naMin(Math.round(Math.max(...v)))} na kilometr. Dobra kontrola wysiłku.`); } else if (ost > OC.interwRozrzut) { pop.push(`Ostatnie powtórzenie było wolniejsze od pierwszego o ${ost}%. Pierwsze odcinki zacznij odrobinę wolniej, tak żeby ostatni był najszybszy albo równy.`); wazne += 1; tech.push('start'); } }
  if (f.tmax && latwy && f.tmax >= OC.tmaxLatwy) { pop.push(`Tętno doszło do ${g.hm}, czyli ${Math.round(f.tmax * 100)}% Twojego maksimum. Na spokojnym biegu nie powinno tak wysoko wychodzić. Zwykle odpowiada za to stromy podbieg albo przyspieszenie na końcu.`); }
  // Rozkład tempa
  if (f.t1 && !f.biez && r !== 'interwaly' && r !== 'gory') { const z = procW(f.t2, f.t1); if (z <= -1) { dob.push(`Druga połowa szybsza o ${naMin(Math.round(f.t1 - f.t2))} na kilometr. Tak wygląda dobrze rozłożony bieg: spokojny start, mocniejsza końcówka.`); } else if (z >= OC.spadekPol && f.h2 >= f.h1) { pop.push(`Druga połowa wolniejsza o ${naMin(Math.round(f.t2 - f.t1))} na kilometr przy wyższym tętnie. To znak, że początek był za szybki. Pierwsze 2 kilometry biegnij 10-15 sekund wolniej niż średnie tempo, które planujesz.`); wazne += 1; tech.push('start'); } else if (f.rozrzut !== null && f.rozrzut <= OC.rownoKm) { dob.push(`Równe tempo przez cały bieg, kolejne kilometry różniły się bardzo mało. To świadczy o dobrej kontroli wysiłku.`); } }
  // Wytrzymałość tlenowa
  if (f.dryf !== undefined && g.min >= MIN_STALY && r !== 'interwaly') { if (f.dryf <= OC.dryfDobry) { dob.push(`Dryf tętna ${prz(f.dryf)}%: przy tym samym tempie tętno prawie nie rosło do końca. To dobry znak dla wytrzymałości tlenowej na tym dystansie.`); } else { pop.push(`Dryf tętna ${prz(f.dryf)}%: w drugiej części serce pracowało coraz ciężej przy podobnym tempie. Granica, od której trener zaczyna się temu przyglądać, to 5%. Przyczyną bywa za szybki początek, upał, odwodnienie albo zmęczenie po służbie. Pomaga więcej spokojnych biegów i picie w trakcie.`); if (f.dryf > OC.dryfWysoki) { wazne += 1; } } }
  if (f.efZ !== undefined) { if (f.efZ >= OC.efLepiej) { dob.push(`Na tle ${f.pod} podobnych biegów z ostatnich 90 dni biegasz ekonomiczniej: ${p2(f.ten)} m na jedno uderzenie serca, o ${f.efZ}% więcej niż średnio. Forma rośnie.`); } else if (f.efZ <= OC.efGorzej) { pop.push(`Na tle ${f.pod} podobnych biegów wyszło słabiej: ${p2(f.ten)} m na jedno uderzenie serca, o ${-f.efZ}% mniej niż średnio. Jeden taki dzień nic nie znaczy. Jeśli powtórzy się w trzech biegach z rzędu, potrzebujesz kilku lżejszych dni.`); } }
  // Technika
  if (f.kad) { if (f.kad < OC.kadNiska) { pop.push(`Kadencja ${Math.round(f.kad)} kroków na minutę jest niska${f.krok ? ` przy kroku ${Math.round(f.krok * 100)} cm` : ''}. Podnieś ją o 6-8 kroków na minutę, do około ${Math.round(f.kad) + 7}, i trzymaj tak przez kilka tygodni. Nie biegnij przez to szybciej, tylko krótszym krokiem. Mniej obciążysz kolana, szczególnie na zbiegach.`); tech.unshift('kadencja'); } else if (f.kad >= OC.kadDobra) { dob.push(`Kadencja ${Math.round(f.kad)} kroków na minutę jest dobra. Krok jest krótki i szybki, kolana mniej pracują przy lądowaniu.`); } }
  if (f.kp && f.kk && f.kp - f.kk >= OC.kadSpadek) { pop.push(`Pod koniec kadencja spadła z ${Math.round(f.kp)} do ${Math.round(f.kk)}. Zmęczone nogi zaczynają stawiać dłuższy, cięższy krok. W ostatnich kilometrach myśl o szybkim rytmie stóp i wyprostowanej sylwetce.`); tech.push('sylwetka'); }
  if (r === 'gory' || f.upKm >= OC.gory) { tech.push('zbieg', 'podbieg'); } if (f.biez) { tech.push('bieznia'); } if (g.min >= OC.dlugiMin) { tech.push('jedzenie'); }
  const reszta = ['sylwetka', 'rece', 'stopa', 'oddech', 'barki', 'luz', 'przyspieszenia', 'kadencja'].filter((x) => !tech.includes(x)); const n0 = Math.round(Date.parse(g.d) / 864e5) % reszta.length; const techL = [...new Set([...tech, ...reszta.slice(n0), ...reszta.slice(0, n0)])].slice(0, 3);
  // Ocena ogólna
  const zle = wazne >= 2 || (latwy && f.nad > OC.nadZakres); const ocena = zle ? ['uw', 'Trening do poprawy'] : pop.length > 1 || wazne ? ['sr', 'Dobry trening, z uwagami'] : ['ok', 'Bardzo dobry trening'];
  const kontekst = [f.poSluzbie && 'Biegłeś dzień po służbie.', f.wSluzbe && 'To był dzień służby.', f.swiezosc !== null && f.swiezosc <= OC.zmeczony && `Świeżość przed treningiem wynosiła ${f.swiezosc}, czyli startowałeś zmęczony.`].filter(Boolean).join(' ');
  const [nazwa, cel] = RODZ[r];
  const wyk = `${hm(g.min)} h${g.km ? `, ${prz(g.km)} km` : ''}${f.tempo ? ` w tempie ${naMin(Math.round(f.tempo))} na kilometr` : ''}${g.hr ? `, średnie tętno ${g.hr}` : ''}${g.up && !f.biez ? `, ${g.up} m w górę` : ''}.`;
  const podsum = zle ? 'Wykonanie odbiegło od celu. Poniżej opisuję, co zmienić, żeby kolejny taki trening dał więcej.' : ocena[0] === 'ok' ? 'Jednostka zrobiona tak, jak powinna. Trzymaj ten sposób biegania.' : 'Cel treningu osiągnięty. Jest kilka rzeczy, nad którymi warto popracować.';
  // Co dalej
  const mocnyDzien = r === 'mocny' || r === 'interwaly' || g.pkt >= 60 || g.min >= OC.dlugiMin; const nast = Object.keys(KAL).sort().find((d) => d > g.d && KAL[d].p.length && !GDN[d]);
  const dalej = [mocnyDzien ? 'Następne 24-48 godzin tylko spokojnie albo wolne. Mięśnie i ścięgna odbudowują się wolniej niż kondycja.' : 'Po takim biegu możesz następnego dnia trenować według planu.', g.d >= DZIS && nast ? `Następny w planie: ${KAL[nast].p.map((x) => T[x].n).join(', ')}, ${DNP[nrD(nast)].toLowerCase()} ${dataS(nast)}.` : ''].filter(Boolean);
  const lista = (l) => l.map((x) => `<li>${x}</li>`).join('');
  return `<div class="ka ocena ${ocena[0]}"><h3>Ocena trenera</h3><div class="ocn">${ocena[1]}</div>
  <p><b>Cel.</b> ${nazwa}${f.plan ? ` z planu, tętno ${zak}` : ''}: ${cel}.</p><p><b>Wykonanie.</b> ${wyk}${f.nad !== null && latwy ? ` W zakresie tętna ${100 - f.nad}% czasu.` : ''} ${kontekst}</p><p>${podsum}</p>
  ${dob.length ? `<h4>Co wyszło dobrze</h4><ul class="ocl ok">${lista(dob)}</ul>` : ''}${pop.length ? `<h4>Co poprawić</h4><ul class="ocl uw">${lista(pop)}</ul>` : ''}
  <h4>Technika na następny bieg</h4>${techL.map((k) => `<div class="tech"><b>${TECH[k][0]}</b><p>${TECH[k][1]}</p></div>`).join('')}
  <h4>Co dalej</h4><ul class="ocl">${lista(dalej)}</ul>${f.biez ? `<p class="m" style="font-size:15px;margin-top:12px">${bzSkad(g)}</p>` : ''}</div>${wokolT({ s: 'bieg', min: g.min, mocny: r === 'mocny' || r === 'interwaly', srodek: f.biez, g })}`;
}


// ----- Wokół treningu: ćwiczenia przed i po, jedzenie i picie co do minuty -----
// Ilości liczone z wagi, czasu i intensywności. Zasady ogólne żywienia w sporcie: 1-1,5 g węglowodanów na kg przed,
// 30-60 g na godzinę w długim wysiłku, 0,3 g białka na kg po, około 500-600 ml picia na godzinę.
const WAGA_DOM = 80;
const PIC_ML_H = { trenazer: 600, reszta: 500 };
const JEDZ_OD_MIN = 75; const JEDZ_CO_MIN = 20; const PIC_CO_MIN = 10; const DLUGI_OD_MIN = 90; const MOCNY_OD_MIN = 45;
const wagaT = () => { const p = Magazyn.lista('pomiar').find((x) => x.dane.waga); return p ? p.dane.waga : WAGA_DOM; };
const do5 = (x) => Math.round(x / 5) * 5; const do50 = (x) => Math.round(x / 50) * 50;
const godzPo = (g, min) => { const [h, m] = g.split(':').map(Number); const t = (h * 60 + m + min) % 1440; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

const PRZED_CW = {
  rower: [['kociz', '8 powolnych ruchów'], ['swiat', '4 na stronę'], ['mostek1', '8 na nogę'], ['wymachy', '10 na nogę']],
  bieg: [['wymachy', '12 na nogę'], ['swiat', '4 na stronę'], ['mostek1', '8 na nogę'], ['rowno', '30 sekund na nogę'], ['skipa', '2 razy po 15 sekund']],
  grupa: [['kociz', '8 powolnych ruchów'], ['swiat', '4 na stronę'], ['mostek1', '8 na nogę'], ['aniol', '8 powtórzeń'], ['robakm', '6 na stronę']],
};
const PO_CW = {
  rower: [['wykrokk', '60 sekund na stronę'], ['czworkar', '60 sekund na stronę'], ['tyludas', '45 sekund na nogę'], ['sfinks', '40 sekund'], ['walek', '60 sekund'], ['przedramie', '30 sekund na rękę']],
  bieg: [['lydkas', '45 sekund na nogę'], ['wykrokk', '60 sekund na stronę'], ['czworkar', '60 sekund na stronę'], ['tyludas', '45 sekund na nogę'], ['stopaball', '60 sekund na stopę']],
  grupa: [['wykrokk', '60 sekund na stronę'], ['czworkar', '60 sekund na stronę'], ['ksiazka', '6 na stronę'], ['dziecko', '60 sekund'], ['przedramie', '30 sekund na rękę']],
};
const PRZED_PO_CO = {
  rower: 'Siodełko zamyka biodra i zaokrągla plecy, dlatego najpierw rozruszaj właśnie te miejsca. Zajmie to 5 minut.',
  bieg: 'Pięć minut na biodra, pośladki i kostki, zanim zaczną przyjmować uderzenia o ziemię.',
  grupa: 'Zrób to jeszcze przed rozgrzewką. Dół pleców i łokieć lubią wejść w ciężary przygotowane.',
};
const START_SPORT = {
  rower: (m) => (m ? ['Pierwsze 15 minut na rowerze', '10 minut lekko, a potem 3 razy minuta mocniej i minuta lekko. Dopiero wtedy zacznij pierwszy mocny odcinek.'] : ['Pierwsze 10 minut na rowerze', 'Kręć lekko, 85-95 obrotów na minutę. W siódmej i dziewiątej minucie przyspiesz nogi na 20 sekund bez dokładania oporu.']),
  bieg: (m) => (m ? ['Pierwsze 15 minut biegu', 'Trucht, a pod koniec 3 przebieżki po 20 sekund z pełnym odpoczynkiem w marszu.'] : ['Pierwsze 5-10 minut biegu', 'Zacznij marszem, przejdź w trucht i trzymaj tętno poniżej 120.']),
  grupa: () => ['Pierwsza seria każdego ćwiczenia', 'Zrób ją z połową ciężaru i sprawdź, czy plecy i łokieć są spokojne.'],
};
const KONIEC_SPORT = {
  rower: ['Ostatnie 5 minut na rowerze', 'Zmniejsz opór i kręć lekko, aż tętno spadnie poniżej 110. Zsiądź i od razu się rozciągnij.'],
  bieg: ['Ostatnie 5 minut biegu', 'Przejdź w trucht, a potem w marsz, aż oddech się uspokoi.'],
  grupa: ['Zaraz po treningu', 'Pochodź 5 minut, zanim usiądziesz.'],
};
// Posiłki po treningu z Twoich przepisów: szybkie, z węglowodanami i dużą porcją białka
const PO_MOCNYM = ['o25', 'o26', 'o20', 'o34']; const PO_LEKKIM = ['o15', 'o30', 'o12', 'o10']; const PO_RANO = ['s1', 's19', 's7', 's17']; const RANO_DO_MIN = 630;

const wierszW = (a, b) => `<div class="tech"><b>${a}</b><p>${b}</p></div>`;
const przepW = (x) => (PRZ[x] ? `<button class="rz" data-a="przepis" data-id="${x}">${obraz(PZD[x])}<span class="sr"><b>${kr(PRZ[x].nazwa)}</b><span class="m">${PRZ[x].czas}, ${PRZ[x].kcal} kcal, ${PRZ[x].bialko} g białka</span></span>${i('dal', 20)}</button>` : '');

// s: rower | bieg | grupa, min: czas, mocny: 0/1, srodek: w pomieszczeniu, g: trening już zrobiony (daje godziny po treningu)
function jedzW({ s, min, mocny, srodek, g }) {
  const kg = wagaT(); const dlugi = min >= DLUGI_OD_MIN; const ciezki = mocny || dlugi; const ml = do50((min / 60) * (srodek ? PIC_ML_H.trenazer : PIC_ML_H.reszta)); const je = s !== 'grupa' && min >= JEDZ_OD_MIN; const izo = je || (mocny && min >= MOCNY_OD_MIN);
  const kon = g && g.d === DZIS && /^\d+:\d\d$/.test(g.g || '') ? (m) => ` (do ${godzPo(g.g, g.min + m)})` : () => ''; const n = Math.round(Date.parse(g ? g.d : DZIS) / DOBA);
  const przed = [
    ['2-3 godziny przed', `Normalny posiłek, w nim około ${do5(kg * (ciezki ? 1.5 : 1))} g węglowodanów i mało tłuszczu. ${ciezki ? 'Na przykład 150 g suchego makaronu z indykiem i pomidorami.' : 'Na przykład owsianka z 80 g płatków, bananem i łyżeczką miodu.'} Do tego 500 ml wody, wypitej powoli.`],
    ['30-60 minut przed', ciezki ? 'Bułka z dżemem albo duży banan. Bez błonnika i tłuszczu, żeby żołądek był spokojny.' : 'Banan tylko wtedy, gdy ostatni posiłek był ponad 3 godziny temu. W innym razie nic nie trzeba.'],
    ['15 minut przed', 'Szklanka wody, 200 ml.'],
  ];
  const wT2 = [
    ['Ile przygotować', izo ? `Około ${ml} ml picia. Na bidon 750 ml: 300 ml soku jabłkowego, 450 ml wody i duża szczypta soli. To mniej więcej 30 g węglowodanów.` : `Około ${ml} ml zwykłej wody.`],
    s === 'grupa' ? ['Kiedy pić', 'Kilka łyków w każdej dłuższej przerwie, zanim poczujesz pragnienie.'] : [`Co ${PIC_CO_MIN} minut`, `3-4 łyki, około ${do5((ml / min) * PIC_CO_MIN)} ml. Pierwszy raz w 10. minucie, nawet jeśli nie chce się pić.`],
    je ? [`Od 40. minuty co ${JEDZ_CO_MIN} minut`, `${dlugi ? 'Pół banana albo 3 suszone daktyle' : '2-3 suszone daktyle albo pół banana'}, popite wodą. Razem z piciem daje to 40-60 g węglowodanów na godzinę.`] : ['Jedzenie w trakcie', `Przy ${min} minutach nie jest potrzebne. Przydaje się dopiero wtedy, gdy trening trwa ponad ${JEDZ_OD_MIN} minut.`],
  ];
  const po = [
    [`Do 30 minut po${kon(30)}`, ciezki ? `500 ml wody i koktajl albo inna porcja z bananem i ${do5(kg * 0.3)} g białka.` : '500 ml wody, wypitej spokojnie, nie na raz.'],
    [`Do 2 godzin po${kon(120)}`, ciezki ? `Posiłek z ${do5(kg * 0.3)}-${do5(kg * 0.4)} g białka i około ${do5(kg)} g węglowodanów.` : `Zwykły posiłek z ${do5(kg * 0.3)}-${do5(kg * 0.4)} g białka. Dodatkowego jedzenia nie trzeba.`],
    ['Do wieczora', 'Pij szklankę wody co godzinę, aż mocz będzie jasny. Raz zważ się przed treningiem i po nim: na każde 0,5 kg mniej wypij 700 ml więcej.'],
  ];
  const rano = g && /^\d+:\d\d$/.test(g.g || '') && minutyP(g.g) + g.min < RANO_DO_MIN; const l = rano ? PO_RANO : ciezki ? PO_MOCNYM : PO_LEKKIM; const dania = [ciezki && 'p5', l[n % l.length], l[(n + 1) % l.length]].filter(Boolean);
  const bl = (t, x) => `<h4>${t}</h4>${x.map(([a, b]) => wierszW(a, b)).join('')}`;
  const nast = { rower: 'następną jazdą', bieg: 'następnym biegiem', grupa: 'następnym treningiem' }[s];
  return `<div class="ka ocena jedzw"><h3>Jedzenie i picie</h3><p class="m">Policzone na ${prz(kg)} kg i ${min} minut${mocny ? ' mocnego treningu' : ''}.</p>${g ? bl('Teraz, po treningu', po) + dania.map(przepW).join('') + bl(`Przed ${nast}`, przed) + bl('W trakcie', wT2) : bl('Przed', przed) + bl('W trakcie', wT2) + bl('Po', po) + dania.map(przepW).join('')}</div>`;
}
function cwW({ s, mocny, g }) {
  const m = mocny ? 1 : 0; const p = PRZED_CW[s].map(([c, d]) => wCw(c, d)).join(''); const k = PO_CW[s].map(([c, d]) => wCw(c, d)).join('');
  const a = `<div class="ka ocena"><h3>${{ rower: 'Przygotowanie do jazdy', bieg: 'Przygotowanie do biegu', grupa: 'Przygotowanie' }[s]}</h3><p style="margin-bottom:12px">${PRZED_PO_CO[s]}</p>${p}${wierszW(...START_SPORT[s](m))}</div>`;
  const b = `<div class="ka ocena"><h3>${{ rower: 'Ćwiczenia po jeździe', bieg: 'Ćwiczenia po biegu', grupa: 'Ćwiczenia po treningu' }[s]}</h3>${wierszW(...KONIEC_SPORT[s])}<div style="margin-top:10px">${k}</div>${mocny ? wierszW('Wieczorem', 'Po półtorej minuty na wałku: przód uda i pośladek, na każdą stronę.') : ''}</div>`;
  return g ? b + a : a + b;
}
const wokolT = (o) => cwW(o) + jedzW(o);


// ----- Ocena trenera po jeździe na rowerze i trenażerze (także Zwift) -----
// Opiera się na tętnie, kadencji i czasie. Mocy w watach funkcja „intervals” na razie nie oddaje.
const OCR = { mocnyUdzial: 25, srodekUdzial: 40, kadNiska: 75, kadDobra: 80, kadWysoka: 100, kadSpadek: 6, rowno: 6, rosnie: 14, podobna: 0.4, mocneTyg: 2, tetnoRoznica: 3, senMalo: 390 };
const RODZ_R = {
  spokojny: ['Spokojna jazda', 'budowanie wytrzymałości bez obciążania stawów'],
  dlugi: ['Długa jazda', 'wytrzymałość na długim wysiłku i oszczędne gospodarowanie energią'],
  mocny: ['Mocna jazda', 'podniesienie pułapu tlenowego i mocy nóg'],
};
const TECH_R = {
  kadencja: ['Kadencja', 'Na płaskim trzymaj 80-95 obrotów na minutę. Gdy nogi zwalniają, zmień przełożenie na lżejsze, zamiast przepychać. Kolana dostają wtedy mniejsze obciążenie.'],
  pozycja: ['Pozycja', 'Plecy długie, barki luźne, łokcie lekko ugięte. Co 10 minut wstań na kilkanaście sekund z siodełka, żeby odciążyć lędźwie.'],
  lokcie: ['Dłonie i łokcie', 'Kierownicę trzymaj lekko i zmieniaj chwyt co kilka minut. Mocny ścisk przenosi napięcie na łokcie i kark.'],
  siodelko: ['Siodełko', 'W najniższym położeniu pedału kolano ma być lekko ugięte. Jeśli biodra kołyszą się na boki, siodełko jest za wysoko. Ból z przodu kolana często oznacza, że jest za nisko.'],
  chlodzenie: ['Chłodzenie', 'Na trenażerze ciało szybko się nagrzewa i tętno rośnie bez większej pracy nóg. Ustaw wentylator na klatkę piersiową i pij co 10 minut.'],
};
// Średnia z trzech części jazdy, np. tętno 112, 126, 131
const tercje = (l) => { const x = (l || []).filter((v) => v > 0); if (x.length < 9) { return null; } const n = Math.floor(x.length / 3); return [x.slice(0, n), x.slice(n, 2 * n), x.slice(2 * n)].map((q) => Math.round(srA(q))); };
const jazdS = (n) => `${n} ${naSl(n, 'jazda', 'jazdy', 'jazd')}`;

function raportR(g, sz) {
  const wy = sz.wykres || {}; const hr = (wy.tetno || []).filter((x) => x > 0); const maxT = DANE.TETNO.maksymalne; const plan = zakresPlanu(g); const pid = KAL[g.d] && KAL[g.d].p.find((x) => IKT(x) === 'rower');
  const udz = (a, b) => (hr.length ? Math.round((hr.filter((x) => x >= a && x < b).length / hr.length) * 100) : 0); const naM = (u) => Math.round((u / 100) * g.min);
  const mocno = udz(STREFY[3][1], 999); const srodek = udz(STREFY[2][1], STREFY[3][1]); const gora = plan ? plan.do : Math.round(maxT * UDZ_LATWY); const nad = udz(gora + 1, 999);
  const planMocny = !!pid && T[pid].r === 'mocny'; const bylaMocna = mocno >= OCR.mocnyUdzial; const r = planMocny || bylaMocna ? 'mocny' : g.min >= OC.dlugiMin ? 'dlugi' : 'spokojny';
  const trenazer = !!g.bieznia || /zwift|trena|virtual/i.test(`${g.n} ${g.tyt || ''}`) || !g.up; const dob = []; const pop = []; const tech = []; let wazne = 0;

  // Intensywność względem planu, a bez planu względem rodzaju jazdy
  if (!hr.length) {
    pop.push('W tej jeździe nie ma tętna, więc nie ocenię, czy intensywność była dobra. Przed startem połącz ze Zwiftem pas na klatkę albo włącz w zegarku nadawanie tętna i wybierz go w Zwifcie jako czujnik.');
  } else if (planMocny) {
    if (bylaMocna) { dob.push(`Mocne odcinki wyszły mocno: ${naM(mocno)} minut z tętnem od ${STREFY[3][1]} wzwyż.`); } else { pop.push(`Jak na mocny trening tętno było niskie: tylko ${naM(mocno)} minut powyżej ${STREFY[3][1]}. Przy krótkich odcinkach tętno narasta z opóźnieniem, więc sprawdź też, czy nogi były naprawdę zmęczone.`); }
  } else if (bylaMocna) {
    if (pid) { pop.push(`W planie była spokojna jazda „${T[pid].n}”, a wyszła mocna: ${naM(mocno)} minut z tętnem od ${STREFY[3][1]} wzwyż. Raz na jakiś czas to nic złego, ale licz ją jako mocny trening tygodnia.`); wazne += 1; } else { dob.push(`Solidna, mocna praca: ${naM(mocno)} minut z tętnem od ${STREFY[3][1]} wzwyż. Jedna albo dwie takie jazdy w tygodniu wystarczą.`); }
  } else if (nad <= OC.wZakresie) {
    dob.push(`Intensywność trafiona: przez ${nad ? `${100 - nad}% czasu` : 'całą jazdę'} tętno nie przekraczało ${gora}. Tak buduje się wytrzymałość bez zbędnego zmęczenia.`);
  } else if (srodek >= OCR.srodekUdzial) {
    pop.push(`${naM(srodek)} minut wypadło w strefie 3, czyli przy tętnie ${STREFY[2][1]}-${STREFY[3][1] - 1}. To za mocno na spokojną jazdę i za lekko na mocny trening. Następnym razem wybierz jedno: tempo do swobodnej rozmowy albo konkretne mocne odcinki.`); wazne += 1;
  } else { pop.push(`Przez ${naM(nad)} minut tętno było powyżej ${gora}. Na spokojnej jeździe zmniejsz opór, gdy zbliża się do tej granicy.`); }

  // Przebieg jazdy: początek, środek, koniec
  const tt = tercje(wy.tetno); const kt = tercje(wy.kadencja); let przebieg = '';
  if (tt) {
    const wzr = tt[2] - tt[0]; przebieg = `W pierwszej części jazdy tętno wynosiło średnio ${tt[0]}, w środkowej ${tt[1]}, a w ostatniej ${tt[2]}. `;
    if (r === 'mocny') { przebieg += tt[2] >= tt[1] ? 'Siły starczyło do końca, bo końcówka nie była słabsza od środka.' : 'Najwięcej pracy poszło w środku, a końcówka była spokojniejsza.'; } else if (Math.abs(wzr) <= OCR.rowno) { przebieg += 'To bardzo równa jazda, bez szarpania tempa.'; } else if (wzr > OCR.rosnie) { przebieg += 'Tętno wyraźnie rosło, więc końcówka kosztowała dużo więcej niż początek. Zacznij następnym razem spokojniej.'; } else if (wzr > 0) { przebieg += 'Taki łagodny wzrost jest normalny, bo ciało stopniowo się nagrzewa.'; } else { przebieg += 'Początek był mocniejszy niż koniec. Lepiej odwrotnie: spokojny start i praca dopiero po rozgrzewce.'; }
  }
  // Dryf ma sens tylko przy dłuższej, równej jeździe
  if (hr.length && r !== 'mocny' && g.min >= MIN_STALY && g.dryf !== undefined) {
    if (g.dryf <= OC.dryfDobry) { dob.push(`Dryf tętna ${prz(g.dryf)}%: przy tym samym wysiłku tętno prawie nie rosło do końca.`); } else { pop.push(`Dryf tętna ${prz(g.dryf)}%: serce pracowało coraz ciężej przy podobnym wysiłku. ${trenazer ? 'Na trenażerze najczęstszą przyczyną jest przegrzanie, dlatego zacznij od wentylatora i picia.' : 'Zacznij spokojniej i pij od pierwszych minut.'}`); tech.push('chlodzenie'); }
  }
  const kad = (sz.trening || {}).kadencja || g.kad;
  if (kad) {
    if (kad < OCR.kadNiska) { pop.push(`Kadencja ${Math.round(kad)} obrotów na minutę jest niska. Wybierz lżejsze przełożenie i dojdź do około ${Math.round(kad) + 5}, potem stopniowo do 85.`); tech.unshift('kadencja'); } else if (kad >= OCR.kadDobra && kad <= OCR.kadWysoka) { dob.push(`Kadencja ${Math.round(kad)} obrotów na minutę jest dobra dla kolan i mięśni.`); }
  }
  if (kt && kt[0] - kt[2] >= OCR.kadSpadek) { pop.push(`Nogi zwolniły z ${kt[0]} do ${kt[2]} obrotów na minutę. Gdy poczujesz to następnym razem, zrzuć jeden bieg i wróć do poprzedniego rytmu.`); if (!tech.includes('kadencja')) { tech.push('kadencja'); } }

  // Na tle ostatnich tygodni
  const jazdy = DANE.GAR.filter((x) => x.ik === 'rower' && `${x.d}${x.g}` < `${g.d}${g.g}`); const m4 = jazdy.filter((x) => x.d >= dd(g.d, -28)); const pod = jazdy.filter((x) => x.d >= dd(g.d, -90) && x.hr && Math.abs(x.min / g.min - 1) <= OCR.podobna);
  const tlo = [m4.length ? `Przez ostatnie 4 tygodnie ${m4.length === 1 ? 'była' : naSl(m4.length, 'była', 'były', 'było')} przed nią ${jazdS(m4.length)}${m4.length > 1 ? ', razem' : ','} ${czasS(sumaOd(m4, 'min'))}.` : 'To pierwsza jazda od 4 tygodni, dlatego nogi mogą być jutro ciężkie.'];
  if (g.hr && pod.length >= MIN_PODOBNYCH) { const s = Math.round(srA(pod.map((x) => x.hr))); const z = g.hr - s; tlo.push(Math.abs(z) < OCR.tetnoRoznica ? `Średnie tętno ${g.hr} jest takie jak zwykle przy jazdach tej długości.` : `Średnie tętno było o ${Math.abs(z)} ${z > 0 ? 'wyższe' : 'niższe'} niż zwykle przy jazdach tej długości (${s}).`); }
  const razem = (GDN[g.d] || []).filter((x) => x.ik === 'rower'); const dz = KAL[g.d]; const wcz = KAL[dd(g.d, -1)]; const noc = DANE.NOCE[g.d] || {}; const sw = PRG[g.d] ? Math.round(PRG[g.d].kondycja - PRG[g.d].zmeczenie) : null;
  if (razem.length > 1) { tlo.push(`Tego dnia były ${razem.length} jazdy, razem ${czasS(sumaOd(razem, 'min'))}, i tak liczę obciążenie.`); }
  if (wcz && wcz.sl) { tlo.push('Jechałeś dzień po służbie.'); } if (dz && dz.sl) { tlo.push('To był dzień służby.'); }
  if (noc.sen && noc.sen < OCR.senMalo) { tlo.push(`Poprzednia noc była krótka (${hm(noc.sen)} h snu), a to samo w sobie podnosi tętno.`); }
  if (sw !== null && sw <= OC.zmeczony) { tlo.push(`Świeżość wynosiła ${sw}, czyli startowałeś zmęczony.`); }

  // Odczucie z formularza „Jak poszedł trening?” zestawione z tętnem
  const odcz = uwagiT(g).r;
  if (odcz && hr.length) {
    const lekko = odcz <= 5; const spok = r !== 'mocny' && mocno < 10;
    tlo.push(lekko && spok ? `Twoje odczucie (${odcz} na 10) zgadza się z tętnem: to był lekki dzień i taki miał zostać.` : !lekko && spok ? `Oceniłeś wysiłek na ${odcz} na 10, choć tętno było spokojne. Tak bywa przy niewyspaniu albo zmęczonych nogach, dlatego jutro nie dokładaj.` : lekko ? `Oceniłeś wysiłek tylko na ${odcz} na 10 przy wysokim tętnie. To znak, że nogi miały zapas.` : `Odczucie ${odcz} na 10 pasuje do mocnej jazdy.`);
  }

  // Następna jazda: po mocnej spokojna, po spokojnej mocna, jeśli tydzień jeszcze na to pozwala
  const razemMin = sumaOd(razem, 'min'); const ciezki = r === 'mocny' || razemMin >= OC.dlugiMin; const mocneT = DANE.GAR.filter((x) => x.d > dd(g.d, -7) && x.d <= g.d && (x.rola === 'akcent' || (x.hr && x.hr >= STREFY[3][1]))).length + (r === 'mocny' ? 1 : 0);
  const mocnaNast = !ciezki && hr.length && mocneT < OCR.mocneTyg; const sTet = `${STREFY[1][1]}-${gora}`;
  const rowno = Math.max(25, Math.min(60, do5(g.min))); const nastJ = mocnaNast ? ['trenmocno', `15 minut rozgrzewki, potem 4 razy 3 minuty mocno i 3 minuty lekko, na koniec 10 minut spokojnie. W mocnych odcinkach tętno ma dojść do ${STREFY[3][1]}-${STREFY[4][1]}, a ostatni ma wyjść tak samo jak pierwszy.`] : [w('trenspok', rowno + 15), `10 minut lekko, ${rowno} minut równo z tętnem ${sTet}, 5 minut lekko. Możesz przy tym swobodnie rozmawiać.${ciezki || mocneT < OCR.mocneTyg ? '' : ' Mocnych treningów w tym tygodniu już wystarczy.'}`];
  const nast = Object.keys(KAL).sort().find((d) => d > g.d && KAL[d].p.length && !GDN[d]); const nr = nast && T[KAL[nast].p[0]].r;
  const dalej = [ciezki ? `Przez 24 godziny tylko lekki ruch${r === 'mocny' ? ', kolejny mocny trening najwcześniej za 2 dni' : ''}. Nogi po rowerze bywają ciężkie przy bieganiu, więc mocny bieg zostaw na później.` : 'Ta jazda nie wymaga dodatkowego odpoczynku. Następnego dnia trenuj według planu.', g.d >= DZIS && nast ? `Następny w planie: ${KAL[nast].p.map((x) => T[x].n).join(', ')}, ${DNP[nrD(nast)].toLowerCase()} ${dataS(nast)}.${ciezki && ['mocny', 'dlugi'].includes(nr) && nast === dd(g.d, 1) ? ' Po dzisiejszej jeździe zrób go krócej albo przestaw o dzień.' : ''}` : ''].filter(Boolean);

  const reszta = ['pozycja', 'lokcie', 'siodelko', 'chlodzenie', 'kadencja'].filter((x) => !tech.includes(x)); const n0 = Math.round(Date.parse(g.d) / 864e5) % reszta.length;
  const techL = [...tech, ...reszta.slice(n0), ...reszta.slice(0, n0)].slice(0, 2);
  const ocena = !hr.length ? ['sr', 'Jazda zaliczona, bez oceny tętna'] : pop.length > 1 || wazne ? ['sr', 'Dobry trening, z uwagami'] : pop.length ? ['sr', 'Dobry trening, z uwagą'] : ['ok', 'Bardzo dobry trening'];
  const proc = g.hr ? Math.round((g.hr / maxT) * 100) : 0; const lista = (l) => l.map((x) => `<li>${x}</li>`).join('');
  const wstep = `${RODZ_R[r][0]}, ${czasS(g.min)}${g.km ? ` i ${prz(g.km)} km` : ''}${g.hr ? `, ze średnim tętnem ${g.hr}, czyli ${proc}% Twojego maksimum` : ''}. ${hr.length || pid ? `Cel takiej jazdy to ${RODZ_R[r][1]}.` : ''}`;

  return `<div class="ka ocena ${ocena[0]}"><h3>Ocena trenera</h3><div class="ocn">${ocena[1]}</div>
  <p>${wstep}</p>${przebieg ? `<p>${przebieg}</p>` : ''}<p>${tlo.join(' ')}</p>
  ${dob.length ? `<h4>Co wyszło dobrze</h4><ul class="ocl ok">${lista(dob)}</ul>` : ''}${pop.length ? `<h4>Co poprawić</h4><ul class="ocl uw">${lista(pop)}</ul>` : ''}
  <h4>Technika na następną jazdę</h4>${techL.map((k) => wierszW(...TECH_R[k])).join('')}
  <h4>Co dalej</h4><ul class="ocl">${lista(dalej)}</ul>
  <h4>Moja propozycja na następną jazdę</h4><p style="margin-bottom:10px">${nastJ[1]}</p>${wT(nastJ[0])}</div>
  ${wokolT({ s: 'rower', min: razemMin || g.min, mocny: r === 'mocny', srodek: trenazer, g })}`;
}


// ----- Trener na co dzień: rady rano i wieczorem, podsumowanie dnia i tygodnia, aktywne przerwy w sile -----
const GODZ = () => { const q = new URLSearchParams(location.search).get('godz'); const d = new Date(); return q === null ? d.getHours() + d.getMinutes() / 60 : +q; };
const RANO_OD = 8.25; // 8:15: od tej pory rady na nowy dzień (razem z porannym powiadomieniem), wcześniej jeszcze podsumowanie wczorajszego
const WIECZOR = 15; // od tej godziny karta trenera pokazuje podsumowanie dnia zamiast rad na rano
const SEN_DOBRY = 450; const SEN_MALO = 420; const SEN_ZLE = 360; // minuty snu: 7,5 h, 7 h, 6 h
const HRV_NIZEJ = -10; const HRV_WYZEJ = 5; const SPOCZ_WYZEJ = 3; const MOCNY_PKT = 60; const ZMECZONY = -20;
const NAZ_IK = { bieg: 'Bieg', sila: 'Siła', rower: 'Rower', mob: 'Mobilność', gory: 'Góry', woda: 'Pływanie', serce: 'Airbike i HIIT' };

const sumaP = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0); const srP = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const noc = (iso) => DANE.NOCE[iso] || {};
const normaHRV = (iso) => srP([...Array(42)].map((_, n) => noc(dd(iso, -n - 3)).hrv).filter(Boolean));
const zostalo = (iso) => (KAL[iso] ? KAL[iso].p : []).filter((id) => !(GDN[iso] || []).some((g) => g.ik === IKT(id)));
const proc = (a, b) => Math.round((a / b - 1) * 100);
const swiez = (iso) => (PRG[iso] ? Math.round(PRG[iso].kondycja - PRG[iso].zmeczenie) : null);
const nrDnia = (iso) => Math.round(Date.parse(iso) / 864e5);

// Przypomnienia o zdrowiu: kręgosłup i łokieć (urazy z 11.2026), nawodnienie, rozruch po służbie; zmieniane z dnia na dzień
const ZDROWIE = [
  'Przy każdym podnoszeniu ciężaru napnij brzuch, zanim ruszysz. Plecy w lędźwiach mają zostać proste, bez zaokrąglania na dole ruchu.',
  'Lewy łokieć: przy przyciąganiu i uginaniu wybieraj chwyt neutralny, kciuki do góry. Jeśli ból przekracza 3 w skali do 10, odpuść to ćwiczenie.',
  'Pij regularnie w ciągu dnia, około 2,5 litra, w dni treningu i na służbie więcej. Mocz ma być jasny.',
  'Po długim siedzeniu, w samochodzie albo na dyżurce, wstań na 2 minuty: kilka skłonów bioder i koci grzbiet. Lędźwie to lubią.',
  'Białko w każdym posiłku, w sumie około 130 gramów dziennie. To ono odbudowuje mięśnie po treningu.',
  'Ostatnia kawa najpóźniej 8 godzin przed snem. Kofeina wieczorem skraca głęboki sen, nawet gdy zasypiasz bez problemu.',
];
const radaZdr = (iso, k = 0) => ZDROWIE[(nrDnia(iso) + k) % ZDROWIE.length];

// Rady na początek dnia: noc, regeneracja, służba, plan
function radyRano(iso) {
  const r = []; const n = noc(iso); const nh = normaHRV(iso); const sl = KAL[iso] && KAL[iso].sl; const poSl = KAL[dd(iso, -1)] && KAL[dd(iso, -1)].sl; const g = iso === DZIS ? gotP().p : null; const pl = zostalo(iso);
  if (n.sen) { if (n.sen < SEN_ZLE) { r.push(['uw', `Ostatniej nocy spałeś tylko ${hm(n.sen)} h. Po takiej nocy organizm gorzej znosi wysiłek i łatwiej o kontuzję. ${n.sen < NOC.senMin ? 'Dziś odpuść trening' : 'Trening zrób lżej albo krócej'}, a jeśli się da, zrób 20 minut drzemki po południu.`]); } else if (n.sen < SEN_MALO) { r.push(['sr', `Ostatniej nocy spałeś ${hm(n.sen)} h, trochę za mało. Dziś połóż się pół godziny wcześniej niż zwykle.`]); } else if (n.sen >= SEN_DOBRY) { r.push(['ok', `Dobra noc: ${hm(n.sen)} h snu. To najlepsza regeneracja, jaką możesz sobie dać.`]); } }
  if (n.hrv && nh) { const z = proc(n.hrv, nh); if (z <= HRV_NIZEJ) { r.push(['uw', `HRV ${n.hrv} ms, o ${-z}% niżej niż zwykle. Układ nerwowy jeszcze się regeneruje. Dziś nie dokładaj nic ponad plan.`]); } else if (z >= HRV_WYZEJ) { r.push(['ok', `HRV ${n.hrv} ms, wyżej niż zwykle. Organizm dobrze się zregenerował.`]); } }
  if (n.tetno && DANE.SPOCZ && n.tetno >= DANE.SPOCZ.do + SPOCZ_WYZEJ) { r.push(['uw', `Tętno spoczynkowe ${n.tetno}, wyższe niż zwykle (${DANE.SPOCZ.od} do ${DANE.SPOCZ.do}). Tak bywa przy zmęczeniu, odwodnieniu albo na początku przeziębienia. Jeśli czujesz drapanie w gardle albo rozbicie, dziś tylko spacer.`]); }
  if (sl) { r.push(['in', 'Dziś służba. Weź jedzenie na całą dobę, jedz o stałych porach i pij regularnie. Trening tylko wtedy, gdy będzie spokojnie, i krótki.']); } else if (poSl) { r.push(['in', 'Dzień po służbie. Najpierw odeśpij, trening zrób dopiero po południu i bez dokładania intensywności.']); }
  if (pl.length) { r.push(['in', `W planie: ${pl.map((id) => `${T[id].n} (${hm(T[id].min)} h)`).join(', ')}.${sl ? ' Na służbie zrób to tylko wtedy, gdy będzie spokojnie.' : g !== null ? g < PROG_LEKKO ? ` Gotowość ${g}%, więc zrób to spokojniej.` : ` Gotowość ${g}%, możesz trenować według planu.` : ''}`]); } else if (!(GDN[iso] || []).length) { r.push(['in', 'Dziś bez treningu w planie. Spacer 30 minut i kilka minut mobilności wystarczą.']); }
  r.push(['in', radaZdr(iso)]);
  return r;
}

// Rady na koniec dnia: co zrobione, jedzenie, sen, jutro
function radyWieczor(iso) {
  const r = []; const g = GDN[iso] || []; const pl = KAL[iso] ? KAL[iso].p : []; const zost = zostalo(iso); const pkt = sumaP(g, 'pkt'); const jutro = dd(iso, 1); const jSl = KAL[jutro] && KAL[jutro].sl; const s = swiez(iso);
  if (g.length) { r.push(['ok', `Zrobione: ${g.map((x) => x.n).join(', ')}, razem ${hm(sumaP(g, 'min'))} h i ${pkt} pkt.${zost.length ? ` Z planu zostało: ${zost.map((id) => T[id].n).join(', ')}. Nie nadrabiaj tego jutro podwójnie.` : pl.length ? ' Plan dnia wykonany.' : ''}`]); } else if (pl.length && !bezT(iso)) { r.push(['sr', 'Dziś bez treningu z planu. Jeden opuszczony dzień niczego nie zmienia. Jutro wróć do planu, bez nadrabiania.']); }
  if (pkt >= MOCNY_PKT) { r.push(['in', 'Mocny dzień. Na kolację białko i węglowodany, na przykład ryż albo ziemniaki z mięsem lub rybą. Wypij dodatkowe pół litra wody.']); }
  if (s !== null && s <= ZMECZONY) { r.push(['uw', `Świeżość ${s}: zmęczenie się zbiera. Jutro trening lżejszy albo dzień wolny, a dziś sen co najmniej 8 godzin.`]); }
  r.push(jSl ? ['in', 'Jutro służba. Połóż się najpóźniej o 22:00 i przygotuj jedzenie na całą dobę już dziś wieczorem.'] : ['in', 'Zaplanuj sen tak, żeby spać 8 godzin. Ostatnia godzina przed snem bez telefonu, w chłodnym i ciemnym pokoju.']);
  if (KAL[jutro] && KAL[jutro].p.length) { r.push(['in', `Jutro w planie: ${KAL[jutro].p.map((id) => T[id].n).join(', ')}.`]); }
  r.push(['in', 'Przed snem 5 minut dla lędźwi: koci grzbiet, pozycja dziecka i otwieranie książki, każde po minucie, spokojnym oddechem.']);
  return r;
}

const listaR = (l) => `<ul class="ocl">${l.map(([k, t]) => `<li class="${k}">${t}</li>`).join('')}</ul>`;

// Karta na ekranie Dziś: rano rady na dzień, od 15:00 podsumowanie dnia; w niedzielę wieczorem i w poniedziałek także tydzień
function kartaTrener() {
  const h = GODZ(); const wiecz = h >= WIECZOR; const noca = h < RANO_OD; const dzien = noca ? dd(DZIS, -1) : DZIS; const rady = wiecz || noca ? radyWieczor(dzien) : radyRano(DZIS); const nr = nrD(DZIS); const tyd = nr === 6 && wiecz ? ponD(DZIS) : nr === 0 ? dd(ponD(DZIS), -7) : null;
  return `<div class="ka trd"><h3>${noca ? 'Podsumowanie wczoraj' : wiecz ? 'Podsumowanie dnia' : 'Na początek dnia'}<button data-a="podsum" data-id="${dzien}">Więcej</button></h3>${listaR(rady.slice(0, 4))}${tyd ? `<button class="zm" data-a="tydzien" data-id="${tyd}"><span>Podsumowanie tygodnia ${zakres(tyd)}</span>${i('dal', 20)}</button>` : ''}</div>`;
}

E.podsum = (iso) => { const g = GDN[iso] || []; const n = noc(iso); const sp = swiez(iso);
  const liczby = [[hm(sumaP(g, 'min')), 'h treningu'], sumaP(g, 'km') && [prz(sumaP(g, 'km')), 'km'], [sumaP(g, 'pkt'), 'pkt'], n.sen && [hm(n.sen), 'h snu'], n.hrv && [n.hrv, 'ms HRV'], n.tetno && [n.tetno, 'tętno rano'], sp !== null && [sp, 'świeżość']].filter(Boolean);
  return `<div class="s">${gora('Dzień z trenerem')}<div class="h h2" style="margin:6px 4px 14px">${DNP[nrD(iso)]}, ${dataS(iso)}</div>
  <div class="ka"><div class="anl">${liczby.map(([a, b]) => `<div><small>${b}</small><b class="dl">${a}</b></div>`).join('')}</div></div>
  <div class="ka"><h3>Na początek dnia</h3>${listaR(radyRano(iso))}</div><div class="ka"><h3>Na koniec dnia</h3>${listaR(radyWieczor(iso))}</div>
  <button class="zm" data-a="tydzien" data-id="${ponD(iso)}"><span>Cały tydzień ${zakres(ponD(iso))}</span>${i('dal', 20)}</button></div>`; };

// Podsumowanie tygodnia: wyniki, plan, sen i regeneracja, forma, ocena i rady na kolejny tydzień
function tydzienD(pon) {
  const dni = [...Array(7)].map((_, k) => dd(pon, k)); const g = dni.flatMap((d) => GDN[d] || []); const noce = dni.map(noc);
  const plan = dni.flatMap((d) => (KAL[d] && d >= PLAN_OD && d <= DZIS ? KAL[d].p.map((id) => [d, id]) : [])); const zr = plan.filter(([d, id]) => (GDN[d] || []).some((x) => x.ik === IKT(id)));
  const sen = srP(noce.map((x) => x.sen).filter(Boolean)); const hrv = srP(noce.map((x) => x.hrv).filter(Boolean)); const sp = srP(noce.map((x) => x.tetno).filter(Boolean));
  const ost = dni.filter((d) => d <= DZIS).at(-1) || pon; const k0 = PRG[dd(pon, -1)]; const k1 = PRG[ost];
  return { dni, g, plan, zr, sen, hrv, sp, malo: noce.filter((x) => x.sen && x.sen < SEN_MALO).length, sl: dni.filter((d) => KAL[d] && KAL[d].sl).length, norma: normaHRV(pon), k0, k1, sw: swiez(ost), typy: Object.entries(g.reduce((a, x) => ({ ...a, [x.ik]: (a[x.ik] || 0) + x.min }), {})).sort((a, b) => b[1] - a[1]) };
}
E.tydzien = (pon) => {
  const w = tydzienD(pon); const p = tydzienD(dd(pon, -7)); const km = sumaP(w.g.filter((x) => x.ik === 'bieg' || x.ik === 'gory'), 'km'); const czas = sumaP(w.g, 'min'); const czasP = sumaP(p.g, 'min');
  const real = w.plan.length ? Math.round((w.zr.length / w.plan.length) * 100) : null; const dk = w.k0 && w.k1 ? Math.round(w.k1.kondycja - w.k0.kondycja) : null;
  const naj = [...w.g].sort((a, b) => (b.pkt || 0) - (a.pkt || 0))[0]; const dlB = [...w.g].filter((x) => x.ik === 'bieg').sort((a, b) => (b.km || 0) - (a.km || 0))[0];
  const dob = []; const uw = []; const rady = []; const trwa = dd(pon, 6) > DZIS; const zost = trwa ? [...Array(7)].map((_, k) => dd(pon, k)).filter((d) => d > DZIS && KAL[d]).flatMap((d) => KAL[d].p) : [];
  if (real !== null) { (real >= 80 ? dob : uw).push(`Plan zrobiony w ${real}%: ${w.zr.length} z ${w.plan.length} ${naSl(w.plan.length, 'treningu', 'treningów', 'treningów')}${trwa ? ' do dziś' : ''}.`); }
  if (czasP && czas) { const z = proc(czas, czasP); if (z > 25) { uw.push(`Czas treningu wzrósł o ${z}% względem poprzedniego tygodnia. Bezpieczny wzrost to około 10%.`); } }
  if (w.sen) { (w.sen >= SEN_MALO ? dob : uw).push(`Sen średnio ${hm(w.sen)} h na noc${w.malo ? `, ${w.malo} ${naSl(w.malo, 'noc', 'noce', 'nocy')} poniżej 7 godzin` : ''}${p.sen ? `, tydzień wcześniej ${hm(p.sen)} h` : ''}.`); }
  if (w.hrv && w.norma) { const z = proc(w.hrv, w.norma); (z >= -5 ? dob : uw).push(`HRV średnio ${Math.round(w.hrv)} ms, ${Math.abs(z) <= 5 ? 'w granicach Twojej normy' : z > 0 ? `o ${z}% powyżej Twojej normy` : `o ${-z}% poniżej Twojej normy`}.`); }
  if (w.sp && p.sp) { const r = Math.round(w.sp - p.sp); if (r >= 2) { uw.push(`Tętno spoczynkowe średnio ${Math.round(w.sp)}, o ${r} wyżej niż tydzień wcześniej. To znak zmęczenia.`); } else if (r <= -1) { dob.push(`Tętno spoczynkowe średnio ${Math.round(w.sp)}, niżej niż tydzień wcześniej. Organizm dobrze znosi trening.`); } }
  if (dk) { (dk > 0 ? dob : uw).push(`Kondycja ${dk >= 0 ? 'wzrosła' : 'spadła'} o ${Math.abs(dk)} pkt, do ${Math.round(w.k1.kondycja)}.`); }
  const sila = w.g.filter((x) => x.ik === 'sila').length; const bieg = w.g.filter((x) => x.ik === 'bieg').length;
  // Rady na kolejny tydzień: najpierw sen i zmęczenie, potem braki w treningu
  if (w.sen && w.sen < SEN_MALO) { rady.push('Najważniejsze teraz: sen. Ustal stałą godzinę kładzenia się w dni bez służby i trzymaj się jej przez 7 dni.'); }
  if ((w.sw !== null && w.sw <= ZMECZONY) || (w.hrv && w.norma && proc(w.hrv, w.norma) < -8)) { rady.push('Organizm jest zmęczony. Następny tydzień zrób lżejszy: o jedną trzecią mniej czasu i bez mocnych akcentów. Forma przyjdzie po odpoczynku.'); } else if (real !== null && real >= 80 && dk !== null && dk >= 0) { rady.push('Tydzień zrobiony dobrze i organizm to znosi. W przyszłym możesz dodać około 10% czasu, na przykład wydłużyć długi bieg o 10 minut.'); }
  if (trwa) { rady.push(zost.length ? `Do końca tygodnia w planie: ${zost.map((id) => T[id].n).join(', ')}.` : 'Do końca tygodnia nie ma już treningów w planie.'); } else if (!sila) { rady.push('W tym tygodniu nie było siły. Zrób przynajmniej jedną: chroni kręgosłup i kolana, a biegaczowi daje mocniejszy krok.'); } else if (sila >= 3 && bieg <= 1) { rady.push('Dużo siły, mało biegania. Pamiętaj o 2-3 spokojnych biegach, żeby nie stracić bazy tlenowej.'); }
  if (w.sl >= 2) { rady.push(`${w.sl} ${naSl(w.sl, 'służba', 'służby', 'służb')} w tygodniu. Dzień po służbie traktuj jako lekki, a mocny trening zostaw na drugi dzień wolny.`); }
  rady.push(radaZdr(pon, 2));
  const ocena = trwa ? ['sr', 'Tydzień w trakcie'] : uw.length <= 1 && dob.length >= 2 ? ['ok', 'Dobry tydzień'] : uw.length > dob.length ? ['uw', 'Tydzień do poprawy'] : ['sr', 'Przyzwoity tydzień, z uwagami'];
  const liczby = [[hm(czas), 'h treningu'], [w.g.length, naSl(w.g.length, 'trening', 'treningi', 'treningów')], km && [prz(km), 'km biegu'], [sumaP(w.g, 'pkt'), 'pkt'], w.sen && [hm(w.sen), 'h snu średnio'], w.hrv && [Math.round(w.hrv), 'ms HRV średnio'], w.sp && [Math.round(w.sp), 'tętno rano średnio'], w.k1 && [Math.round(w.k1.kondycja), 'kondycja']].filter(Boolean);
  const nawi = `<div class="w mz" style="margin:6px 4px 14px"><button class="tnw" data-a="tydzien" data-id="${dd(pon, -7)}">Wcześniej</button><b>${zakres(pon)}</b>${dd(pon, 7) <= DZIS ? `<button class="tnw" data-a="tydzien" data-id="${dd(pon, 7)}">Później</button>` : '<span class="tnw" style="visibility:hidden">Później</span>'}</div>`;
  return `<div class="s">${gora('Podsumowanie tygodnia')}${nawi}
  <div class="ka"><div class="anl">${liczby.map(([a, b]) => `<div><small>${b}</small><b class="dl">${a}</b></div>`).join('')}</div>${w.typy.length ? `<p class="m" style="margin-top:14px">${w.typy.map(([k, m]) => `${NAZ_IK[k] || 'Inne'} ${hm(m)} h`).join(', ')}</p>` : ''}</div>
  <div class="ka ocena ${ocena[0]}"><h3>Ocena trenera</h3><div class="ocn">${ocena[1]}</div>${naj ? `<p>Najmocniejszy trening: ${naj.n}, ${DNP[nrD(naj.d)].toLowerCase()}, ${naj.pkt} pkt.${dlB ? ` Najdłuższy bieg: ${prz(dlB.km)} km.` : ''}</p>` : '<p>W tym tygodniu nie było treningów z zegarka.</p>'}
  ${dob.length ? `<h4>Co wyszło dobrze</h4><ul class="ocl ok">${dob.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}${uw.length ? `<h4>Na co uważać</h4><ul class="ocl uw">${uw.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
  <h4>${trwa ? 'Na resztę tygodnia' : 'Na kolejny tydzień'}</h4><ul class="ocl">${rady.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>`;
};
Object.assign(AK, { podsum: (iso) => idz('podsum', iso), tydzien: (pon) => { if (stos.at(-1)[0] === 'tydzien') { stos[stos.length - 1] = ['tydzien', pon]; rysuj(); } else { idz('tydzien', pon); } } });

// Postępy: wejście do podsumowań tygodni
const pdPost = E.postepy; E.postepy = () => pdPost().replace('<div class="ka">', `<button class="zm" style="margin-bottom:14px" data-a="tydzien" data-id="${nrD(DZIS) === 0 ? dd(ponD(DZIS), -7) : ponD(DZIS)}"><span>Podsumowania tygodni</span>${i('dal', 20)}</button><div class="ka">`);

// ----- Aktywne przerwy: w przerwie między seriami lekkie ćwiczenie core albo mobilności, nie siłowe -----
// Tylko core i mobilność, bez ćwiczeń siłowych; core spokojny, bez obciążania lędźwi
const PRZ_NOGI = ['ksiazka', 'aniol', 'robakm', 'nitka', 'piesek', 'kociz']; // po nogach: otwieranie klatki, barki i core
const PRZ_GORA = ['h9090', 'muszla', 'wymachy', 'mostek1', 'robakm', 'rowno', 'lydkas']; // po rękach i plecach: biodra, kostki, równowaga i core
const PRZ_SRODEK = ['h9090', 'ksiazka', 'muszla', 'aniol', 'wymachy']; // po ćwiczeniu na brzuch: mobilność bez napinania tułowia
const RODZ_PRZ = { robakm: 'Core', piesek: 'Core', rowno: 'Równowaga', muszla: 'Aktywacja bioder', mostek1: 'Aktywacja bioder', ksiazka: 'Otwieranie klatki', aniol: 'Otwieranie klatki', nitka: 'Otwieranie klatki' }; // reszta to mobilność
const PRZ_CZAS = 30; // sekund; reszta przerwy na spokojny oddech przed serią
const partia = (c) => { const tg = (CW[c] && CW[c].tg) || []; return tg[0] === 'g' ? 'nogi' : tg[0] === 'w' || /pomp|wycis|podciag|wiosl|twarz|nadglow|dipy|brt|brb|mlotek/.test(c) ? 'gora' : tg[0] === 'b' && /pallof|deska|robak|brzusz|lodka|piesek/.test(c) ? 'srodek' : tg.includes('g') || /przysiad|wykrok|mostek|lydk|bulgar|sklon|rdl|ciag|goblet|stopien/.test(c) ? 'nogi' : 'srodek'; };
const wypelniacz = (c, n) => { const l = { nogi: PRZ_NOGI, gora: PRZ_GORA, srodek: PRZ_SRODEK }[partia(c)].filter((x) => CW[x]); return l[n % l.length]; };
const opisW = (x) => (CW[x].jak ? (Array.isArray(CW[x].jak) ? CW[x].jak[0] : CW[x].jak) : CW[x].dawka);
const stPrzA = E.przerwa; E.przerwa = () => {
  const h = stPrzA(); const t = T[sesja.id]; if (!t.cw || t.r === 'mob' || sesja.poEt) { return h; }
  const ost = sesja.wyn[sesja.nr].length ? sesja.cw[sesja.nr] : sesja.cw[Math.max(0, sesja.nr - 1)]; const n = sesja.wyn.reduce((a, x) => a + x.length, 0); const x = wypelniacz(ost, n); if (!x) { return h; }
  return h.replace('bottom:30px;background:var(--ink);border-radius:34px;padding:20px">', `bottom:30px;background:var(--ink);border-radius:34px;padding:20px"><button class="akp" data-a="cwk" data-id="${x}">${obrazCw(x)}<small>Active rest, ${PRZ_CZAS} sekund: ${(RODZ_PRZ[x] || 'Mobilność').toLowerCase()}</small><b>${CW[x].nazwa}</b><span>${opisW(x)}</span></button>`);
};


// ----- Jedzenie: wszystkie posiłki dnia, zamienniki pod ręką, gotowanie na zapas, przekąski w drodze -----
const ILE_ALT = 2; const PO_CZASIE = 60; // posiłek uznaję za bieżący do godziny po jego porze
const minutyP = (g) => { const [h, m] = g.split(':').map(Number); return h * 60 + m; };
const terazMin = () => { const q = new URLSearchParams(location.search).get('godz'); const d = new Date(); return q === null ? d.getHours() * 60 + d.getMinutes() : Math.round(+q * 60); };

// Który posiłek jest teraz: ostatni, którego pora minęła mniej niż godzinę temu; zjedzony przeskakuje na następny
function biezacy(m, z) {
  const t = terazMin(); let k = 0;
  m.forEach(([g], n) => { if (minutyP(g) - PO_CZASIE <= t) { k = n; } });
  if (t > minutyP(m[k][0]) + PO_CZASIE && k + 1 < m.length) { k += 1; }
  while (k < m.length - 1 && z.has(k)) { k += 1; }
  return k;
}

// Zamienniki tego samego rodzaju (śniadanie, obiad, przekąska, kolacja), inne niż reszta dnia; codziennie inne
function zamienniki(id, k, iso) {
  const m = menuNa(iso).map((x) => x[2]); const l = KOL[PRZ[id].ty].filter((x) => x !== id && !m.includes(x)); const s = (Math.round(Date.parse(iso) / DOBA) * 3 + k * 5) % Math.max(1, l.length);
  return [...l.slice(s), ...l.slice(0, s)].slice(0, ILE_ALT);
}
const altP = (id, k, iso) => `<div class="alt"><span class="m">Zamiast tego:</span>${zamienniki(id, k, iso).map((x) => `<button class="alt1" data-a="altpos" data-id="${x}" data-n="${k}" data-iso="${iso}">${obraz(PZD[x], 'ob mini')}<span><b>${kr(PRZ[x].nazwa)}</b><small>${PRZ[x].kcal} kcal, ${PRZ[x].bialko} g białka</small></span>${i('zam', 18)}</button>`).join('')}<button class="altw" data-a="altwiecej" data-id="${k}" data-iso="${iso}">Więcej propozycji</button></div>`;

// Ekran Dziś: cała lista posiłków, bieżący wyróżniony, pod nim zamienniki
function posilkiDzis() {
  const m = menuNa(DZIS); const z = zjedzone(DZIS); const b = biezacy(m, z);
  return `<div class="ka pdz2"><h3>Jedzenie dziś<button data-a="idz" data-id="jedzenie">Wszystko</button></h3>${m.map(([g, ro, id], k) => { const p = PRZ[id]; const zj = z.has(k);
    return `<section class="pos ${k === b ? 'teraz' : ''} ${zj ? 'zj' : ''}"><div class="posh"><b>${ro}</b><span>${zj ? 'zjedzone' : k === b ? 'teraz' : g}</span></div><button class="pos1" data-a="przepis" data-id="${id}">${obraz(PZD[id], 'ob srd')}<span class="sr"><b>${kr(p.nazwa)}</b><span class="m">${p.kcal} kcal, ${p.bialko} g białka</span></span>${zj ? i('ok', 20) : i('dal', 20)}</button>${zj ? '' : altP(id, k, DZIS)}</section>`; }).join('')}</div>`;
}

// Na zapas: dania na co najmniej 2 porcje, które dobrze stoją w lodówce; ryż i ryba krócej
const DNI_LOD = (id) => { const p = PRZ[id]; const sk = p.skladniki.map((s) => s.co).join(' '); return p.tg.includes('ryba') ? 1 : /ryż/.test(sk) ? 2 : 3; }; // ile dni jeść, licząc dzień gotowania
const ZAPAS = () => Object.keys(PRZ).filter((id) => PRZ[id].ty === 'o' && PRZ[id].porcje >= 2 && PRZ[id].tg.includes('pudelko') && naIle(id) >= 2).sort((a, b) => Math.min(PRZ[b].porcje, DNI_LOD(b)) - Math.min(PRZ[a].porcje, DNI_LOD(a)) || PRZ[b].bialko - PRZ[a].bialko);
const naIle = (id) => Math.min(PRZ[id].porcje, DNI_LOD(id), 3);
E.zapas = () => { const od = jIso < DZIS ? DZIS : jIso;
  return `<div class="s">${gora('Gotuję na zapas')}<p style="margin:6px 4px 16px">Ugotuj raz, jedz przez 2-3 dni. Wybrane danie wpiszę jako obiad od ${od === DZIS ? 'dziś' : dataS(od)} na kolejne dni.</p>
  <div class="ka"><h3>Jak przechowywać</h3>${[['Szybko schłódź', 'Rozłóż do pojemników i wstaw do lodówki najpóźniej 2 godziny po ugotowaniu.'], ['Gulasze, zupy, mięso z warzywami', 'W lodówce do 3 dni.'], ['Dania z ryżem', 'Najwyżej do następnego dnia, podgrzewaj do gorącego.'], ['Ryba', 'Najlepiej zjedz w dniu gotowania.'], ['Dłużej', 'Porcje na czwarty dzień i dalej zamroź od razu.']].map(([a, b]) => `<div class="wn"><b>${a}</b><p>${b}</p></div>`).join('')}</div>
  ${ZAPAS().map((id) => { const p = PRZ[id]; const n = naIle(id); return `<div class="rz dod"><button data-a="przepis" data-id="${id}">${obraz(PZD[id])}<span class="sr"><span class="m">${p.czas}, na ${n} ${naSl(n, 'dzień', 'dni', 'dni')}${p.tg.includes('mrozenie') ? ', można mrozić' : ''}</span><b>${kr(p.nazwa)}</b><span class="m">${p.kcal} kcal, ${p.bialko} g białka w porcji</span></span></button><button class="ko" data-a="gotujzap" data-id="${id}" aria-label="Ugotuję to: ${p.nazwa}">${i('plus', 21)}</button></div>`; }).join('')}</div>`; };

const OBIAD = 1; // indeks obiadu w PORY
Object.assign(AK, {
  altpos: (d, b) => { const iso = b.dataset.iso; const m = menuNa(iso).map((x) => x[2]); m[b.dataset.n] = d; zapDzien(iso, { menu: m }); wczytajDzien(); rysuj(true); komunikat(`Zamienione na: ${kr(PRZ[d].nazwa).toLowerCase()}`); },
  altwiecej: (d, b) => { jIso = b.dataset.iso; AK.zampos(d); },
  zapas: () => idz('zapas'),
  wdrodze: (d) => { sw.co = 'droga'; AK.sklep(d); },
  gotujzap: (d) => { const od = jIso < DZIS ? DZIS : jIso; const n = naIle(d);
    for (let k = 0; k < n; k += 1) { const iso = dd(od, k); const m = menuNa(iso).map((x) => x[2]); m[OBIAD] = d; zapDzien(iso, { menu: m }); }
    wczytajDzien(); stos = [['jedzenie']]; rysuj(); komunikat(`${kr(PRZ[d].nazwa)}: obiad na ${n} ${naSl(n, 'dzień', 'dni', 'dni')}`); },
});

// Daniom bez własnego zdjęcia daję zdjęcie bardzo podobnej potrawy; reszta czeka na własne zdjęcia
const PODOBNE = [[/^Kanapk|na grzance|Pasta rybna|Krakersy/, 'kanapki'], [/owsiank/i, 'owsianka'], [/[Zz]up/, 'zupa'], [/^Makaron|Gnocchi/, 'makaron'], [/[Ss]mażony ryż|Miska z tuńczykiem|z ryżem i jajkiem|z ryżem i wołowiną|z ryżem i brokułem/, 'ryz'], [/Łosoś|Dorsz|Ryba|Krewetki/, 'losos'], [/^Skyr|^Serek|^Twarożek|^Galaretka|^Koktajl/, 'miska'], [/Chili/, 'chili']];
Object.keys(PRZ).forEach((id) => { if (FOTO[PZD[id]]) { return; } const x = PODOBNE.find(([r]) => r.test(PRZ[id].nazwa)); if (x && FOTO[x[1]]) { PZD[id] = x[1]; } });
const PODOBNE_ID = { k3: 's9', k14: 's9', o32: 's9', k4: 'k13', s5: 'k13', s11: 's4', s14: 's4', s12: 's8', o16: 'o13', k9: 'o13', o30: 'o13', o24: 'o20', k5: 'o9', k6: 'o8', k7: 'o29', k12: 's15', p6: 'p18', k2: 'p13', k17: 'p13' };
Object.entries(PODOBNE_ID).forEach(([id, z]) => { if (!FOTO[PZD[id]] && FOTO[PZD[z]]) { PZD[id] = PZD[z]; } });


// ----- Najbliższe dni: plan na kilka dni do przodu, żeby ułożyć sobie czas i w razie potrzeby przestawić trening -----
const DNI_NAJ = 5;
const nazwaDnia = (iso) => (iso === DZIS ? 'Dziś' : iso === dd(DZIS, 1) ? 'Jutro' : DNP[nrD(iso)]);
function najblizsze(od, ile, tyt) {
  const dni = [...Array(ile)].map((_, k) => dd(od, k));
  return `<div class="ka najb"><h3>${tyt}<button data-a="przesplan">Cały plan</button></h3>${dni.map((iso) => { const d = KAL[iso]; const g = GDN[iso] || []; const pl = d ? d.p : []; const bz = bezT(iso);
    const wiersze = bz ? '<span class="m">bez treningu</span>' : pl.length ? pl.map((id) => { const zr = g.some((x) => x.ik === IKT(id)); return `<span class="nt ${zr ? 'zr' : ''}">${i(IKT(id), 20)}<b>${T[id].n}</b><em>${hm(T[id].min)}${zr ? ' ' + ptak : ''}</em></span>`; }).join('') : '<span class="m">wolne</span>';
    return `<div class="nd"><button class="ndh" data-a="dzient" data-id="${iso}"><b>${nazwaDnia(iso)}</b><span class="m">${dataS(iso)}${d && d.sl ? ', służba' : ''}</span>${i('dal', 18)}</button><div class="ndt">${wiersze}</div>${!bz && pl.length && iso >= DZIS && !g.length ? `<button class="ndp" data-a="przenies" data-id="${iso}">Przestaw</button>` : ''}</div>`; }).join('')}</div>`;
}
AK.przesplan = () => { stos = [['plan']]; wybr = DZIS; msc = DZIS.slice(0, 7); rysuj(); };

// ----- Ocena wysiłku 1-10 po treningu; od niej zależy ciężar na następny raz -----
// Przykład: 7 i wszystkie serie zrobione = więcej kg, 9 = bez zmian, 10 = mniej kg
const RPE_DODAJ = 8;
const RPE_UJMIJ = 10;
const RPE_OPIS = ['', 'Bardzo lekko', 'Bardzo lekko', 'Lekko', 'Lekko', 'Umiarkowanie', 'Umiarkowanie', 'Ciężko, ale z zapasem 3 powtórzeń', 'Ciężko, zapas 2 powtórzeń', 'Bardzo ciężko, zapas 1 powtórzenia', 'Do granic, bez zapasu'];
function skalaRPE() {
  const r = sesja.rpe || 0;
  return `<div class="ka"><h3>Jak ciężko było, od 1 do 10?</h3><div class="rpe">${[...Array(10)].map((_, n) => `<button class="${r === n + 1 ? 'akt' : ''}" data-a="krpe" data-id="${n + 1}">${n + 1}</button>`).join('')}</div><p class="m" style="margin:8px 2px 0">${r ? `${RPE_OPIS[r]}. ${sesja.cw ? (r <= RPE_DODAJ ? 'Jeśli zrobiłeś wszystkie serie, następnym razem dodam ciężar.' : r >= RPE_UJMIJ ? 'Następnym razem zmniejszę ciężar.' : 'Następnym razem zostawię ten sam ciężar.') : ''}` : 'Oceń cały trening. 7-8 to dobry trening siłowy: ciężko, ale kilka powtórzeń zostaje w zapasie.'}</p></div>`;
}
AK.krpe = (d) => { sesja.uw = $('#uwagi').value; sesja.rpe = Number(d); sesja.tr = sesja.rpe <= 4 ? 'lekko' : sesja.rpe <= 6 ? 'ok' : 'ciezko'; rysuj(true); };
function poZapisie(l) {
  const c = l.filter((x) => x.rodzaj === 'ciezar'); const w = c.filter((x) => x.dane.czysto).length; const m = c.filter((x) => x.dane.mniej).length;
  if (w) { return `Zapisane. Następnym razem więcej kg w ${w} ${naSl(w, 'ćwiczeniu', 'ćwiczeniach', 'ćwiczeniach')}`; }
  if (m) { return 'Zapisane. Następnym razem trochę mniej kg'; }
  return 'Trening zapisany';
}

// ----- Przeciąganie treningu palcem w kalendarzu na telefonie -----
// Przytrzymaj dzień z treningiem pół sekundy, przesuń palec na inny dzień i puść: treningi zamienią się miejscami
const PRZYTRZYMAJ_MS = 450;
const LUZ_PX = 10;
let dot = null;
const dzienPod = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('.mi button[data-id]'); };
const moznaPrzen = (iso) => KAL[iso] && !GDN[iso] && iso >= DZIS;
document.addEventListener('touchstart', (e) => {
  const k = e.target.closest('.mi button[data-id]'); if (!k || !moznaPrzen(k.dataset.id) || e.touches.length > 1) { return; }
  const t = e.touches[0]; dot = { z: k.dataset.id, x: t.clientX, y: t.clientY, tryb: 0 };
  dot.czas = setTimeout(() => { if (!dot) { return; } dot.tryb = 1; k.classList.add('ciag'); if (navigator.vibrate) { navigator.vibrate(15); } }, PRZYTRZYMAJ_MS);
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!dot) { return; } const t = e.touches[0];
  if (!dot.tryb) { if (Math.hypot(t.clientX - dot.x, t.clientY - dot.y) > LUZ_PX) { clearTimeout(dot.czas); dot = null; } return; }
  e.preventDefault(); const k = dzienPod(t.clientX, t.clientY);
  document.querySelectorAll('.mi .nad').forEach((x) => { if (x !== k) { x.classList.remove('nad'); } });
  if (k && k.dataset.id !== dot.z && moznaPrzen(k.dataset.id)) { k.classList.add('nad'); }
}, { passive: false });
document.addEventListener('touchend', (e) => {
  if (!dot) { return; } clearTimeout(dot.czas); const d = dot; dot = null; if (!d.tryb) { return; }
  e.preventDefault(); const t = e.changedTouches[0]; const k = dzienPod(t.clientX, t.clientY);
  document.querySelectorAll('.mi .ciag, .mi .nad').forEach((x) => x.classList.remove('ciag', 'nad'));
  if (!k || k.dataset.id === d.z || !moznaPrzen(k.dataset.id)) { return; }
  const nazwa = T[KAL[d.z].p[0]].n; zamienDni(d.z, k.dataset.id); komunikat(`${nazwa} przeniesiony na ${DNP[nrD(k.dataset.id)].toLowerCase()}, ${dataS(k.dataset.id)}`);
}, { passive: false });
document.addEventListener('touchcancel', () => { if (dot) { clearTimeout(dot.czas); dot = null; } document.querySelectorAll('.mi .ciag, .mi .nad').forEach((x) => x.classList.remove('ciag', 'nad')); });


// ===== Drogowskaz: testy sprawności, siła, tempo przy tętnie, ciało, fundamenty tygodnia =====
const DNI_TESTU = 56;
const MAX_KOREKT = 2;

// ----- Testy sprawności co 8 tygodni -----
// k = klucz, n = nazwa, j = jednostka, cel = poziom zdrowego biegacza po czterdziestce, st = obie strony, kor = ćwiczenie na słabość
const TESTY = [
  { k: 'kostka', n: 'Kostka przy ścianie', j: 'cm', cel: 10, st: 1, kor: 'gkost', jak: 'Stań przodem do ściany. Ugnij kolano do ściany, pięta zostaje na ziemi. Odsuwaj stopę, aż kolano przestanie dotykać. Zapisz największą odległość palców od ściany.' },
  { k: 'przysiad', n: 'Głęboki przysiad', j: 's', cel: 30, kor: 'glebokip', jak: 'Stopy na szerokość bioder, pięty na ziemi. Zejdź jak najniżej i trzymaj, najdłużej 60 sekund.' },
  { k: 'noga', n: 'Jedna noga, oczy zamknięte', j: 's', cel: 20, st: 1, kor: 'rowno', jak: 'Ręce na biodrach, zamknij oczy. Czas kończy się, gdy druga stopa dotknie ziemi albo stopa podporowa się przesunie.' },
  { k: 'lydka', n: 'Wspięcia na palce jedną nogą', j: 'razy', cel: 25, st: 1, kor: 'lydka1', jak: 'Na jednej nodze, palcem ręki trzymaj się ściany. Wspinaj się wysoko w rytmie raz na sekundę, aż do zmęczenia.' },
  { k: 'zwis', n: 'Zwis na drążku', j: 's', cel: 60, kor: 'farmer', jak: 'Złap drążek mocno na szerokość barków i wisz na prostych rękach. Gdy boli łokieć albo bark, zostaw puste pole.' },
  { k: 'deska', n: 'Deska bokiem', j: 's', cel: 60, st: 1, kor: 'deskab', jak: 'Na łokciu i boku stopy, biodra w linii z barkami. Trzymaj, aż biodra zaczną opadać.' },
];
const testyL = () => ust('testy', { l: [] }).l;
const wynT = (w, t) => (t.st ? [w[t.k + 'L'], w[t.k + 'P']] : [w[t.k]]).filter((x) => x !== undefined && x !== '');
const slabe = (w) => TESTY.filter((t) => { const v = wynT(w, t).map(Number); if (!v.length) { return false; } const mn = Math.min(...v); return mn < t.cel || (v.length === 2 && Math.max(...v) > mn * 1.15); });
const testNaCzas = () => { const l = testyL(); return !l.length || odKiedy(l[0].d) <= -DNI_TESTU; };
function testyKarta() {
  const l = testyL(); const w = l[0]; const p = l[1];
  const wiersz2 = (t) => { const v = w ? wynT(w, t) : []; const pv = p ? wynT(p, t) : []; const r = v.length && pv.length ? Math.min(...v.map(Number)) - Math.min(...pv.map(Number)) : null; const ok = v.length && !slabe(w).includes(t);
    return `<div class="rg"><span><b>${t.n}</b><small>cel ${t.cel} ${t.j}${t.st ? ' na każdą stronę' : ''}</small></span><span style="text-align:right"><b class="dl">${v.length ? v.join(' / ') : '-'}</b>${r ? `<br><small class="${r > 0 ? 'lepiej' : 'gorzej'}">${r > 0 ? '+' : ''}${prz(r)} od ostatniego</small>` : v.length ? `<br><small class="${ok ? 'lepiej' : 'gorzej'}">${ok ? 'dobrze' : 'do poprawy'}</small>` : ''}</span></div>`; };
  const sl = w ? slabe(w) : [];
  return `<div class="ka"><h3>Testy sprawności<button data-a="testy">${w ? 'Nowy test' : 'Zrób test'}</button></h3>${w ? `<p class="m" style="margin:0 0 6px">Ostatnio ${dataK(w.d)}${testNaCzas() ? ', czas na kolejny' : `, następny za ${DNI_TESTU + odKiedy(w.d)} dni`}.</p>${TESTY.map(wiersz2).join('')}${sl.length ? `<p style="margin-top:10px">Do każdego treningu siły dokładam: ${sl.slice(0, MAX_KOREKT).map((t) => CW[t.kor].nazwa.toLowerCase()).join(' i ')}.</p>` : ''}` : '<p>Sześć prostych prób, razem 15 minut. Powtarzamy je co 8 tygodni i od razu widać, czy nogi, stopy i tułów są sprawniejsze. Słabą stronę dokładam do treningów siły.</p>'}</div>`;
}
E.testy = () => `<div class="s">${gora('Testy sprawności')}<p class="m" style="margin:0 4px 14px">Zrób je po krótkiej rozgrzewce, w butach albo boso, zawsze tak samo. Wpisz to, co masz. Pola możesz zostawić puste.</p><form data-f="testy">${TESTY.map((t) => `<div class="ka"><h3>${t.n}</h3><p class="m" style="margin:0 0 12px">${t.jak} Cel: ${t.cel} ${t.j}.</p><div class="w" style="gap:12px">${(t.st ? [['L', 'Lewa'], ['P', 'Prawa']] : [['', 'Wynik']]).map(([s, n]) => `<label style="flex:1"><span class="m" style="display:block;font-size:14px;margin-bottom:4px">${n}, ${t.j}</span><input class="inp" name="${t.k}${s}" type="number" inputmode="decimal" min="0" max="300" step="0.5"></label>`).join('')}</div></div>`).join('')}<button class="cz kol" type="submit">Zapisz wyniki</button></form></div>`;
FORMY.testy = (f) => { const w = { d: DZIS }; TESTY.forEach((t) => { (t.st ? [t.k + 'L', t.k + 'P'] : [t.k]).forEach((k) => { const v = f.get(k); if (v !== '' && v !== null) { w[k] = Number(String(v).replace(',', '.')); } }); }); if (Object.keys(w).length < 2) { return false; } zapUst('testy', { l: [w, ...testyL().filter((x) => x.d !== DZIS)] }); komunikat('Wyniki zapisane'); stos = [['postepy']]; return true; };
AK.testy = () => idz('testy');
ZAKL.testy = 'post';

// ----- Ciało pod kontrolą: ból z ostatnich 14 dni zmienia ćwiczenia w treningu siły -----
const OKNO_BOLU = 14;
const ILE_BOLU = 2;
const ZAM_BOL = {
  lokiec: { mlotek: 'lokiecizo', brbic: 'lokiecizo', mlotekw: 'lokiecizo', podciag: 'odwrotne', podciaganie: 'odwrotne', zwis: 'deskan', kolanaz: 'robakm' },
  ledzwie: { sklon: 'noga1', ciagkb: 'noga1', rdl1: 'noga1', swing: 'mostek1', przysiad: 'wejscie', nadglowe2: 'nadglowe', farmer: 'pallof' },
  kolano: { wykrok: 'mostek', wykrokh: 'mostek', bulgar: 'noga1', przysiad: 'krzeslo', pistolet: 'krzeslo', skok: 'mostek1', pogo: 'lydki', lyzwiarz: 'potwor' },
  achilles: { pogo: 'lydkiz', skok: 'lydkiz', lydki: 'lydkiz', lydka1: 'lydkiz', lydkis: 'lydkiz', lyzwiarz: 'potwor' },
  bark: { nadglowe: 'grot', nadglowe2: 'grot', dipy: 'pompkik', kwyc: 'grot' },
};
let bolAktywne = () => { const od = dd(DZIS, -OKNO_BOLU); const n = {}; Magazyn.lista('trening').filter((x) => x.data >= od && x.dane.bolalo).forEach((x) => { n[x.dane.bolalo] = (n[x.dane.bolalo] || 0) + 1; }); return Object.entries(n).filter(([k, v]) => v >= ILE_BOLU && ZAM_BOL[k]).map(([k, v]) => [k, v]); };
const stStartS = startS;
startS = function (id) {
  stStartS(id); if (!sesja || !sesja.cw || T[id].r !== 'sila' || id.startsWith('uraz_')) { return; }
  const zm = []; bolAktywne().forEach(([k]) => { sesja.cw = sesja.cw.map((c) => { const z = ZAM_BOL[k][c]; if (z && CW[z] && !sesja.cw.includes(z)) { zm.push(CW[z].nazwa); return z; } return c; }); });
  const w = testyL()[0]; const dod = w ? slabe(w).map((t) => t.kor).filter((c) => CW[c] && !sesja.cw.includes(c)).slice(0, MAX_KOREKT) : [];
  sesja.cw = [...sesja.cw, ...dod]; sesja.wyn = sesja.cw.map((_, n) => sesja.wyn[n] || []); ustaw(); rysuj(true);
  const tx = [zm.length && `Ze względu na ból: ${zm.join(', ').toLowerCase()}`, dod.length && `Z testów: ${dod.map((c) => CW[c].nazwa.toLowerCase()).join(', ')}`].filter(Boolean); if (tx.length) { komunikat(tx.join('. ')); }
};
function cialoDzis() {
  const a = bolAktywne(); if (!a.length) { return ''; }
  return `<div class="ka uwg"><h3>Ciało pod kontrolą</h3>${a.map(([k, v]) => `<p>${BOLE[k]} ${k === 'ledzwie' ? 'bolały' : 'bolał'} ${v} razy w ostatnich 14 dniach. W treningach siły podmieniam ćwiczenia, które ${k === 'ledzwie' ? 'je' : 'go'} obciążają, na łagodniejsze. Wrócę do zwykłych, gdy ból ustąpi.</p>`).join('')}</div>`;
}
function cialoPost() {
  const tyg = [...Array(8)].map((_, n) => dd(ponD(DZIS), -7 * (7 - n))); const l = Magazyn.lista('trening').filter((x) => x.data >= tyg[0] && x.dane.bolalo);
  const miejsca = [...new Set(l.map((x) => x.dane.bolalo))];
  return `<div class="ka"><h3>Ciało</h3>${miejsca.length ? `${miejsca.map((k) => `<div class="rg"><span>${BOLE[k] || k}</span><span class="bkr">${tyg.map((p) => { const n = l.filter((x) => x.dane.bolalo === k && x.data >= p && x.data <= dd(p, 6)).length; return `<i class="${n ? 'b' + Math.min(n, 3) : ''}" title="${zakres(p)}: ${n}"></i>`; }).join('')}</span></div>`).join('')}<p class="m" style="font-size:14px;margin-top:8px">Ostatnie 8 tygodni. Kropka to tydzień, w którym coś bolało po treningu.</p>` : '<p>W ostatnich 8 tygodniach nic nie bolało po treningach zapisanych w aplikacji.</p>'}</div>`;
}

// ----- Siła: ciężary głównych ćwiczeń -----
const SILA_GL = ['przysiad', 'wykrok', 'wycisk', 'wycishl', 'wioslo', 'podciag', 'mostek', 'nadglowe'];
function silaKarta() {
  const l = SILA_GL.filter((c) => histKg(c).length);
  if (!l.length) { return '<div class="ka"><h3>Siła</h3><p>Tu zobaczysz, jak rosną ciężary w przysiadzie, wykroku, wyciskaniu i przyciąganiu. Wystarczy, że każdy trening siły w pracy prowadzisz w aplikacji i na końcu klikasz Zapisz trening.</p></div>'; }
  return `<div class="ka"><h3>Siła</h3>${l.map((c) => { const h = histKg(c); const r = h.at(-1).dane.kg - h[0].dane.kg; return `<div style="margin-bottom:14px"><div class="w mz"><b>${CW[c].nazwa}</b><span class="dl">${prz(h.at(-1).dane.kg)} kg${r ? ` <small class="${r > 0 ? 'lepiej' : 'gorzej'}">${r > 0 ? '+' : ''}${prz(r)} od ${dataK(h[0].data)}</small>` : ''}</span></div>${h.length > 1 ? wykresC(c) : ''}</div>`; }).join('')}</div>`;
}

// ----- Tempo i kadencja przy tym samym, spokojnym tętnie -----
// Bieg 3 km lub dłuższy, średnie tętno 118-135, bez gór (najwyżej 20 m w górę na kilometr)
const TETNO_OD = 118;
const TETNO_DO = 135;
const biegiWsz = () => { const m = new Map(); BIEGI.forEach((b) => m.set(`${b.data}-${Math.round(b.km * 10)}`, { d: b.data, km: b.km, sek: b.sek || b.min * 60, hr: b.tetno, up: b.wznios || 0 })); DANE.GAR.filter((g) => g.bieg).forEach((g) => m.set(`${g.d}-${Math.round(g.km * 10)}`, { d: g.d, km: g.km, sek: g.sek || g.min * 60, hr: g.hr, up: g.up || 0, kad: kadB(g.kad, 1) })); return [...m.values()]; };
const MSC_D = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const TEMPO_MAX = 450;
const ILE_MSC = 3;
const tempoKm = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const mediana = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function tempoKarta() {
  const ms = [...Array(12)].map((_, n) => { const d = new Date(Date.UTC(+DZIS.slice(0, 4), +DZIS.slice(5, 7) - 1 - (11 - n), 1)); return d.toISOString().slice(0, 7); });
  const b = biegiWsz().filter((x) => x.km >= 3 && x.hr >= TETNO_OD && x.hr <= TETNO_DO && x.up / x.km <= 20 && x.sek / x.km <= TEMPO_MAX && x.d >= ms[0]);
  const w = ms.map((m) => { const l = b.filter((x) => x.d.startsWith(m)); const k = l.filter((x) => x.kad).map((x) => x.kad); return { m, n: l.length, t: l.length ? mediana(l.map((x) => x.sek / x.km)) : 0, kad: k.length ? Math.round(mediana(k)) : 0 }; });
  const z = w.filter((x) => x.n); if (z.length < 2) { return '<div class="ka"><h3>Tempo przy spokojnym tętnie</h3><p>Za mało spokojnych biegów, żeby pokazać zmianę.</p></div>'; }
  const mx = Math.max(...z.map((x) => x.t)); const mn = Math.min(...z.map((x) => x.t)); const sr3 = (l) => mediana(b.filter((x) => l.some((m) => x.d.startsWith(m.m))).map((x) => x.sek / x.km)); const pocz = z.slice(0, ILE_MSC); const kon = z.slice(-ILE_MSC); const r = z.length >= ILE_MSC * 2 ? Math.round(sr3(kon) - sr3(pocz)) : Math.round(z.at(-1).t - z[0].t); const odM = MSC_D[+z[0].m.slice(5) - 1]; const kz = z.filter((x) => x.kad);
  return `<div class="ka"><h3>Tempo przy spokojnym tętnie</h3><p class="m" style="margin:0 0 10px">Biegi od 3 km ze średnim tętnem ${TETNO_OD}-${TETNO_DO}, bez gór i marszu. Porównuję pierwsze i ostatnie 3 miesiące. Wyższy słupek to szybsze tempo przy tym samym wysiłku.</p><div class="tps">${w.map((x) => `<div><i style="height:${x.n ? 30 + ((mx - x.t) / (mx - mn || 1)) * 70 : 0}%"></i><small>${x.n ? tempoKm(x.t) : ''}</small><span>${MSCM[+x.m.slice(5) - 1].slice(0, 3).toLowerCase()}</span></div>`).join('')}</div>
  <p style="margin-top:12px">${r < 0 ? `Od ${odM} biegasz szybciej o ${-r} s na kilometr przy tym samym tętnie. Wytrzymałość rośnie.` : r > 0 ? `Od ${odM} tempo przy tym samym tętnie spadło o ${r} s na kilometr. Często to zmęczenie, upał albo mało snu. Dołóż spokojnych biegów i pilnuj snu po służbie.` : 'Tempo przy tym samym tętnie trzyma się równo.'}</p>${kz.length ? `<div class="rg" style="margin-top:6px"><span><b>Kadencja</b><small>kroki na minutę, spokojne biegi</small></span><b class="dl">${kz.length > 1 ? `${kz[0].kad} → ${kz.at(-1).kad}` : kz[0].kad}</b></div><p class="m" style="font-size:14px">Cel 165-175. Krótszy, szybszy krok mniej obciąża kolana i Achillesy.</p>` : ''}</div>`;
}

// ----- Ostrzeżenie o kilometrach: tydzień o ponad 15% powyżej średniej z 4 poprzednich -----
const WZROST_KM = 1.15;
function ostrzKm() {
  const b = biegiWsz(); const km = (p) => b.filter((x) => x.d >= p && x.d <= dd(p, 6)).reduce((s, x) => s + x.km, 0); const p = ponD(DZIS);
  const sr = [1, 2, 3, 4].reduce((s, n) => s + km(dd(p, -7 * n)), 0) / 4; const t = km(p); if (sr < 5 || t <= sr * WZROST_KM) { return ''; }
  return `<div class="ka uwg"><h3>Uwaga na kilometry</h3><p>W tym tygodniu masz już ${prz(t)} km biegu, a średnio ${prz(sr)} km. To o ${Math.round((t / sr - 1) * 100)}% więcej. Resztę biegów zrób spokojnie albo zamień na rower. Łydki i Achillesy potrzebują więcej czasu niż serce i płuca.</p></div>`;
}

// ----- Fundamenty tygodnia: podstawy zdrowych stawów po czterdziestce -----
const SKOKI = ['pogo', 'skok', 'lyzwiarz', 'slam', 'padnij'];
const DLUGI_MIN = 60;
cele = function () {
  const p = ponD(DZIS); const l = [...Array(7)].map((_, n) => dd(p, n)); const g = l.flatMap((x) => GDN[x] || []); const zap = Magazyn.lista('trening').filter((x) => x.data >= p && x.data <= l[6]);
  const min = g.reduce((s, x) => s + x.min, 0); const sila = g.filter((x) => x.ik === 'sila').length; const mob = g.filter((x) => x.ik === 'mob').length + zap.filter((x) => x.dane.rola === 'mob').length;
  const dl = g.filter((x) => ['bieg', 'rower', 'gory'].includes(x.ik) && x.min >= DLUGI_MIN && (!x.hr || x.hr <= TETNO_DO)).length;
  const sk = l.filter((x) => (Magazyn.daj('dzien', x) || {}).skoki).length + zap.filter((x) => (x.dane.serie || []).some((s) => SKOKI.includes(s.cw) && s.w && s.w.length)).length;
  const c = (n, a, b, u, dod = '') => `<div class="cel"><span>${n}${dod}</span><div class="dl">${a} z ${b}</div><div class="pa"><i class="${u >= 1 ? 'g' : ''}" style="width:${Math.min(100, u * 100)}%"></i></div></div>`;
  return `<div class="ka"><h3>Fundamenty tygodnia</h3>${c('Czas ruchu', hm(min), '7:00', min / 420)}${c('Siła', sila, 2, sila / 2)}${c('Długi spokojny trening', dl, 1, dl)}${c('Mobilność', mob, 3, mob / 3)}${c('Krótkie skoki', Math.min(sk, 1), 1, sk, sk ? '' : ' <button class="skz" data-a="skoki">Zrobiłem</button>')}
  <p class="m" style="font-size:14px;margin-top:10px">Skoki to 3 serie po 20 podskoków na sztywnych kostkach. Wzmacniają kości i ścięgna. Robisz je na początku Siły A.</p>${testNaCzas() ? '<button class="zm" data-a="testy" style="margin-top:10px"><span>Czas na testy sprawności<small>15 minut, raz na 8 tygodni</small></span>' + i('dal', 20) + '</button>' : ''}</div>`;
};
AK.skoki = () => { zapDzien(DZIS, { skoki: 1 }); rysuj(true); komunikat('Skoki zaliczone'); };

// ----- Wstawienie kart do ekranów Dziś i Postępy -----
const stDzis2 = E.dzis;
E.dzis = () => { const h = stDzis2(); const d = cialoDzis() + ostrzKm(); return d ? h.replace('<div class="ka najb">', `${d}<div class="ka najb">`) : h; };
const stPost2 = E.postepy;
E.postepy = () => stPost2().replace('<div class="ka"><h3>Starty', `${testyKarta()}${silaKarta()}${tempoKarta()}${cialoPost()}<div class="ka"><h3>Starty`);
let bzF = false;
AK.filtry = () => { bzF = true; rysuj(true); };


// ===== Dziś: ocena treningu z zegarka, lżejsza wersja dnia, pogoda i powietrze =====

// ----- Ocena treningu z zegarka: same kliknięcia, zapis w dniu (rodzaj 'dzien', pole oc) -----
// Przykład zapisu: dzien['2026-12-22'].oc['i201'] = { r: 7, b: 'lokiec', t: ['malosnu'] }
const OCENY_DNI = 3;
const WYSILEK = [[3, 'Lekko'], [5, 'W sam raz'], [7, 'Ciężko'], [9, 'Bardzo ciężko'], [10, 'Do granic']];
const SAMOPOCZ = { energia: 'Pełen energii', zmeczony: 'Zmęczony', malosnu: 'Mało snu', nogi: 'Ciężkie nogi', stres: 'Stres', zimno: 'Zimno lub upał' };
const gidG = (g) => g.iv || `${g.d}-${g.g}`;
function ocenyOd(od) {
  const l = []; for (let iso = od; iso <= DZIS; iso = dd(iso, 1)) { const oc = (Magazyn.daj('dzien', iso) || {}).oc || {}; Object.entries(oc).forEach(([gid, v]) => { const g = (GDN[iso] || []).find((x) => gidG(x) === gid) || {}; l.push({ iso, gid, n: g.n, rola: g.rola, ik: g.ik, ...v }); }); }
  Magazyn.lista('trening').filter((x) => x.data >= od && x.dane.trudnosc).forEach((x) => l.push({ iso: x.data, gid: x.id, n: x.dane.nazwa, rola: x.dane.rola, r: x.dane.trudnosc, b: x.dane.bolalo || '', t: [] }));
  return l.sort((a, b) => (a.iso < b.iso ? -1 : 1));
}

// Ból z ocen treningów z zegarka liczy się tak samo jak ból zapisany w aplikacji
bolAktywne = function () { const n = {}; ocenyOd(dd(DZIS, -OKNO_BOLU)).filter((x) => x.b).forEach((x) => { n[x.b] = (n[x.b] || 0) + 1; }); return Object.entries(n).filter(([k, v]) => v >= ILE_BOLU && ZAM_BOL[k]); };

// ----- Jak Trener czyta oceny: proste reguły trenerskie, bez sztucznej inteligencji -----
const CIEZKO = 9;
const SPOKOJNY_CIEZKO = 7;
const ILE_TAGOW = 2;
function noweRady(iso) {
  const r = []; const l = ocenyOd(dd(iso, -7)).filter((x) => x.r);
  const dwa = l.slice(-2); if (dwa.length === 2 && dwa.every((x) => x.r >= CIEZKO)) { r.push(['uw', 'Dwa ostatnie treningi oceniłeś jako bardzo ciężkie. Organizm potrzebuje oddechu: dziś lżej albo krócej, nawet jeśli plan mówi inaczej.']); }
  const sp = l.filter((x) => ['baza', 'mob'].includes(x.rola) && x.r >= SPOKOJNY_CIEZKO).at(-1); if (sp) { r.push(['uw', `Trening „${sp.n}” miał być spokojny, a oceniłeś go jako ciężki. To częsty znak zmęczenia. Przez 2 dni trzymaj tętno nisko i pilnuj snu.`]); }
  const t = {}; l.forEach((x) => (x.t || []).forEach((k) => { t[k] = (t[k] || 0) + 1; }));
  if (t.malosnu >= ILE_TAGOW) { r.push(['sr', `W tym tygodniu ${t.malosnu} razy zaznaczyłeś mało snu. Po służbie odeśpij przed treningiem, a mocniejsze jednostki przesuń na dzień po dobrej nocy.`]); }
  if (t.nogi >= ILE_TAGOW) { r.push(['sr', 'Kilka razy z rzędu ciężkie nogi. Dorzuć 10 minut rolowania ud i łydek wieczorem, a najbliższy bieg zrób bardzo spokojnie.']); }
  if (t.energia >= ILE_TAGOW && !r.length) { r.push(['ok', 'Ostatnio często masz dużo energii po treningach. Jeśli tak zostanie, w przyszłym tygodniu dołożę trochę więcej.']); }
  return r;
}
const stRadyRano = radyRano;
radyRano = function (iso) { return [...noweRady(iso), ...stRadyRano(iso)]; };

// ----- Lżejsza wersja dnia: niska gotowość, krótka noc albo dwa bardzo ciężkie treningi -----
const PROG_GOT = 40;
const SEN_KROTKO = 360;
function lzejszy(d) {
  const id = d.p[0]; const t = T[id]; if (!t || t.r === 'mob' || t.min <= 25) { return null; }
  if (d.k && T[d.k] && T[d.k].min < t.min && T[d.k].r !== 'mocny') { return d.k; }
  return d.sl ? 'gumy' : 'mob';
}
function lzejKarta() {
  const d = KAL[DZIS]; if (!d || GDN[DZIS] || bezT(DZIS) || d.lzej) { return ''; }
  const g = gotP().p; const n = DANE.NOCE[DZIS] || {}; const dwa = ocenyOd(dd(DZIS, -7)).filter((x) => x.r).slice(-2);
  const pow = g < PROG_GOT ? `gotowość ${g}%` : n.sen && n.sen < SEN_KROTKO ? `tylko ${hm(n.sen)} h snu` : dwa.length === 2 && dwa.every((x) => x.r >= CIEZKO) ? 'dwa bardzo ciężkie treningi z rzędu' : '';
  const nowy = pow && lzejszy(d); if (!nowy) { return ''; }
  return `<div class="ka uwg"><h3>Dziś lżej</h3><p>Powód: ${pow}. Zamiast „${T[d.p[0]].n}” proponuję ${T[nowy].n.toLowerCase()}, ${T[nowy].min} min. Mocniejszy trening przesuń na dzień po dobrej nocy.</p><button class="cz kol" style="margin-top:12px" data-a="lzej" data-id="${nowy}">Zamień na lżejszy</button></div>`;
}
AK.lzej = (nowy) => { const k = KAL[DZIS]; const st = k.p[0]; k.p = [nowy]; k.z = st; k.lzej = 1; dopasuj(k); odswiez(); komunikat(`Zamienione. ${T[st].n} czeka w „Zmień ten dzień”`); };

// ----- Pogoda i powietrze: tylko oficjalne źródła -----
// IMGW-PIB: stacja Katowice-Pyrzowice (temperatura, grunt, wiatr), posterunek Żarki (opad), ostrzeżenia dla powiatu.
// GIOŚ: indeks jakości powietrza z najbliższej stacji z aktualnym indeksem, przez funkcję „poranek” (GIOŚ blokuje odczyt z przeglądarki).
const IMGW = 'https://danepubliczne.imgw.pl/api/data';
const STACJA_TEMP = '250190530';
const STACJA_OPAD = '250190140';
const POWIAT_IMGW = '2409';
const NA_ZEWN = ['bieg', 'przysp', 'teren', 'gory', 'spacer', 'podbiegi', 'fartlek', 'ciagly'];
const DO_SRODKA = { teren: ['trenspok', 'marsz'], gory: ['trenspok', 'marsz'], spacer: ['marsz', 'marsz'] };
const POW_ZLE = ['Zły', 'Bardzo zły'];
const POW_SREDNIE = ['Dostateczny'];
let pogoda = null;
async function pobierzPogode() {
  const js = (u) => fetch(u).then((o) => (o.ok ? o.json() : null)).catch(() => null);
  const [t, o, w] = await Promise.all([js(`${IMGW}/meteo/id/${STACJA_TEMP}`), js(`${IMGW}/meteo/id/${STACJA_OPAD}`), js(`${IMGW}/warningsmeteo`)]);
  let pw = null; try { pw = (await Magazyn.funkcja('poranek', { powietrze: 1 })).powietrze || null; } catch { pw = null; }
  const s = (t || [])[0] || {}; const z = (o || [])[0] || {};
  pogoda = { temp: s.temperatura_powietrza !== null && s.temperatura_powietrza !== undefined ? Number(s.temperatura_powietrza) : null, grunt: s.temperatura_gruntu ? Number(s.temperatura_gruntu) : null, wiatr: s.wiatr_srednia_predkosc ? Number(s.wiatr_srednia_predkosc) : null, wilg: s.wilgotnosc_wzgledna ? Number(s.wilgotnosc_wzgledna) : null, opad: z.opad_10min ? Number(z.opad_10min) : 0, godz: (s.temperatura_powietrza_data || '').slice(11, 16), ostrz: (w || []).filter((x) => (x.teryt || []).includes(POWIAT_IMGW) && x.obowiazuje_do >= new Date().toISOString().slice(0, 10)), pw };
  if (stos[stos.length - 1][0] === 'dzis') { rysuj(true); }
}
function ocenaPogody() {
  if (!pogoda) { return null; } const p = pogoda; const pow = [];
  const lod = p.ostrz.some((x) => /oblodzenie|gołoledź|marznąc/i.test(x.nazwa_zdarzenia)) || (p.grunt !== null && p.grunt <= 0.5 && (p.opad > 0 || p.wilg >= 95));
  if (lod) { pow.push('ryzyko gołoledzi'); } if (p.temp !== null && p.temp <= -10) { pow.push(`mróz ${p.temp}°C`); } if (p.temp !== null && p.temp >= 27) { pow.push(`upał ${p.temp}°C`); }
  p.ostrz.filter((x) => !/oblodzenie|gołoledź|marznąc/i.test(x.nazwa_zdarzenia)).forEach((x) => pow.push(`${x.nazwa_zdarzenia.toLowerCase()} (ostrzeżenie IMGW ${x.stopien} stopnia)`));
  const pwz = p.pw && POW_ZLE.includes(p.pw.kat); const pws = p.pw && POW_SREDNIE.includes(p.pw.kat); if (pwz) { pow.push(`powietrze ${p.pw.kat.toLowerCase()}`); }
  return { pow, zle: lod || pwz || (p.temp !== null && (p.temp <= -10 || p.temp >= 27)) || p.ostrz.some((x) => Number(x.stopien) >= 2), mocnyDoSrodka: pws };
}
function pogodaKarta() {
  if (!pogoda) { return ''; } const p = pogoda; const oc = ocenaPogody(); const d = KAL[DZIS]; const id = d && d.p[0]; const b = id && (T[id].baz || id);
  const zewn = id && !GDN[DZIS] && NA_ZEWN.includes(b); const rada = !zewn ? '' : oc.zle ? (DO_SRODKA[b] ? `Dziś lepiej w domu albo w pracy: ${T[DO_SRODKA[b][d.sl ? 1 : 0]].n.toLowerCase()}.` : 'Bieg zrób dziś na bieżni, w domu albo w pracy.') : oc.mocnyDoSrodka && T[id].r === 'mocny' ? 'Powietrze dostateczne: mocny bieg zrób na bieżni, spokojny może być na zewnątrz.' : '';
  return `<div class="ka pog ${oc.zle && zewn ? 'uwg' : ''}"><h3>Pogoda i powietrze<span class="m" style="font-size:13px;font-weight:500">IMGW, GIOŚ${p.godz ? `, pomiar ${p.godz}` : ''}</span></h3><div class="pgl">${[p.temp !== null && [`${prz(p.temp)}°C`, 'powietrze'], p.grunt !== null && [`${prz(p.grunt)}°C`, 'przy gruncie'], p.wiatr !== null && [`${prz(p.wiatr)} m/s`, 'wiatr'], p.pw && [p.pw.kat, 'jakość powietrza']].filter(Boolean).map(([a, n]) => `<span><b>${a}</b><small>${n}</small></span>`).join('')}</div>${oc.pow.length ? `<p style="margin-top:10px"><b>Uwaga:</b> ${oc.pow.join(', ')}.</p>` : ''}${rada ? `<p style="margin-top:8px">${rada}</p>${oc.zle && DO_SRODKA[b] ? `<button class="cz kol" style="margin-top:12px" data-a="dosrodka" data-id="${DO_SRODKA[b][d.sl ? 1 : 0]}">Zamień</button>` : ''}` : ''}${p.pw ? `<p class="m" style="font-size:13px;margin-top:8px">Powietrze: stacja GIOŚ ${p.pw.st}.</p>` : ''}</div>`;
}
AK.dosrodka = (nowy) => { const k = KAL[DZIS]; const st = k.p[0]; k.p = [nowy]; k.z = st; dopasuj(k); odswiez(); komunikat(`Zamienione na: ${T[nowy].n.toLowerCase()}`); };

// ----- Nauka i Wiedza na dziś przenoszę do zakładki Wiedza -----
function wiedzaDzis() { const id = polecany(); const kw = KARTY.find((k) => k.id === { sila: 'spokojnie-80', baza: 'po-mocnym', mob: 'superkompensacja' }[T[id].r]) || KARTY[0]; return `<div class="ka"><h3>Wiedza na dziś</h3><button data-a="karta" data-id="${kw.id}"><b style="font-size:18px">${kw.t}</b><p class="m" style="margin-top:4px">${kw.l}</p></button></div>`; }
const stWiedza = E.wiedza;
E.wiedza = (...a) => { const h = stWiedza(...a); const k = h.indexOf('<div class="h h2">Działy'); const w = `<div class="wdz">${wiedzaDzis()}${naukaKarta()}</div>`; return k < 0 ? h : h.slice(0, k) + w + h.slice(k); };

// ----- Wstawienie na ekran Dziś: najpierw ocena, potem lżej i pogoda, potem rady trenera -----
const stDzis3 = E.dzis;
E.dzis = () => { if (!pogoda) { pogoda = { pusta: 1, ostrz: [] }; pobierzPogode(); } const h = stDzis3(); const w = `${lzejKarta()}${pogoda.pusta ? '' : pogodaKarta()}`; return w ? h.replace('<div class="ka trd">', `${w}<div class="ka trd">`) : h; };

// ===== Bieżnia: notatka po biegu (nachylenie, przewyższenie, dystans z bieżni) i statystyki =====
// Zegarek na bieżni nie zna nachylenia ani wysokości, więc dopisuje się je w aplikacji.
// Zapis w dniu: dzien['2026-12-23'].bz['i301'] = { n: 5, mx: 8, up: 300, dk: 6, u: 'interwały pod górę' }
// n = średnie nachylenie %, mx = najwyższe %, up = metry w górę, dk = dystans z bieżni km, u = uwagi
const BZ_DNI = 90;
const BZ_LISTA = 6;
const BZ_TEMPO_ROZN = 10; // s/km, przy większej różnicy tempa nie porównujemy tętna
const BZ_TETNO_ROZN = 3;
const BZ_POD_GORE = 3; // % nachylenia, od którego tętno wyraźnie rośnie

const bzTak = (g) => !!(g && g.bieg && (g.bieznia || /bieżni/i.test(g.ty || '')));
const bzNota = (g) => polD(g, 'bz') || null;
const bzKm = (g, b) => (b && b.dk) || g.km || 0;

// Metry w górę: wpisane albo policzone z dystansu i nachylenia (6 km przy 5% = 300 m)
const bzUp = (g, b) => { if (!b) { return 0; } if (b.up) { return b.up; } return Math.round(bzKm(g, b) * 10 * (b.n || 0)); };
const bzOpis = (g, b) => [b.n !== undefined && `${prz(b.n)}%`, bzUp(g, b) && `${bzUp(g, b)} m w górę`].filter(Boolean).join(', ');
const bzPrz = (g) => (bzTak(g) ? uwPrz(g) : '');
// Skąd dystans: z bieżni, gdy wpisany w uwagach, inaczej z zegarka
const bzSkad = (g) => (g.kmZ && g.kmZ !== g.km ? `Dystans i tempo liczę z bieżni: ${km2(g.km)} km. Zegarek pokazał ${km2(g.kmZ)} km.` : 'Na bieżni zegarek liczy tempo z ruchu ręki. Jeśli bieżnia pokazała inny dystans, wpisz go w uwagach do tego biegu, a przeliczę całą analizę.');

// Pole liczbowe w okienku uwag (uwagi.js)
const bzPole = (n, nazwa, w, dod) => `<label class="pl"><span>${n}</span><input class="inp" name="${nazwa}" type="text" inputmode="decimal" pattern="[0-9]+([,.][0-9]+)?" value="${w ?? ''}" ${dod}></label>`;

// ----- Analiza treningu: notatka pod liczbami -----
const bzStAnaliza = E.analiza;
E.analiza = (iv) => {
  const h = bzStAnaliza(iv); const g = DANE.GAR.find((x) => x.iv === iv); if (!bzTak(g)) { return h; }
  const b = bzNota(g); const p = h.indexOf('<div class="ka anl">'); const k = h.indexOf('</div></div>', p); if (p < 0 || k < 0) { return h; }
  const tempo = `<p class="m" style="margin-top:6px">${bzSkad(g)}</p>`;
  const karta = `<div class="ka"><h3>Bieżnia</h3>${b ? `<p>${bzOpis(g, b)}${b.mx ? `, najwyżej ${prz(b.mx)}%` : ''}</p>${tempo}${b.n >= BZ_POD_GORE ? `<p class="m" style="margin-top:6px">Przy nachyleniu ${prz(b.n)}% tętno jest wyższe niż na płaskim przy tym samym tempie. Uwagi o zbyt wysokim tętnie poniżej biorą się po części z podbiegu.</p>` : ''}` : '<p class="m">Dopisz nachylenie, a policzę metry w górę i dodam bieg do statystyk bieżni w Postępach.</p>'}<div style="margin-top:10px">${bzPrz(g)}</div></div>`;
  return h.slice(0, k + 12) + karta + h.slice(k + 12);
};

// ----- Postępy: karta Bieżnia z ostatnich 90 dni -----
const WYS_N = Object.fromEntries(WYSILEK);
function bzBiegi() {
  const od = dd(DZIS, -BZ_DNI);
  return DANE.GAR.filter((g) => g.d >= od && bzTak(g)).map((g) => {
    const b = bzNota(g); const km = bzKm(g, b); const oc = uwagiT(g);
    return { g, b, km, up: bzUp(g, b), t: km ? Math.round((g.sek || g.min * 60) / km) : 0, r: oc.r || 0 };
  });
}

// Ten sam bieg (nachylenie, tempo) w odstępie czasu: spadek tętna = lepsza forma
function bzWniosek(l) {
  const z = l.filter((x) => x.b && x.b.n !== undefined && x.g.hr && x.t);
  for (const n of [...new Set(z.map((x) => Math.round(x.b.n)))]) {
    const p = z.filter((x) => Math.round(x.b.n) === n); if (p.length < 2) { continue; }

    const a = p[0]; const c = p.at(-1); if (Math.abs(a.t - c.t) > BZ_TEMPO_ROZN) { continue; }

    const r = c.g.hr - a.g.hr;
    if (r <= -BZ_TETNO_ROZN) { return `Przy nachyleniu ${n}% i podobnym tempie tętno spadło z ${a.g.hr} do ${c.g.hr} (od ${dataS(a.g.d)}). Forma idzie w górę.`; }
    if (r >= BZ_TETNO_ROZN) { return `Przy nachyleniu ${n}% i podobnym tempie tętno wzrosło z ${a.g.hr} do ${c.g.hr} (od ${dataS(a.g.d)}). Często to zmęczenie po służbie albo mało snu.`; }
    return `Przy nachyleniu ${n}% i podobnym tempie tętno trzyma się równo, około ${c.g.hr}.`;
  }
  return 'Gdy zrobisz dwa podobne biegi przy tym samym nachyleniu, porównam tętno i powiem, czy forma rośnie.';
}
function bieznKarta() {
  const l = bzBiegi(); if (!l.length) { return ''; }

  const zN = l.filter((x) => x.b && x.b.n !== undefined); const km = l.reduce((s, x) => s + x.km, 0); const up = l.reduce((s, x) => s + x.up, 0);
  const srN = zN.length ? zN.reduce((s, x) => s + (x.b.n || 0), 0) / zN.length : 0;
  const wiersz = (x) => `<button class="zm" data-a="bznota" data-id="${x.g.iv || gidG(x.g)}"><span>${dataS(x.g.d)}, ${km2(x.km)} km${x.t ? `, ${naMin(x.t)} /km` : ''}<small>${[x.b ? bzOpis(x.g, x.b) : 'bez notatki', x.g.hr && `tętno ${x.g.hr}`, x.r && WYS_N[x.r] && WYS_N[x.r].toLowerCase()].filter(Boolean).join(', ')}</small></span>${i('dal', 20)}</button>`;
  return `<div class="ka"><h3>Bieżnia</h3><p class="m" style="margin:0 0 10px">Ostatnie ${BZ_DNI} dni. Nachylenie i metry w górę z Twoich notatek.</p>
  <div class="ka anl" style="margin:0 0 12px;padding:0;box-shadow:none;background:none"><div><small>Biegi</small><b class="dl">${l.length}</b></div><div><small>Dystans</small><b class="dl">${prz(Math.round(km * 10) / 10)}</b> <small>km</small></div><div><small>W górę</small><b class="dl">${up}</b> <small>m</small></div><div><small>Nachylenie średnio</small><b class="dl">${zN.length ? prz(Math.round(srN * 10) / 10) : '-'}</b> <small>%</small></div></div>
  <p style="margin-bottom:10px">${bzWniosek(l)}</p>
  ${l.slice(-BZ_LISTA).reverse().map(wiersz).join('')}</div>`;
}
const bzStPost = E.postepy;
E.postepy = () => bzStPost().replace('<div class="ka"><h3>Starty', `${bieznKarta()}<div class="ka"><h3>Starty`);


// ===== Moja ocena i uwagi: jedno okienko dla każdego treningu, dystans z bieżni, dziennik =====
// Zapis w dniu: oc[gid] = ocena, kom[gid] = komentarz, bz[gid] = dane z bieżni.
// Trening zapisany w aplikacji trzyma ocenę i komentarz we własnym wpisie (trudnosc, bolalo, uwagi).
const KOM_MAX = 1000;
const DK_ROZN = [0.5, 1.5]; // dystans z bieżni wobec zegarka; poza tym zakresem to raczej literówka, np. 42 zamiast 4,2
const DZ_OKRESY = [['30', '30 dni'], ['90', '90 dni'], ['365', 'Rok'], ['0', 'Wszystko']];
const KM_M = 1000;
const ODC_MIN_M = 100; // krótszej resztki na końcu biegu nie pokazujemy jako odcinka
const DZ_STRONA = 40;
const FORMA_N = { slabo: 'Słabo', srednio: 'Średnio', dobrze: 'Dobrze' };

const uwId = (g) => g.iv || g.app || gidG(g);
const uwSzukaj = (id) => DANE.GAR.find((g) => uwId(g) === id || gidG(g) === id);
const km2 = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
const liczbaP = (v) => { const n = Number(String(v || '').replace(',', '.')); return n > 0 ? n : undefined; };

// Numer z zegarka (iv) może dojść już po ocenie, dlatego szukamy pod oboma kluczami
const polD = (g, pole) => { const p = dzien(g.d)[pole] || {}; return p[g.iv] ?? p[`${g.d}-${g.g}`]; };
const zapPol = (g, pole, v) => { const p = { ...(dzien(g.d)[pole] || {}) }; delete p[`${g.d}-${g.g}`]; p[gidG(g)] = v; return { [pole]: p }; };
const wpisAp = (g) => Magazyn.lista('trening').find((x) => (g.app ? x.id === g.app : x.data === g.d && x.dane.ik === g.ik && Math.abs((x.dane.min || 0) - g.min) <= Math.max(15, g.min * 0.4)));

function uwagiT(g) {
  const o = polD(g, 'oc'); const w = wpisAp(g); const b = bzNota(g) || {}; const a = w ? w.dane : {};
  // Dawna notatka z bieżni zapisana była ze znakami &#..;
  const stara = (b.u || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  return { r: (o && o.r) || a.trudnosc || 0, b: (o && o.b) || a.bolalo || '', t: (o && o.t) || a.samop || [], kom: polD(g, 'kom') ?? (a.uwagi || stara), jest: !!(o || w) };
}
function zapUwagi(g, { r, b, t, kom }) {
  const w = wpisAp(g);
  if (w) { zap('trening', w.id, w.data, { ...w.dane, ...(r ? { trudnosc: r } : {}), bolalo: b, samop: t, uwagi: kom }); }
  const oc = w ? {} : zapPol(g, 'oc', { r, b, t });
  zapDzien(g.d, { ...oc, ...zapPol(g, 'kom', kom) });
}
const uwOpis = (u) => [u.r && `wysiłek ${u.r} na 10`, u.b && `bolało: ${(BOLE[u.b] || u.b).toLowerCase()}`, ...u.t.map((k) => (SAMOPOCZ[k] || k).toLowerCase())].filter(Boolean).join(', ');

// ----- Dystans z bieżni zastępuje dystans z zegarka wszędzie: listy, statystyki, analiza, ocena -----
function zastosujKm(g) {
  const b = bzNota(g); const z = g.kmZ ?? g.km; const nowy = (b && b.dk) || z; if (nowy === g.km) { return; }

  const st = g.km; const sek = g.sek || g.min * 60; g.kmZ = z; g.km = nowy;
  if (g.krok && z) { g.krokZ = g.krokZ ?? g.krok; g.krok = g.krokZ * (nowy / z); }
  DANE.TR.filter((t) => t.data === g.d && t.bieg && t.km === st && Math.abs((t.sek || t.min * 60) - sek) < 60).forEach((t) => { t.km = nowy; });
  BG.filter((x) => x.d === g.d && x.km === st && Math.abs(x.sek - sek) < 60).forEach((x) => { x.km = nowy; });
}

// Kilometry liczone od nowa z wykresu, bo „kilometr” z zegarka ma po poprawce np. 830 m
function noweOdcinki(w) {
  const m = w.metry; const c = w.czas; const l = []; if (!m || !c) { return null; }
  let od = 0; let t0 = c[0] || 0; let m0 = m[0] || 0; let cel = m0 + KM_M;
  const sr = (x, a, b) => { const q = (x || []).slice(a, b + 1).filter((v) => v > 0); return q.length ? Math.round(srA(q) * 10) / 10 : null; };
  for (let n = 1; n < m.length; n += 1) {
    while (m[n] >= cel && m[n] > m[n - 1]) {
      const t = c[n - 1] + ((cel - m[n - 1]) / (m[n] - m[n - 1])) * (c[n] - c[n - 1]);
      l.push({ metry: KM_M, sek: Math.round(t - t0), tetno: sr(w.tetno, od, n), kadencja: sr(w.kadencja, od, n), wznios: 0 }); od = n; t0 = t; m0 = cel; cel += KM_M;
    }
  }
  const reszta = m.at(-1) - m0; if (reszta >= ODC_MIN_M) { l.push({ metry: Math.round(reszta), sek: Math.round(c.at(-1) - t0), tetno: sr(w.tetno, od, m.length), kadencja: sr(w.kadencja, od, m.length), wznios: 0 }); }
  return l;
}
function przeliczSz(iv, sz) {
  if (!sz) { return sz; }
  const skala2 = (g) => (g && g.kmZ && g.km !== g.kmZ ? g.km / g.kmZ : 1); const raz = (o, pola, k) => { const n = { ...o }; pola.forEach((p) => { if (n[p]) { n[p] *= k; } }); return n; };
  const podobne = (sz.podobne || []).map((x) => { const k = skala2(DANE.GAR.find((g) => g.iv && g.iv === String(x.id))); return k === 1 ? x : raz(x, ['metry', 'krok', 'gap'], k); });
  const k = skala2(DANE.GAR.find((g) => g.iv === iv)); if (k === 1) { return { ...sz, podobne }; }

  const wy = { ...(sz.wykres || {}) }; ['metry', 'predkosc'].forEach((p) => { if (wy[p]) { wy[p] = wy[p].map((v) => (v === null ? null : v * k)); } });
  const okr = sz.okrazenia || []; const auto = okr.length > 1 && okr.slice(0, -1).every((o) => o.metry >= KM_AUTO[0] && o.metry <= KM_AUTO[1]);
  return { ...sz, podobne, wykres: wy, trening: raz(sz.trening || {}, ['metry', 'krok', 'gap'], k), odcinki: noweOdcinki(wy) || (sz.odcinki || []).map((o) => raz(o, ['metry'], k)), okrazenia: auto ? [] : okr.map((o) => raz(o, ['metry', 'predkosc'], k)) };
}
DANE.GAR.filter(bzTak).forEach(zastosujKm);

// Sprawdza wpisany dystans; zwraca false, gdy wygląda na pomyłkę
function dkDobry(g, dk) {
  const z = g.kmZ ?? g.km; if (!dk || !z || (dk / z >= DK_ROZN[0] && dk / z <= DK_ROZN[1])) { return true; }
  komunikat(`Sprawdź dystans: ${km2(dk)} km, a zegarek pokazał ${km2(z)} km`); return false;
}

// ----- Okienko: komentarz, ocena i dane z bieżni -----
const uwWybor = (typ, nazwa, l, on) => `<div class="occ">${l.map(([k, n]) => `<label><input type="${typ}" name="${nazwa}" value="${k}" ${on(k) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
AK.uwagi = AK.bznota = (id) => {
  const g = uwSzukaj(id); if (!g) { return; }
  const u = uwagiT(g); const b = bzNota(g) || {}; const bl = u.r ? WYSILEK.reduce((a, x) => (Math.abs(x[0] - u.r) < Math.abs(a - u.r) ? x[0] : a), WYSILEK[0][0]) : 0;
  const biez = !bzTak(g) ? '' : `<p class="ocp" style="margin-top:20px">Dane z bieżni</p>
  ${bzPole('Dystans z bieżni w km', 'dk', b.dk && km2(b.dk), `placeholder="${km2(g.kmZ ?? g.km)} z zegarka"`)}
  ${bzPole('Średnie nachylenie w %', 'n', b.n, '')}${bzPole('Najwyższe nachylenie w %', 'mx', b.mx, '')}${bzPole('Metry w górę (puste = policzę sam)', 'up', b.up, '')}`;
  pokaz(`<form data-f="uwagi" data-id="${id}"><div class="h" style="font-size:26px;margin:0 4px 4px">Moja ocena i uwagi</div><p class="m" style="margin:0 4px 16px">${g.n}, ${dataS(g.d)}, ${hm(g.min)} h</p>
  <label class="pl"><span>Komentarz</span><textarea class="inp" name="kom" rows="4" maxlength="${KOM_MAX}" placeholder="Jak było, co zapamiętać na następny raz">${esc(u.kom)}</textarea></label>
  <p class="ocp">Jak ciężko było?</p>${uwWybor('radio', 'r', WYSILEK, (k) => k === bl)}
  <p class="ocp">Coś bolało?</p>${uwWybor('radio', 'b', Object.entries(BOLE), (k) => k === (u.b || 'nie'))}
  <p class="ocp">Jak się czułeś? <span class="m">możesz wybrać kilka</span></p>${uwWybor('checkbox', 't', Object.entries(SAMOPOCZ), (k) => u.t.includes(k))}
  ${biez}<button class="cz kol" style="margin-top:18px">Zapisz</button></form>`);
};
FORMY.uwagi = (f, id) => {
  const g = uwSzukaj(id); if (!g) { return false; }
  const dk = liczbaP(f.get('dk')); if (!dkDobry(g, dk)) { return false; }

  const b = f.get('b') || 'nie'; zapUwagi(g, { r: Number(f.get('r')) || 0, b: b === 'nie' ? '' : b, t: f.getAll('t'), kom: (f.get('kom') || '').trim() });
  if (bzTak(g)) {
    const nach = String(f.get('n') || '').trim(); const nota = { n: nach === '' ? undefined : liczbaP(nach) || 0, mx: liczbaP(f.get('mx')), up: liczbaP(f.get('up')), dk };
    if (Object.values(nota).some((v) => v !== undefined) || bzNota(g)) { zapDzien(g.d, zapPol(g, 'bz', nota)); zastosujKm(g); }
  }
  komunikat('Zapisane'); setTimeout(odswiez, 0);
  return true;
};

// Przycisk w rozpisce dnia: zawsze dostępny, z podglądem tego, co już zapisane
const uwPrz = (g) => {
  const u = uwagiT(g); const op = [uwOpis(u), bzTak(g) && bzNota(g) && bzOpis(g, bzNota(g))].filter(Boolean).join(', '); const jest = op || u.kom;
  return `${u.kom ? `<p class="uwk">${esc(u.kom)}</p>` : ''}<button class="zm" data-a="uwagi" data-id="${uwId(g)}"><span>${jest ? 'Moja ocena i uwagi' : 'Dodaj ocenę i uwagi'}${op ? `<small>${op}</small>` : ''}</span>${i('dal', 20)}</button>`;
};
// Na Dziś jeden wiersz przy każdym treningu, znika po dodaniu oceny albo komentarza
const uwDzis = (g) => { const u = uwagiT(g); return u.jest || u.kom ? '' : uwPrz(g); };

// ----- Dziennik: wszystkie oceny i komentarze w jednym miejscu -----
let dzOkres = '30'; let dzIle = DZ_STRONA;
const dzOd = () => (dzOkres === '0' ? '' : dd(DZIS, -Number(dzOkres)));
const dzLista = () => DANE.GAR.filter((g) => g.d >= dzOd() && g.d <= DZIS).map((g) => ({ g, u: uwagiT(g) }));
const dzMa = ({ u }) => u.r || u.b || u.t.length || u.kom;
const dzLiczby = (g) => [`${hm(g.min)} h`, g.km && `${km2(g.km)} km`, g.bieg && g.km && `${naMin(Math.round((g.sek || g.min * 60) / g.km))} /km`, g.hr && `tętno ${g.hr}`].filter(Boolean).join(', ');
const dzIleRazy = (l) => { const n = {}; l.forEach((k) => { n[k] = (n[k] || 0) + 1; }); return Object.entries(n).sort((a, b) => b[1] - a[1]); };
function dzForma() { const od = dzOd(); return dzIleRazy(Magazyn.lista('dzien').filter((x) => x.data >= od && x.data <= DZIS && x.dane.forma).map((x) => x.dane.forma)); }
E.dziennik = () => {
  const l = dzLista(); const z = l.filter(dzMa).reverse(); const oc = z.filter((x) => x.u.r); const suma = (k, w = l) => w.reduce((s, x) => s + (x.g[k] || 0), 0); const biegi = l.filter((x) => x.g.bieg);
  const kaf = [['Treningi', l.length, ''], ['Czas', hm(suma('min')), 'h'], ['Dystans biegu', prz(suma('km', biegi)), 'km'], ['Średni wysiłek', oc.length ? prz(srA(oc.map((x) => x.u.r))) : '-', oc.length ? 'na 10' : '']];
  const razy = (t, w) => (w.length ? `<p style="margin-top:12px"><b>${t}</b><br>${w.map(([n, ile]) => `${n}: ${ile}`).join(', ')}</p>` : '');
  const wiersz2 = ({ g, u }) => `<button class="ka dzw" data-a="uwagi" data-id="${uwId(g)}"><b>${g.n}</b><small class="m">${dataK(g.d)}, ${dzLiczby(g)}</small>${uwOpis(u) ? `<small>${uwOpis(u)}</small>` : ''}${u.kom ? `<p>${esc(u.kom)}</p>` : ''}</button>`;
  return `<div class="s">${gora('Dziennik')}${chip(DZ_OKRESY, dzOkres, 'dzokres')}
  <div class="ka" style="margin-top:14px"><div class="anl">${kaf.map(([a, b, c]) => `<div><small>${a}</small><b class="dl">${b}</b> <small>${c}</small></div>`).join('')}</div>
  ${razy('Samopoczucie po treningu', dzIleRazy(z.flatMap((x) => x.u.t)).map(([k, n]) => [SAMOPOCZ[k] || k, n]))}${razy('Co bolało', dzIleRazy(z.map((x) => x.u.b).filter(Boolean)).map(([k, n]) => [BOLE[k] || k, n]))}${razy('Jak się czułeś w ciągu dnia', dzForma().map(([k, n]) => [FORMA_N[k] || k, n]))}</div>
  ${z.length ? `<button class="zm" data-a="dzkopia"><span>Skopiuj do analizy<small>Tekst możesz wkleić w rozmowie z Claude</small></span>${i('dal', 20)}</button>${z.slice(0, dzIle).map(wiersz2).join('')}${z.length > dzIle ? '<button class="zm" data-a="dzwiecej"><span>Pokaż starsze</span></button>' : ''}` : '<p class="m" style="margin:14px 4px">W tym okresie nie ma jeszcze ocen ani komentarzy. Dodasz je w Planie, po dotknięciu dnia.</p>'}</div>`;
};
ZAKL.dziennik = 'post';
Object.assign(AK, {
  dziennik: () => { dzIle = DZ_STRONA; idz('dziennik'); },
  dzokres: (d) => { dzOkres = d; dzIle = DZ_STRONA; rysuj(true); },
  dzwiecej: () => { dzIle += DZ_STRONA; rysuj(true); },
  dzkopia: async () => {
    const w = dzLista().map(({ g, u }) => { const b = bzTak(g) && bzNota(g); const n = DANE.NOCE[g.d] || {}; return [`${g.d} ${g.n}`, dzLiczby(g), b && bzOpis(g, b), n.sen && `sen ${hm(n.sen)} h`, n.hrv && `HRV ${n.hrv}`, uwOpis(u), u.kom && `komentarz: ${u.kom.replace(/\s+/g, ' ')}`].filter(Boolean).join(' | '); });
    try { await navigator.clipboard.writeText(w.join('\n')); komunikat('Skopiowane'); } catch { komunikat('Nie udało się skopiować'); }
  },
});
const uwStPost = E.postepy;
E.postepy = () => uwStPost().replace('<div class="ka"><h3>Starty', (x) => { const n = DANE.GAR.filter((g) => dzMa({ u: uwagiT(g) })).length; return `<div class="ka"><h3>Dziennik<button data-a="dziennik">Otwórz</button></h3><p class="m">${n ? `Treningi z Twoją oceną lub komentarzem: ${n}. Zobacz podsumowanie z wybranego okresu.` : 'Tu zbiorą się Twoje oceny i komentarze z treningów.'}</p></div>${x}`; });


// ===== Zmiany w ostatniej chwili: brak służby i trening grupowy u kolegi =====

// ----- Trening grupowy: rodzaj zależy od dnia tygodnia -----
const GRUPA = { 0: 'grcross', 2: 'grsila', 4: 'grmocny', 6: 'grsila' }; // poniedziałek, środa, piątek, niedziela
const GR_DOM = { grcross: 'domcross', grsila: 'domsila', grmocny: 'dommocny' };
const czyGr = (id) => Object.entries(GR_DOM).flat().includes(id); const grDnia = (iso) => (KAL[iso] ? KAL[iso].p.find(czyGr) : null);
const grZap = () => ust('grupowe', { dni: {} }).dni; const LEKKIE = ['baza', 'mob'];
const swiezyDzis = (iso) => { if (iso === DZIS) { dzisId = null; zapDzien(DZIS, { wybrany: null }); } };

// Trening zegarka z tego dnia (HIIT, siła, kardio) uznaję za ten grupowy
function uznajGr() {
  Object.keys(KAL).forEach((iso) => { const id = grDnia(iso); const l = GDN[iso]; if (!id || !l || l.some((g) => g.ik === IKT(id))) { return; } const g = l.find((x) => ['serce', 'sila'].includes(x.ik)); if (g) { g.ik = IKT(id); } });
}
const stPrzelicz = przelicz; przelicz = function () { stPrzelicz(); uznajGr(); };
uznajGr();
Object.assign(AK, {
  // Trening z planu ustępuje miejsca grupowemu, a ciężki dzień po nim zamieniam na lżejszy
  grupawyb: (iso) => { const gr = GRUPA[nrD(iso)]; pokaz(`<div class="h" style="font-size:26px;margin:0 4px 14px">${T[gr].n.replace(' z grupą', '')}: gdzie dziś?</div>`.replace('dziś', iso === DZIS ? 'dziś' : 'tego dnia') + [[gr, 'Idę do kolegi'], [GR_DOM[gr], 'Zrobię taki w domu']].map(([id, n]) => `<button class="zm" data-a="grupa" data-id="${iso}" data-n="${id}"><span>${n}<small>${T[id].min} min</small></span>${i('dal', 20)}</button>`).join('')); },
  grupa: (iso, b) => {
    zamA(); const d = KAL[iso]; const id = b.dataset.n; const j = dd(iso, 1); const dj = KAL[j]; const z = { p: d.p.map(opisT) };
    const ciezko = T[id].r === 'sila' ? ['sila'] : ['sila', 'mocny', 'dlugi']; let info = '';
    if (dj && !GDN[j] && !grDnia(j) && ciezko.includes(T[dj.p[0]].r)) {
      const nowy = [dj.k, dj.z].find((x) => x && LEKKIE.includes(T[x].r)) || 'mob';
      z.jutro = { p: dj.p.map(opisT), z: dj.z && opisT(dj.z) }; dj.z = dj.p[0]; dj.p = [nowy]; dopasuj(dj); z.jutro.n = opisT(dj.p[0]); info = `. Dzień później lżej: ${T[dj.p[0]].n.toLowerCase()}`;
    }
    d.p = GDN[iso] ? [...d.p.filter((x) => GDN[iso].some((g) => g.ik === IKT(x))), id] : [id]; zapUst('grupowe', { dni: { ...grZap(), [iso]: z } }); swiezyDzis(iso); odswiez(); komunikat(`${T[id].n} w planie${info}`);
  },
  grupanie: (iso) => {
    const dni = { ...grZap() }; const z = dni[iso]; const d = KAL[iso]; const j = dd(iso, 1); const dj = KAL[j]; if (!z) { return; }
    d.p = z.p.map(zOpisu).filter(Boolean); dopasuj(d);
    if (z.jutro && dj && !GDN[j] && JSON.stringify(opisT(dj.p[0])) === JSON.stringify(z.jutro.n)) { dj.p = z.jutro.p.map(zOpisu).filter(Boolean); dj.z = z.jutro.z && zOpisu(z.jutro.z); }
    delete dni[iso]; zapUst('grupowe', { dni }); swiezyDzis(iso); odswiez(); komunikat(`Wrócił plan: ${T[d.p[0]].n.toLowerCase()}`);
  },
  // Bez służby: trening z jednostki zamieniam na domowy i podaję dwa inne do wyboru
  wolne: (iso) => {
    const k = KAL[iso]; const o = JSON.parse(wzorPlanu[iso]);
    if (k.sl) { k.byl = k.p; k.sl = false; const [p, z, kr2] = domowe(k.p[0]); k.p = [p]; k.z = z; k.k = kr2; komunikat(`Bez służby. Plan na dom: ${T[p].n.toLowerCase()}`); } else {
      k.sl = true; k.p = (k.byl || o.p.map(zOpisu)).filter((x) => !czyGr(x)); if (!k.p.length) { k.p = o.p.map(zOpisu); } k.z = o.z && zOpisu(o.z); k.k = o.k && zOpisu(o.k); delete k.byl; const dni = { ...grZap() }; delete dni[iso]; zapUst('grupowe', { dni }); komunikat('Służba wróciła do planu');
    }
    swiezyDzis(iso); odswiez();
  },
});
// [główny, zamiennik, gdy mało czasu]; trenażer, bieżnia, kettlebell i gumy są w domu
function domowe(id) {
  const t = T[id];
  if (t.r === 'sila') { return ['siladom', 'gumycale', 'tulow']; }
  if (t.r === 'mocny') { return [id === 'umiark' ? 'umiark' : 'trenhiit', 'siladom', 'tulow']; }
  if (t.r === 'mob') { return ['biodra', 'spacer', 'mob']; }
  return [w('trenspok', Math.max(30, Math.min(60, t.min))), 'siladom', 'mob'];
}

// ----- Wiersze na Dziś i w rozpisce dnia; po kliknięciu znikają z Dziś, cofnięcie jest w rozpisce dnia -----
const wierszO = (a, iso, n, o, ik) => `<button class="zm" data-a="${a}" data-id="${iso}"><span>${n}<small>${o}</small></span>${i(ik, 20)}</button>`;
const mozeGr = (iso) => { const d = KAL[iso]; return d && iso >= DZIS && !d.sl && GRUPA[nrD(iso)] && !grDnia(iso); };
const wierszGr = (iso) => (mozeGr(iso) ? wierszO('grupawyb', iso, 'Trening jak u kolegi', { grcross: 'dziś cross', grsila: 'dziś siła', grmocny: 'dziś mocny crossfit' }[GRUPA[nrD(iso)]].replace('dziś', iso === DZIS ? 'dziś' : DNP[nrD(iso)].toLowerCase() + ':'), 'serce') : '');
const opcjeDnia = () => { const d = KAL[DZIS]; return odpuszczam() ? '' : `${wierszGr(DZIS)}`; };
const domDzis = () => { const d = KAL[DZIS]; if (!d.dyz || d.sl || grDnia(DZIS)) { return ''; } const l = [['z', d.z], ['k', d.k]].filter(([, x]) => x && x !== d.p[0]); return l.length ? `<p style="font-weight:600;margin:18px 0 4px">Możesz też zrobić w domu</p>${l.map(([q, x]) => `<button class="zm" data-a="podmien" data-id="${DZIS}" data-q="${q}"><span>${T[x].n}<small>${T[x].min} min, ${krotko(x)}</small></span>${i('zam', 20)}</button>`).join('')}` : ''; };
const zmianyDnia = (iso) => { const d = KAL[iso]; return `${wierszGr(iso)}${grDnia(iso) && grZap()[iso] ? wierszO('grupanie', iso, 'Jednak nie robię tego treningu', 'wróci trening z planu', 'odl') : ''}${slZmiana(iso)}`; };

// Na trening z grupą idziesz z własnego wyboru, więc Trener go nie podmienia
const stLzej = lzejKarta; lzejKarta = function () { return grDnia(DZIS) ? '' : stLzej(); };

// ----- Na ekranie treningu: przygotowanie, ćwiczenia po, jedzenie i picie -----
const stTrW = E.trening; E.trening = (id) => {
  const h = stTrW(id); const t = T[id]; const s = czyGr(id) ? 'grupa' : IKT(id) === 'rower' ? 'rower' : ''; if (!s) { return h; }
  const l = t.cwl ? `<div class="h h2">Ćwiczenia</div>${t.cwl.map((c) => wCw(c)).join('')}` : '';
  return h.replace(/<\/div>\s*$/, `${l}<div style="margin-top:18px">${wokolT({ s, min: t.min, mocny: t.r === 'mocny', srodek: true })}</div></div>`);
};


// ===== Poranne powiadomienie o 8:15 i rady na cały dzień =====
// Telefon zapisuje subskrypcję (ustawienia 'push') i krótki plan na 14 dni (ustawienia 'poranek').
// Funkcja Supabase „poranek” o 8:15 wysyła z tego powiadomienie. Treść: plan dnia, śniadanie, ostrzeżenia IMGW.
const VAPID_PUB = 'BOkXgu9EP65DP3RMk2qO44boTvwcYc2EYd9P4OybBc-u6RhVVZe5RdLrdYGErDoQsSVw1SNtnr3dvs7Ycj6QW3I';
const DNI_POWIAD = 14;
const pushMozna = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const zIOS = () => /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
const b64u = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(() => {}); }

// Krótki tekst na każdy dzień, np. „Wtorek, służba. Siła A 0:45. Śniadanie: owsianka z jabłkiem.”
function tekstDnia(iso) {
  const d = KAL[iso]; const tr = bezT(iso) ? 'Dzień bez treningu' : d ? d.p.map((id) => `${T[id].n} ${hm(T[id].min)}`).join(', ') : 'Bez planu';
  let sn = ''; try { const m = menuNa(iso); sn = m && m[0] ? ` Śniadanie: ${PRZ[m[0][2]].nazwa.toLowerCase()}.` : ''; } catch { sn = ''; }
  return `${DNP[nrD(iso)]}${d && d.sl ? ', służba' : ''}. ${tr}.${sn}`;
}
function zapiszPoranki() {
  if (!(ust('push', {}).sub)) { return; }
  const dni = {}; for (let n = 0; n < DNI_POWIAD; n += 1) { const iso = dd(DZIS, n); dni[iso] = tekstDnia(iso); }
  const st = ust('poranek', {}); if (JSON.stringify(st.dni) !== JSON.stringify(dni)) { zapUst('poranek', { dni }); }
}
async function wlaczPush() {
  if (!pushMozna()) { komunikat(zIOS() ? 'Najpierw dodaj Trenera do ekranu początkowego' : 'Ta przeglądarka nie obsługuje powiadomień'); return; }
  if ((await Notification.requestPermission()) !== 'granted') { komunikat('Powiadomienia są zablokowane w ustawieniach telefonu'); return; }
  try {
    const r = await navigator.serviceWorker.ready; const s = (await r.pushManager.getSubscription()) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUB) }));
    zapUst('push', { sub: s.toJSON(), od: DZIS }); zapiszPoranki(); rysuj(true); komunikat('Poranne powiadomienie włączone');
  } catch { komunikat('Nie udało się włączyć powiadomień'); }
}
AK.pushwl = () => { wlaczPush(); };
AK.pushwyl = async () => { try { const r = await navigator.serviceWorker.ready; const s = await r.pushManager.getSubscription(); if (s) { await s.unsubscribe(); } } catch { /* trudno */ } zapUst('push', {}); rysuj(true); komunikat('Powiadomienia wyłączone'); };
AK.pushproba = async () => { zapiszPoranki(); try { const o = await Magazyn.funkcja('poranek', { proba: 1 }); komunikat(o && o.wyslano ? 'Wysłane, za chwilę przyjdzie' : 'Funkcja „poranek” jeszcze nie działa'); } catch { komunikat('Funkcja „poranek” jeszcze nie działa'); } };
function pushKarta() {
  const on = !!ust('push', {}).sub;
  const ios = zIOS() && !pushMozna() ? '<p class="m" style="margin-top:8px">Na iPhonie: w Safari dotknij Udostępnij, potem „Do ekranu początkowego”. Otwórz Trenera z nowej ikony i tam włącz powiadomienie.</p>' : '';
  return `<div class="ka"><h3>Poranne powiadomienie</h3><p>Codziennie o 8:15: plan dnia, śniadanie i ostrzeżenia pogodowe IMGW. Zostaje w powiadomieniach na telefonie do końca dnia.</p>${ios}${on ? '<div class="w" style="gap:8px;margin-top:12px"><button class="cz kol" style="flex:1" data-a="pushproba">Wyślij próbne</button><button class="cz" style="flex:1;background:var(--pow2);color:var(--t)" data-a="pushwyl">Wyłącz</button></div>' : '<button class="cz kol" style="margin-top:12px" data-a="pushwl">Włącz</button>'}</div>`;
}
const stUst2 = E.ustawienia;
E.ustawienia = (...a) => { const h = stUst2(...a); const k = h.indexOf('<div class="ka'); return k < 0 ? h + pushKarta() : h.slice(0, k) + pushKarta() + h.slice(k); };

// ----- Rady „Na początek dnia” zostają do wieczora; po 15:00 dochodzi podsumowanie dnia -----
const stKartaT = kartaTrener;
kartaTrener = function () {
  const h = GODZ(); const st = stKartaT(); zapiszPoranki();
  const pw = !ust('push', {}).sub && pushMozna() ? '<button class="zm" data-a="pushwl" style="margin-top:8px"><span>Włącz poranne powiadomienie o 8:15</span>' + i('dal', 20) + '</button>' : '';
  if (h < WIECZOR || h < RANO_OD) { return pw ? st.replace(/<\/div>$/, `${pw}</div>`) : st; }
  return `<div class="ka trd"><h3>Na początek dnia<button data-a="podsum" data-id="${DZIS}">Więcej</button></h3>${listaR(radyRano(DZIS).slice(0, 4))}</div>${st}`;
};

// ===== Pociągnij w dół, żeby odświeżyć =====
// Działa na głównych zakładkach, gdy ekran jest na samej górze. Nie działa w trakcie treningu ani w otwartym okienku,
// żeby przypadkowy ruch nic nie skasował. Odświeżenie wczytuje nową wersję, zapisy z bazy i dane z zegarka.
const POC_PROG = 110;
const POC_WIDAC = 30;
const POC_WIDOK = 'trener-widok';
const POC_WAZNY_MS = 30000;
let poc = null;

const pocMozna = () => stos.length === 1 && !sesja && !$('#ark').innerHTML && $('#ek').scrollTop <= 0;
function pocZnak(tekst) {
  let e = $('#poc');
  if (!tekst) { if (e) { e.remove(); } return; }
  if (!e) { e = document.createElement('div'); e.id = 'poc'; e.setAttribute('role', 'status'); document.body.append(e); }
  if (e.textContent !== tekst) { e.textContent = tekst; }
}
// Prosi pamięć telefonu o nową wersję; czeka najwyżej kilka sekund
const POC_CZEKAJ_MS = 5000;
const nowaWersja = () => new Promise((ok) => {
  const s = 'serviceWorker' in navigator && navigator.serviceWorker.controller; if (!s) { ok(); return; }
  const k = new MessageChannel(); k.port1.onmessage = () => ok(); setTimeout(ok, POC_CZEKAJ_MS); s.postMessage('nowa', [k.port2]);
});
async function odswiezApke() {
  if (!navigator.onLine) { pocZnak(''); komunikat('Brak internetu, nie mogę odświeżyć'); return; }
  pocZnak('Odświeżam');
  // Bez tej daty Trener od razu po wczytaniu pyta zegarek o nowe treningi
  try { localStorage.removeItem('trener-zegarek'); sessionStorage.setItem(POC_WIDOK, JSON.stringify({ w: stos[0], t: Date.now() })); } catch { zapisDziala = false; }
  await nowaWersja(); location.reload();
}

document.addEventListener('touchstart', (e) => {
  poc = e.touches.length === 1 && e.target.closest('#ek') && pocMozna() ? { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0 } : null;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!poc) { return; }
  const dy = e.touches[0].clientY - poc.y; const dx = Math.abs(e.touches[0].clientX - poc.x);
  // Ruch w bok, przewijanie albo przeciąganie treningu w kalendarzu to nie odświeżanie
  if ((dot && dot.tryb) || e.touches.length > 1 || $('#ek').scrollTop > 0 || (dx > POC_WIDAC && dx > dy)) { poc = null; pocZnak(''); return; }

  poc.d = dy; pocZnak(dy < POC_WIDAC ? '' : dy < POC_PROG ? 'Pociągnij, żeby odświeżyć' : 'Puść, żeby odświeżyć');
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!poc) { return; }
  const d = poc.d; poc = null;
  if (d >= POC_PROG) { odswiezApke(); } else { pocZnak(''); }
});
document.addEventListener('touchcancel', () => { poc = null; pocZnak(''); });

// Po odświeżeniu wracamy na tę samą zakładkę
try { const x = JSON.parse(sessionStorage.getItem(POC_WIDOK) || 'null'); if (x && Date.now() - x.t < POC_WAZNY_MS && E[x.w[0]]) { stos = [x.w]; } } catch { /* zostaje Dziś */ }

// ===== Górny pasek pod ręką =====
// Przy pierwszym ruchu do góry pojawia się pasek z „Wróć” i zostaje, aż zmienisz ekran albo dojedziesz na samą górę.
//   ruch w dół -> nic,  ruch w górę -> pasek,  dalej w dół -> pasek zostaje
{
const PAS_PROG = 6;      // tyle pikseli w górę liczy się jako ruch
const PAS_OD = 90;       // wyżej widać jeszcze zwykły nagłówek
const miejsca = new WeakMap();
let pasY = 0; let pasEkran = null; let pasGlab = 0;

const pasUsun = () => { const p = $('#pasek'); if (p) { p.remove(); } };
function pasPokaz() {
  const s = $('#ek').firstElementChild; const w = s && s.querySelector('[data-a=wroc]');
  // W trakcie serii, przerwy i biegu ekran ma własne przyciski
  if (!w || $('#pasek') || s.matches('.pelny,.wz-bieg') || s.querySelector('.wz-bieg')) { return; }

  const rzad = w.parentElement; const t = s.querySelector('.h.h1') || s.querySelector('.gora b') || s.querySelector('.kt .h'); const pr = [...rzad.children].find((x) => x !== w && x.matches('.ko'));
  const p = document.createElement('div'); p.id = 'pasek';
  const b = document.createElement('b'); b.textContent = t ? t.textContent : '';
  const wst = document.createElement('button'); wst.className = 'ko'; wst.dataset.a = 'wroc'; wst.setAttribute('aria-label', 'Wróć'); wst.innerHTML = i('wst');
  p.append(wst, b, pr ? pr.cloneNode(true) : Object.assign(document.createElement('span'), { className: 'pus' })); $('#ek').after(p);
}
$('#ek').addEventListener('scroll', () => {
  const ek = $('#ek'); const y = ek.scrollTop; const dno = ek.scrollHeight - ek.clientHeight;
  if (y < PAS_OD) { pasUsun(); pasY = y; return; }
  // Odbicie na samym dole strony to nie jest ruch palca do góry
  if (y >= dno - 2) { pasY = dno - 2; return; }
  if (y > pasY) { pasY = y; } else if (pasY - y >= PAS_PROG) { pasY = y; pasPokaz(); }
}, { passive: true });

// „Wróć” oddaje to samo miejsce na liście, z którego ktoś wyszedł
const pasRys = rysuj;
rysuj = function (z) {
  const ek = $('#ek'); if (pasEkran) { miejsca.set(pasEkran, ek.scrollTop); }
  const byl = !!$('#pasek'); const ten = stos[stos.length - 1]; const wraca = !z && ten !== pasEkran && stos.length < pasGlab && miejsca.has(ten);
  pasUsun(); pasRys(z); if (wraca) { ek.scrollTop = miejsca.get(ten); }

  if (z && byl && ek.scrollTop >= PAS_OD) { pasPokaz(); }
  pasEkran = ten; pasGlab = stos.length; pasY = ek.scrollTop;
};
}

// Animacje ćwiczeń: jeden plik z klatkami na ćwiczenie, RUCHY[ob] = [ile klatek, czy w kółko, ile kolumn, odcisk pliku, trzy ujęcia, tempo w kółko]
//   zwykłe ćwiczenie: początek -> koniec, postój, z powrotem;  marsz i żonglerka: w kółko
const KLATKA = [480, 360]; const ARK = {}; const RUCH = { od: 0, ob: '', stop: false, stan: 0 };
const TEMPO = { szybko: 52, zwykle: 85, wolno: 115 };
const SZYBKIE = /^(swing|pogo|skok|slam|lyzwiarz|padnij|k-zarzut|zong\d|skipa)$/;
const MNIEJ = matchMedia('(prefers-reduced-motion: reduce)');
const ARK_MAX = 7; // tyle arkuszy naraz w pamięci telefonu, najdawniej używane wypadają
const arkusz3d = (ob) => { if (!ARK[ob]) { const l = Object.keys(ARK); if (l.length >= ARK_MAX) { l.sort((a, b) => ARK[a].uz - ARK[b].uz).slice(0, l.length - ARK_MAX + 1).forEach((k) => { delete ARK[k]; }); } const o = new Image(); o.src = `foto/a-${ob}.webp?w=${RUCHY[ob][3]}`; o.onerror = () => { delete ARK[ob]; }; ARK[ob] = o; } ARK[ob].uz = performance.now(); return ARK[ob]; };
const gotowyA = (o) => o.complete && o.naturalWidth > 0;

function malujK(p, o, nr) {
  const [, , kol] = RUCHY[p.dataset.ob]; if (p.dataset.nr === String(nr)) { return; }
  // nowsze arkusze mają większe klatki, rozmiar wynika z szerokości pliku
  const s = Math.min(o.naturalWidth / kol, RUCHY[p.dataset.ob][4] ? Infinity : KLATKA[0]); const w = s * 0.75; if (p.width !== s) { p.width = s; p.height = w; }
  const c = p.getContext('2d'); c.clearRect(0, 0, s, w);
  c.drawImage(o, (nr % kol) * s, Math.floor(nr / kol) * w, s, w, 0, 0, s, w); p.dataset.nr = nr;
}

// Numer klatki po czasie t (ms)
function ktoraK(ob, t, trzymaj) {
  const [n, wKolko, , , , wolniej] = RUCHY[ob]; const k = wolniej || (SZYBKIE.test(ob) ? TEMPO.szybko : trzymaj ? TEMPO.wolno : TEMPO.zwykle);
  if (wKolko) { return Math.floor(t / k) % n; }

  const post = SZYBKIE.test(ob) ? 350 : 650; const kon = trzymaj ? 2200 : post; const r = (n - 1) * k; let x = t % (2 * r + post + kon);
  if (x < post) { return 0; } x -= post;
  if (x < r) { return Math.round(x / k); } x -= r;
  if (x < kon) { return n - 1; }
  return Math.max(0, n - 1 - Math.round((x - kon) / k));
}

let klatkaId = 0;
function krokA(teraz) {
  klatkaId = 0; const l = document.querySelectorAll('canvas[data-ob]'); if (!l.length) { return; }
  l.forEach((p) => {
    if (p.dataset.lista) { const r = p.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) { return; } }
    const o = arkusz3d(p.dataset.ob); if (!gotowyA(o)) { return; }
    if (p.dataset.kadr) { malujK(p, o, Number(p.dataset.kadr)); return; }
    if (p.dataset.lista) { malujK(p, o, MNIEJ.matches ? RUCHY[p.dataset.ob][4][1] : ktoraK(p.dataset.ob, teraz, false)); return; }
    if (RUCH.ob !== p.dataset.ob) { Object.assign(RUCH, { ob: p.dataset.ob, od: teraz, stop: MNIEJ.matches, stan: 0 }); }
    if (!RUCH.stop) { RUCH.stan = teraz - RUCH.od; }
    malujK(p, o, ktoraK(p.dataset.ob, RUCH.stan, p.dataset.trzymaj === '1')); p.parentElement.classList.toggle('stop', RUCH.stop);
  });
  klatkaId = requestAnimationFrame(krokA);
}
const ruszA = () => { if (!klatkaId) { klatkaId = requestAnimationFrame(krokA); } };
new MutationObserver(ruszA).observe(document.body, { childList: true, subtree: true });
AK.ruch = () => { RUCH.stop = !RUCH.stop; if (!RUCH.stop) { RUCH.od = performance.now() - RUCH.stan; } };


// ===== Kokpit: cały trening w jednym miejscu; na komputerze pulpit, w telefonie karty jedna pod drugą =====
// Pięć ekranów, najwyżej cztery karty na każdym: Forma, Regeneracja, Plan, Rok, Siła. Wszystko liczone z tych samych danych co reszta Trenera.
const KOK = { dniFormy: 120, dniSportu: 90, tygodni: 14, dniSily: 28, tygSily: 12, prog: [1, 8, 16], dniNocy: 45, dniSnu: 21, sluzbaCo: 3, normaDni: 42, minNocy: 10 };
// Ruch dla zdrowia według WHO: 150 minut umiarkowanie albo 75 intensywnie, siła 2 razy w tygodniu; progi jako część tętna maksymalnego
const WHO = { min: 150, sila: 2, umiar: 0.6, mocno: 0.77, zawsze: ['bieg', 'rower', 'gory', 'woda'] };
const LEKKO = ['Lekko', 'Średnio', 'Mocno', 'Bez tętna'];
const KOK_EK = [['forma', 'Forma', 'post'], ['regen', 'Regeneracja', 'serce'], ['plan', 'Plan', 'plan'], ['rok', 'Rok', 'gory'], ['sila', 'Siła', 'sila']];
const KOK_KOL = { kondycja: '#3987e5', zmeczenie: '#c98500', swiezosc: '#199e70' };
let kokE = null;

const kokK = (kl, tyt, znak, h) => `<section class="kk2 ${kl}"><header><h3>${tyt}</h3>${znak ? `<em>${znak}</em>` : ''}</header>${h}</section>`;
const kokL = (v, j = '', m = 0) => `<p class="kkl"><b data-licz="${v}" data-m="${m}">${m ? prz(v) : Math.round(v)}</b> ${j}</p>`;
const kokT = (v, j) => `<p class="kkl"><b>${v}</b> ${j}</p>`;
const kokRaz = (x) => { const v = Math.round(x * 10) / 10; return `${prz(v)} ${v === 1 ? 'raz' : Number.isInteger(v) ? 'razy' : 'raza'}`; };
const kokGl = (nad, a, b, pod) => `<div class="kkg"><small>${nad}</small><h1>${a} <span>${b}</span></h1><p>${pod.filter(Boolean).map((x) => `<i>${x}</i>`).join('')}</p></div>`;
const kokSuma = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
const tysS = (x) => Math.round(x).toLocaleString('pl-PL');

// Wykres liniowy ze wspólną skalą; pod każdym punktem niewidoczny pasek z podpowiedzią
function kokLinie(serie, etyk, tip, o = {}) {
  const W = KOMP() ? 720 : 350; const H = KOMP() ? o.h || 210 : 190; const jedna = !KOMP() && serie.length === 1; const P = KOMP() ? o.p || 118 : jedna ? 12 : 104; const n = etyk.length; const w2 = serie.flatMap((s) => s.d.filter((v) => v !== null)); if (n < 2 || !w2.length) { return ''; }
  const mx = Math.max(...w2); const mn = Math.min(o.zero ? 0 : mx, ...w2); const X = (k) => 30 + (k / (n - 1)) * (W - 30 - P); const Y = (v) => 12 + (1 - (v - mn) / (mx - mn || 1)) * (H - 40);
  const kon = serie.map((s) => { const k = s.d.findLastIndex((v) => v !== null); return { ...s, x: X(k), y: Y(s.d[k]), v: s.d[k] }; }).sort((a, b) => a.y - b.y); kon.forEach((s, k) => { s.ty = k ? Math.max(s.y, kon[k - 1].ty + 17) : s.y; });
  const pasm = o.pas && o.pas[1] > mn && o.pas[0] < mx ? `<rect class="pas" x="30" width="${W - 30 - P}" y="${Y(Math.min(mx, o.pas[1]))}" height="${Y(Math.max(mn, o.pas[0])) - Y(Math.min(mx, o.pas[1]))}"/>` : '';
  const zn = (o.znak || []).map((k) => `<rect class="sl" x="${X(k) - 3}" y="${H - 26}" width="6" height="6" rx="3"/>`).join('');
  const li = serie.map((s) => `<polyline pathLength="1" points="${s.d.map((v, k) => (v === null ? '' : `${X(k).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean).join(' ')}" stroke="${s.k}"/>`).join('');
  const sz = (W - 30 - P) / (n - 1);
  return `<svg class="kkw" viewBox="0 0 ${W} ${H}" role="img" aria-label="${serie.map((s) => s.n).join(', ')}">${pasm}${zn}${[mx, (mx + mn) / 2, mn].map((v) => `<line x1="30" x2="${W - P}" y1="${Y(v)}" y2="${Y(v)}" class="s"/><text x="24" y="${Y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}${li}
  ${kon.map((s) => `<circle cx="${s.x}" cy="${s.y}" r="4" fill="${s.k}"/>${jedna ? '' : `<text class="e" x="${s.x + 11}" y="${s.ty + 4}">${s.n} ${s.f ? s.f(s.v) : Math.round(s.v)}</text>`}`).join('')}
  ${[0, Math.floor((n - 1) / 2), n - 1].map((k, q) => `<text x="${X(k)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][q]}">${etyk[k]}</text>`).join('')}
  ${etyk.map((_, k) => `<rect class="h" x="${X(k) - sz / 2}" y="0" width="${sz}" height="${H - 24}" data-tip="${esc(tip(k))}"/>`).join('')}</svg>`;
}
const kokSlupki = (l) => { const mx = Math.max(1, ...l.map((x) => x.v + (x.p || 0))); return `<div class="kks">${l.map((x) => `<div data-tip="${esc(x.tip)}" class="${x.ten ? 'ten' : ''}"><span><u style="height:${((x.p || 0) / mx) * 100}%"></u><i style="height:${(x.v / mx) * 100}%"></i></span><small>${x.n}</small></div>`).join('')}</div>`; };
const kokStos = (l) => { const mx = Math.max(1, ...l.map((x) => x.w3.reduce((a, b) => a + b, 0))); return `<div class="kks">${l.map((x) => `<div data-tip="${esc(x.tip)}"><span>${[2, 1, 0, 3].map((q) => (x.w3[q] ? `<i class="z${q}" style="height:${(x.w3[q] / mx) * 100}%"></i>` : '')).join('')}</span><small>${x.n}</small></div>`).join('')}</div>`; };
const kokPaski = (l) => { const mx = Math.max(1, ...l.map((x) => x[1])); return `<div class="kkp">${l.map(([n, v, t]) => `<div><span>${n}</span><b>${t}</b><i><u style="width:${(v / mx) * 100}%"></u></i></div>`).join('')}</div>`; };

// ----- Forma -----
function kokForma() {
  const l = PRZEB.slice(-KOK.dniFormy); const a = PRG[DZIS] && GDN[DZIS] ? PRG[DZIS] : l.at(-1); const sw = Math.round(a.swiezosc); const k28 = PRG[dd(a.d, -28)]; const zm = k28 ? Math.round(a.kondycja) - Math.round(k28.kondycja) : 0;
  const kier = zm >= 2 ? 'Kondycja rośnie' : zm <= -2 ? 'Kondycja spada' : 'Kondycja się trzyma'; const opis = sw > 5 ? 'Jesteś wypoczęty' : sw >= -10 ? 'Zmęczenie w normie' : sw >= -20 ? 'Zbiera się zmęczenie' : 'Potrzebujesz odpoczynku';
  const nd = [...Array(5)].map((_, n) => dd(DZIS, -n)).find((d) => DANE.NOCE[d]); const noc2 = nd ? DANE.NOCE[nd] : null; const tydz2 = (GDN_od(ponD(DZIS)));
  const ost = [...DANE.GAR].filter((g) => g.d <= DZIS).slice(-12).reverse(); const sp = DANE.GAR.filter((g) => g.d > dd(DZIS, -KOK.dniSportu) && g.d <= DZIS); const razem = kokSuma(sp, 'min');
  const dys = Object.keys(DYSC).map((k) => [DYSC[k], kokSuma(sp.filter((g) => g.ik === k), 'min')]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]);
  const wyt = (l2) => l2.filter((g) => !['sila', 'mob'].includes(g.ik)); const ile3 = (l2) => { const w3 = [0, 0, 0, 0]; wyt(l2).forEach((g) => { w3[!g.hr ? 3 : g.hr < STREFY[2][1] ? 0 : g.hr < STREFY[3][1] ? 1 : 2] += g.min; }); return w3; };
  const tyg = [...Array(KOK.tygodni)].map((_, n) => dd(ponD(DZIS), -7 * (KOK.tygodni - 1 - n))).map((p) => { const g = GDN_od(p); const w3 = ile3(g); return { w3, n: p === ponD(DZIS) ? 'ten' : `${+p.slice(8)}.${p.slice(5, 7)}`, tip: `${zakres(p)}: ${LEKKO.map((x, q) => w3[q] && `${x.toLowerCase()} ${czasS(w3[q])}`).filter(Boolean).join(', ') || 'bez wytrzymałości'}; obciążenie ${kokSuma(g, 'pkt')} pkt` }; });
  const m28 = ile3(DANE.GAR.filter((g) => g.d > dd(DZIS, -28) && g.d <= DZIS)); const zT = m28[0] + m28[1] + m28[2];
  return `${kokGl(`${DNP[nrD(DZIS)]}, ${dataS(DZIS)}`, `${kier}: ${Math.round(a.kondycja)}.`, `${opis}, świeżość ${zPlusem(sw)}.`, [`${tydz2.length} ${naSl(tydz2.length, 'trening', 'treningi', 'treningów')} w tym tygodniu`, noc2 && noc2.sen && `ostatni sen ${hm(noc2.sen)} h`, noc2 && noc2.hrv && `HRV ${noc2.hrv}`])}
  <div class="kkr f1">${kokK('a', 'Kondycja, zmęczenie i świeżość', `${KOK.dniFormy} dni`, kokLinie(['kondycja', 'zmeczenie', 'swiezosc'].map((k, n) => ({ n: ['Kondycja', 'Zmęczenie', 'Świeżość'][n], k: KOK_KOL[k], d: l.map((x) => x[k]), f: k === 'swiezosc' ? (v) => zPlusem(Math.round(v)) : null })), l.map((x) => dataS(x.d)), (k) => `${dataS(l[k].d)}: kondycja ${Math.round(l[k].kondycja)}, zmęczenie ${Math.round(l[k].zmeczenie)}, świeżość ${zPlusem(Math.round(l[k].swiezosc))}`))}
  ${kokK('b', 'Ostatnie treningi', '', `<table><tr><th>Trening</th><th>Data</th><th>km</th><th>Czas</th><th>Tętno</th><th>Pkt</th></tr>${ost.map((g) => `<tr data-a="kokdzien" data-id="${g.d}"><td>${i(g.ik, 17)}${g.n}</td><td>${+g.d.slice(8)}.${g.d.slice(5, 7)}</td><td>${g.km ? prz(g.km) : ''}</td><td>${hm(g.min)}</td><td>${g.hr || ''}</td><td>${g.pkt || ''}</td></tr>`).join('')}</table>`)}
  ${kokK('c', 'Na co idzie czas', `${KOK.dniSportu} dni`, kokL(razem / 60, 'godzin') + kokPaski(dys.map(([n, v]) => [n, v, `${Math.round(v / 60)} h`])))}
  ${kokK('d', 'Lekko czy mocno', `${KOK.tygodni} tygodni, bez siły i mobilności`, `${zT ? kokL((m28[0] / zT) * 100, '% czasu lekko w ostatnich 4 tygodniach') : ''}<div class="kkz">${LEKKO.map((x, q) => (tyg.some((y) => y.w3[q]) ? `<span><i class="z${q}"></i>${x}</span>` : '')).join('')}</div>${kokStos(tyg)}<p class="kkn">Według średniego tętna treningu: lekko poniżej ${STREFY[2][1]}, mocno od ${STREFY[3][1]}.</p>`)}</div>`;
}
const GDN_od = (p) => [...Array(7)].flatMap((_, n) => GDN[dd(p, n)] || []);

// ----- Plan -----
function kokPlan() {
  const m = DZIS.slice(0, 7); const p1 = `${m}-01`; const ile = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate(); const mies = DANE.GAR.filter((g) => g.d.startsWith(m) && g.d <= DZIS);
  // Plan liczymy od dnia, w którym powstał; dni przyszłe i dzisiejszy niezrobiony nie obniżają wyniku
  const dniP = Object.keys(KAL).filter((d) => d.startsWith(m) && d >= PLAN_OD && (d < DZIS || GDN[d])); const wPl = dniP.flatMap((d) => KAL[d].p.map((id) => (GDN[d] || []).some((g) => g.ik === IKT(id)))); const zr = wPl.filter(Boolean).length;
  const nd = Object.keys(KAL).sort().find((d) => d >= DZIS && !GDN[d] && !bezT(d) && KAL[d].p.length); const id = nd && KAL[nd].p[0]; const t = id && T[id];
  const dzien2 = (iso) => { const g = GDN[iso] || []; const d = KAL[iso]; return `<button class="${iso === DZIS ? 'dz' : ''}" data-a="kokdzien" data-id="${iso}"><b>${+iso.slice(8)}${d && d.sl ? '<em>służba</em>' : ''}</b>${g.length ? g.slice(0, 2).map((x) => `<u class="zr">${x.n}<s>${hm(x.min)}</s></u>`).join('') + (g.length > 2 ? `<small>i jeszcze ${g.length - 2}</small>` : '') : bezT(iso) ? '<small>bez treningu</small>' : d && iso >= DZIS ? d.p.slice(0, 2).map((x) => `<u>${T[x].n}<s>${hm(T[x].min)}</s></u>`).join('') : ''}</button>`; };
  const tyg = [...Array(12)].map((_, n) => dd(ponD(DZIS), 7 * (n - 7))).map((p) => { const s = sumaT(p); return { v: s.zr || 0, p: s.plan || 0, ten: p === ponD(DZIS), n: p === ponD(DZIS) ? 'ten' : `${+p.slice(8)}.${p.slice(5, 7)}`, tip: `${zakres(p)}: zrobione ${czasS(s.zr || 0)}${s.plan ? `, w planie ${czasS(s.plan)}` : ''}` }; });
  const kr = !t ? '' : t.et ? t.et.slice(0, 5).map((e) => `<li><span>${e[0]}</span><b>${e[1]} min</b></li>`).join('') : (t.cw || []).slice(0, 5).map((c) => `<li><span>${CW[c].nazwa}</span></li>`).join('');
  return `${kokGl(`${MSCM[+m.slice(5) - 1]} ${m.slice(0, 4)}`, wPl.length ? `${zr} z ${wPl.length} treningów z planu za Tobą.` : 'Plan gotowy.', t ? `Następny: ${t.n}, ${nd === DZIS ? 'dziś' : nd === dd(DZIS, 1) ? 'jutro' : dataS(nd)}.` : '', [`${czasS(kokSuma(mies, 'min'))} ruchu w tym miesiącu`, `${mies.length} ${naSl(mies.length, 'trening', 'treningi', 'treningów')}`])}
  <div class="kkr f2">${kokK('a', 'Kalendarz', KOMP() ? 'kliknij dzień, żeby go otworzyć' : 'dotknij dnia', `<div class="kkm">${DN.map((x) => `<small>${x}</small>`).join('')}${'<span></span>'.repeat(nrD(p1))}${[...Array(ile)].map((_, n) => dzien2(dd(p1, n))).join('')}</div>`)}
  ${kokK('b', 'Plan w tym miesiącu', '', wPl.length ? kokL((zr / wPl.length) * 100, '% wykonane') + `<div class="kkx"><i style="width:${(zr / wPl.length) * 100}%"></i></div><p class="kkn">Liczę treningi z planu od ${dataS(PLAN_OD)}. Trening innego rodzaju niż zaplanowany nie zalicza się do wyniku.</p>` : '<p class="kkn">Za wcześnie na podsumowanie.</p>')}
  ${kokK('c', 'Następny trening', nd ? dataS(nd) : '', t ? `${kokL(t.min, 'min')}<p>${t.n}</p><ul>${kr}</ul>` : '<p class="kkn">Brak treningów w planie.</p>')}
  ${kokK('d', 'Tydzień po tygodniu', 'jasne: zrobione, obrys: w planie', kokSlupki(tyg))}</div>`;
}

// ----- Regeneracja: noce na tle własnej normy i cyklu służb -----
// Służba trwa dobę, więc noc na służbie ma w zegarku datę następnego dnia. Przed początkiem planu grafik wyliczam wstecz co 3 dni.
const kokSl = (iso) => { if (KAL[iso]) { return !!KAL[iso].sl; } const k = Object.keys(KAL).sort().find((d) => KAL[d].dyz); return !!k && iso < k && Math.round((Date.parse(k) - Date.parse(iso)) / DOBA) % KOK.sluzbaCo === 0; };
function kokRegen() {
  const N = DANE.NOCE; const dni = [...Array(KOK.dniNocy)].map((_, n) => dd(DZIS, n - KOK.dniNocy + 1)); const v = (d, k) => (N[d] && N[d][k]) || null; const g = gotP(); const op = POZG.find((x) => g.p < x[0]);
  const norma = (k) => { const l = [...Array(KOK.normaDni)].map((_, n) => v(dd(DZIS, -n - 3), k)).filter(Boolean); if (l.length < KOK.minNocy) { return null; } const s = srA(l); const o = Math.sqrt(srA(l.map((x) => (x - s) ** 2))); return [s - o, s + o]; };
  const znak = dni.map((d, k) => (kokSl(dd(d, -1)) ? k : -1)).filter((k) => k >= 0); const ost = (k) => [0, 1, 2, 3].map((n) => dd(DZIS, -n)).find((d) => v(d, k));
  const karta = (kl, tyt, k, nazwa, j) => { const nr = norma(k); const o = ost(k); const jest = dni.filter((d) => v(d, k)).length > 2; return kokK(kl, tyt, `${KOK.dniNocy} nocy`, jest ? `${o ? kokL(v(o, k), `${j}${nr ? `, zwykle ${Math.round(nr[0])}-${Math.round(nr[1])}` : ''}`) : ''}${kokLinie([{ n: nazwa, k: '#3987e5', d: dni.map((d) => v(d, k)) }], dni.map(dataS), (q) => `${dataS(dni[q])}: ${v(dni[q], k) ? `${v(dni[q], k)} ${j}` : 'brak danych'}${kokSl(dd(dni[q], -1)) ? ', noc na służbie' : ''}`, { h: 170, pas: nr, znak, p: 130 })}<p class="kkn"><i class="kkq"></i>noc na służbie${nr ? '<i class="kkq p"></i>Twoja norma' : ''}</p>` : '<p class="kkn">Za mało nocy z zegarka. Wykres pojawi się po kilku nocach.</p>'); };
  const sny = dni.slice(-KOK.dniSnu); const s7 = dni.slice(-7).map((d) => v(d, 'sen')).filter(Boolean); const mxS = Math.max(SEN_DOBRY + 60, ...sny.map((d) => v(d, 'sen') || 0));
  const senH = s7.length ? `${kokT(hm(srA(s7)), 'h średnio z ostatnich 7 nocy')}<div class="kks sen"><b style="bottom:calc(21px + (100% - 21px) * ${SEN_MALO / mxS})"><small>${hm(SEN_MALO)}</small></b>${sny.map((d) => { const x = v(d, 'sen') || 0; const sl = kokSl(dd(d, -1)); return `<div class="${sl ? 'na' : ''}" data-tip="${dataS(d)}: ${x ? `${hm(x)} h snu` : 'brak danych'}${sl ? ', noc na służbie' : ''}"><span><i style="height:${(x / mxS) * 100}%"></i></span><small>${+d.slice(8)}</small></div>`; }).join('')}</div>` : '<p class="kkn">Brak danych o śnie z ostatniego tygodnia.</p>';
  // Cykl 3 dni: noc na służbie, pierwsza i druga noc w domu
  const gr = [['Noc na służbie', 1], ['Pierwsza noc w domu', 2], ['Druga noc w domu', 3]].map(([n, k]) => { const l = dni.filter((d) => kokSl(dd(d, -k)) && ![...Array(k - 1)].some((_, q) => kokSl(dd(d, -q - 1)))); const s = (x) => { const w3 = l.map((d) => v(d, x)).filter(Boolean); return w3.length > 2 ? srA(w3) : null; }; return { n, sen: s('sen'), hrv: s('hrv'), tetno: s('tetno') }; });
  const [a, , c] = gr; const wn = a.sen && c.sen && Math.abs(c.sen - a.sen) >= 15 ? `Na służbie śpisz średnio o ${czasS(Math.abs(c.sen - a.sen))} ${c.sen > a.sen ? 'krócej' : 'dłużej'} niż w drugą noc w domu.` : a.sen && c.sen ? 'Na służbie śpisz podobnie długo jak w domu.' : ''; const wh = a.hrv && c.hrv && Math.abs(c.hrv - a.hrv) >= 2 ? ` HRV jest wtedy ${c.hrv > a.hrv ? 'niższe' : 'wyższe'} o ${Math.round(Math.abs(c.hrv - a.hrv))}.` : '';
  const tab = gr.some((x) => x.sen || x.hrv || x.tetno) ? `<table><tr><th></th><th>Sen</th><th>HRV</th><th>Tętno</th></tr>${gr.map((x) => `<tr><td>${x.n}</td><td>${x.sen ? hm(x.sen) : '-'}</td><td>${x.hrv ? Math.round(x.hrv) : '-'}</td><td>${x.tetno ? Math.round(x.tetno) : '-'}</td></tr>`).join('')}</table><p>${wn}${wh}</p><p class="kkn">Średnie z ${KOK.dniNocy} dni. Służby sprzed ${dataS(PLAN_OD)} wyliczone z grafiku co ${KOK.sluzbaCo} dni.</p>` : '<p class="kkn">Za mało nocy, żeby porównać służby z domem.</p>';
  return `${kokGl(`${DNP[nrD(DZIS)]}, ${dataS(DZIS)}`, `Gotowość ${g.p}%.`, op[2].replace(' albo start', ''), g.cz.map((x) => `${x[0]}: ${x[3].replace(/\.$/, '')}`))}
  <div class="kkr f5">${karta('a', 'HRV w nocy', 'hrv', 'HRV', 'ms')}${kokK('b', 'Ile kosztuje służba', '', tab)}${karta('c', 'Tętno spoczynkowe', 'tetno', 'Tętno', 'ud./min')}${kokK('d', 'Sen', `${KOK.dniSnu} nocy`, senH)}</div>`;
}

// ----- Rok: regularność i zdrowie, bez startów -----
function kokRok() {
  const ileT = 53; const pocz = ponD(dd(DZIS, -364)); const tyg = [...Array(ileT)].map((_, n) => dd(pocz, 7 * n)); const min = (d) => kokSuma(GDN[d] || [], 'min'); const st = (m) => (m >= 90 ? 4 : m >= 60 ? 3 : m >= 30 ? 2 : m > 0 ? 1 : 0);
  const dni = tyg.flatMap((p) => [...Array(7)].map((_, n) => dd(p, n))).filter((d) => d <= DZIS); const akt = dni.filter((d) => min(d) > 0).length; const wsz = dni.flatMap((d) => GDN[d] || []); const srT = wsz.length / (dni.length / 7);
  const tygK = KOMP() ? tyg : tyg.slice(-26); const kal = `<div class="kkq2"><div class="ms">${tygK.map((p, n) => `<small>${(n === 0 && p.slice(5, 7) === tygK[2].slice(5, 7)) || (n > 0 && p.slice(5, 7) !== tygK[n - 1].slice(5, 7)) ? (n > tygK.length - 2 ? '' : MSCM[+p.slice(5, 7) - 1].slice(0, 3).toLowerCase()) : ''}</small>`).join('')}</div><div class="kr2">${tygK.flatMap((p) => [...Array(7)].map((_, n) => dd(p, n))).map((d) => (d > DZIS ? '<i class="po"></i>' : `<i class="q${st(min(d))}" data-tip="${dataK(d)}: ${min(d) ? `${czasS(min(d))}, ${(GDN[d] || []).map((g) => esc(g.n)).join(', ')}` : 'bez treningu'}"></i>`)).join('')}</div><div class="kkz">${[['0', 'bez treningu'], ['1', 'do 30 min'], ['2', '30-60'], ['3', '60-90'], ['4', 'ponad 90']].map(([k, n]) => `<span><i class="q${k}"></i>${n}</span>`).join('')}</div></div>`;
  const rok = DZIS.slice(0, 4); const r1 = String(+rok - 1); const sumR = (r, d) => BG.filter((b) => b.d.startsWith(r) && b.d.slice(5) <= d).reduce((s, b) => s + b.km, 0); const ten = +DZIS.slice(5, 7); const km = [...Array(12)].map((_, n) => { const d = `${String(n + 1).padStart(2, '0')}-31`; return [n < ten ? sumR(rok, d) : null, sumR(r1, d)]; }); const teraz = sumR(rok, DZIS.slice(5));
  const mx = DANE.TETNO.maksymalne; const zdr = [...Array(13)].map((_, n) => dd(ponD(DZIS), -7 * (12 - n))).map((p) => { const g = GDN_od(p); const m = g.filter((x) => !['sila', 'mob'].includes(x.ik)).reduce((s, x) => s + (!x.hr || WHO.zawsze.includes(x.ik) || x.hr >= mx * WHO.umiar ? x.min * (x.hr >= mx * WHO.mocno ? 2 : 1) : 0), 0); const s = g.filter((x) => x.ik === 'sila').length; return { p, m, s, ok: m >= WHO.min && s >= WHO.sila }; }); const pelne = zdr.slice(0, -1); const ok = pelne.filter((x) => x.ok).length;
  const zdrH = `${kokL(ok, `z ${pelne.length} tygodni spełnia obie normy`)}<table><tr><th>Tydzień</th><th>Ruch, cel ${WHO.min} min</th><th>Siła, cel ${WHO.sila}</th></tr>${zdr.slice(-6).reverse().map((x) => `<tr><td>${x.p === ponD(DZIS) ? 'ten, jeszcze trwa' : zakres(x.p)}</td><td>${Math.round(x.m)} ${x.m >= WHO.min ? ptak : ''}</td><td>${x.s} ${x.s >= WHO.sila ? ptak : ''}</td></tr>`).join('')}</table><p class="kkn">Norma WHO dla dorosłych. Minuta intensywna liczy się podwójnie. Kardio z bardzo niskim tętnem się nie liczy.</p>`;
  const wR = DANE.GAR.filter((g) => g.d.startsWith(rok) && g.d <= DZIS);
  return `${kokGl('Ostatnie 12 miesięcy', `Trenujesz średnio ${kokRaz(srT)} w tygodniu.`, `${akt} dni w ruchu.`, [`kondycja dziś ${Math.round(PRZEB.at(-1).kondycja)}`, `${tysS(teraz)} km biegu w ${rok} roku`])}
  <div class="kkr f3">${kokK('a', 'Dzień po dniu', KOMP() ? 'najedź na dzień, żeby zobaczyć trening' : 'ostatnie pół roku, dotknij dnia', kal)}
  ${kokK('b', `Kilometry biegu, ${rok} i ${r1}`, '', `${kokL(teraz, `km, rok temu o tej porze ${tysS(sumR(r1, DZIS.slice(5)))} km`)}${kokLinie([{ n: rok, k: '#3987e5', d: km.map((x) => x[0]), f: tysS }, { n: r1, k: '#8fa1bd', d: km.map((x) => x[1]), f: tysS }], MSCM, (k) => `Do końca miesiąca ${MSCM[k].toLowerCase()}: ${r1} ${tysS(km[k][1])} km${km[k][0] === null ? '' : `, ${rok} ${tysS(km[k][0])} km`}`, { zero: 1, h: 230 })}`)}
  ${kokK('c', 'Ruch dla zdrowia', '', zdrH)}
  ${kokK('d', `Rok ${rok} w liczbach`, '', `<ul>${[['Czas ruchu', `${tysS(kokSuma(wR, 'min') / 60)} h`], ['Treningi', tysS(wR.length)], ['Siła', `${wR.filter((g) => g.ik === 'sila').length} razy`], ['W górę', `${tysS(kokSuma(wR, 'up'))} m`], ['Najdłuższy trening', wR.length ? `${hm(Math.max(...wR.map((g) => g.min)))} h` : '-']].map(([n, x]) => `<li><span>${n}</span><b>${x}</b></li>`).join('')}</ul>`)}</div>`;
}

// ----- Siła: mapa mięśni bez wpisywania ciężarów -----
// Serie bierze z treningu zapisanego w Trenerze, a gdy go nie ma, z planu na dzień, w którym zegarek zapisał taki trening.
// Połowa sylwetki; druga połowa to odbicie. Klucz = partia z bazy ćwiczeń, 'x' = ciało bez pomiaru
const CIALO = {
  przod: [['x', 'M100 8c11 0 17 8 17 19 0 12-7 23-17 23zM100 49h9c0 8 2 11 9 14l-18 8z'], ['ba', 'M121 66c14 1 24 9 25 24 0 8-2 13-4 17-5-5-9-14-13-20-4-7-8-13-14-18z'], ['kl', 'M102 70c8-2 14-2 20 3 6 6 8 14 6 21-3 8-14 11-26 8z'], ['br', 'M102 106h13c2 0 3 2 3 4v12h-16zM102 125h16v14h-16zM102 142h16v14h-16zM102 159h15c-1 14-6 24-15 31zM121 104c4-1 7-3 9-6 1 14-2 26-1 38 1 9 2 16 3 23-5 4-8 7-11 12-1-22 1-45 0-67z'], ['bc', 'M142 110c5 7 8 17 8 28 0 7-3 12-7 12-6-5-9-14-9-24 0-8 3-13 8-16zM145 155c6-1 10 4 12 14 2 13 4 25 5 38h-8c-6-14-13-37-9-52z'], ['bi', 'M133 163c4 8 6 16 6 25l-23 8c3-14 9-25 17-33zM102 197l10 1c1 18-1 33-6 47-3-13-4-31-4-48z'], ['ud', 'M115 201l25-9c5 24 3 50-3 72-2 9-5 16-9 20-6 1-11-1-14-7-5-11-5-22-2-34 3-14 4-27 3-42z'], ['x', 'M154 211h9c3 8 4 17 1 25-5 4-10 0-11-7zM114 289c5 3 13 3 18-1 1 6 1 10-1 15-5 3-11 3-16 0-2-5-2-9-1-14z'], ['ly', 'M114 307c5 3 12 3 18 0 5 14 4 32 0 48-2 9-4 17-5 27h-9c0-11-2-20-4-30-3-16-4-31 0-45z'], ['x', 'M117 386h11c1 9 6 15 12 21 1 4-2 6-7 6h-14c-4-8-4-17-2-27z']],
  tyl: [['x', 'M100 8c11 0 17 8 17 19 0 12-7 23-17 23z'], ['ba', 'M124 67c13 1 21 9 22 23 0 8-2 13-4 17-8-6-14-14-22-23 2-6 3-11 4-17z'], ['pl', 'M102 49h7c1 8 4 12 13 16-1 7-3 13-7 19-3 8-7 18-13 27zM118 88c6 7 12 13 17 17-1 12-5 22-10 31-5 8-11 14-23 20v-37c7-9 12-20 16-31z'], ['tr', 'M142 110c6 7 9 17 8 28-1 8-4 12-8 11-5-5-8-13-8-23 0-7 3-12 8-16z'], ['bc', 'M145 153c6-1 10 5 12 16 2 13 4 25 5 38h-8c-6-14-13-37-9-54z'], ['dp', 'M102 160c10-4 18-10 24-18 1 9 3 15 5 21-9 3-19 8-29 18z'], ['po', 'M102 185c9-9 20-15 31-18 7 11 9 24 7 37-9 11-26 14-38 8z'], ['tu', 'M106 217c12 3 24 0 34-8 2 21-1 43-6 61-2 6-4 11-6 15h-13c-3-9-6-18-7-29-2-13-3-26-2-39z'], ['x', 'M154 211h9c3 8 4 17 1 25-5 4-10 0-11-7zM115 289h14l1 11h-15z'], ['ly', 'M114 304h17c6 14 6 30 1 46-2 10-4 20-5 32h-9c0-12-3-22-5-32-3-16-4-32 1-46z'], ['x', 'M117 386h11c1 9 4 15 8 22 0 4-3 5-7 5h-11c-3-8-3-17-1-27z']],
};
const kokStop = (n) => (n >= KOK.prog[2] ? 3 : n >= KOK.prog[1] ? 2 : n >= KOK.prog[0] ? 1 : 0);
const kokCialo = (str, s) => { const h = CIALO[str].map(([k, d]) => `<path d="${d}" class="${k === 'x' ? 'x' : `s${kokStop(s[k] || 0)}`}" ${k === 'x' ? '' : `data-tip="${PART[k]}: ${s[k] || 0} ${naSl(s[k] || 0, 'seria', 'serie', 'serii')}"`}/>`).join(''); return `<figure><svg viewBox="32 0 136 420" role="img" aria-label="Sylwetka, ${str === 'tyl' ? 'tył' : 'przód'}"><g>${h}</g><g transform="matrix(-1 0 0 1 200 0)">${h}</g></svg><figcaption>${str === 'tyl' ? 'Tył' : 'Przód'}</figcaption></figure>`; };
function kokSerie(g) {
  const x = wpisAp(g); if (x && (x.dane.serie || []).some((y) => y.w.length)) { return x.dane.serie.map((y) => [y.cw, y.w.length]); }
  const id = KAL[g.d] && g.d >= PLAN_OD && KAL[g.d].p.find((p) => IKT(p) === g.ik && (T[p].cwl || T[p].r === 'sila')); if (!id) { return null; }
  const t = T[id]; const rundy = (t.et || []).filter((e) => /^Runda/.test(e[0])).length;
  return t.cw ? t.cw.map((c) => [c, serie(c, t.s || 0, t).ile]) : (t.cwl || []).map((c) => [c, rundy || 3]);
}
function kokSila() {
  const od = dd(DZIS, -KOK.dniSily); const s = {}; let znane = 0; let bezCw = 0;
  DANE.GAR.filter((g) => g.d > od && g.d <= DZIS && ['sila', 'serce'].includes(g.ik)).forEach((g) => { const l = kokSerie(g); if (!l) { bezCw += g.ik === 'sila' ? 1 : 0; return; } znane += 1; l.forEach(([c, n]) => { if (CW[c]) { CW[c].part.forEach((p) => { s[p] = (s[p] || 0) + n; }); } }); });
  const part = Object.keys(PART).filter((k) => k !== 'ca').map((k) => [k, s[k] || 0]).sort((a, b) => b[1] - a[1]); const top = part[0][1] ? PART[part[0][0]] : '';
  const tyg = [...Array(KOK.tygSily)].map((_, n) => dd(ponD(DZIS), -7 * (KOK.tygSily - 1 - n))).map((p) => { const g = GDN_od(p).filter((x) => x.ik === 'sila'); return { v: kokSuma(g, 'min'), ile: g.length, ten: p === ponD(DZIS), n: p === ponD(DZIS) ? 'ten' : `${+p.slice(8)}.${p.slice(5, 7)}`, tip: `${zakres(p)}: ${g.length ? `${g.length} ${naSl(g.length, 'trening', 'treningi', 'treningów')}, ${czasS(kokSuma(g, 'min'))}` : 'bez siły'}` }; });
  const l4 = tyg.slice(-5, -1); const srT = kokSuma(l4, 'ile') / l4.length;
  // Najsłabiej ćwiczone partie z jednym prostym ćwiczeniem, najlepiej bez sprzętu
  const malo = [...part].reverse().slice(0, 4).map(([k, n]) => { const l = Object.keys(CW).filter((c) => CW[c].part[0] === k); const c = l.find((x) => /bez sprzętu/.test(CW[x].sp)) || l[0]; return c && `<li data-a="kokcw" data-id="${c}"><span>${PART[k]}<small>${n} ${naSl(n, 'seria', 'serie', 'serii')}</small></span><b>${CW[c].nazwa}</b></li>`; }).filter(Boolean);
  const nd = Object.keys(KAL).sort().find((d) => d >= DZIS && !GDN[d] && KAL[d].p.some((x) => T[x].r === 'sila')); const t = nd && T[KAL[nd].p.find((x) => T[x].r === 'sila')];
  return `${kokGl(`Ostatnie ${KOK.dniSily} dni`, top ? `Najwięcej pracy: ${top.toLowerCase()}.` : 'Mapa wypełni się po treningu z planu.', `Siła średnio ${kokRaz(srT)} w tygodniu.`, [`${znane} ${naSl(znane, 'trening', 'treningi', 'treningów')} na mapie`, bezCw && `${bezCw} bez znanych ćwiczeń`])}
  <div class="kkr f4">${kokK('a', 'Mapa mięśni', `${KOK.dniSily} dni`, `<div class="kkc">${kokCialo('przod', s)}${kokCialo('tyl', s)}<div><div class="leg">${[['0', 'bez serii'], ['1', '1-7 serii'], ['2', '8-15 serii'], ['3', '16 i więcej']].map(([k, n]) => `<span><i class="s${k}"></i>${n}</span>`).join('')}</div><ul>${part.map(([k, n]) => `<li><span>${PART[k]}</span><b>${n}</b></li>`).join('')}</ul></div></div><p class="kkn">Niczego nie wpisujesz: gdy zegarek zapisze siłę, ćwiczenia biorę z planu na ten dzień (od ${dataS(PLAN_OD)}).</p>`)}
  ${kokK('b', 'Siła tydzień po tygodniu', `${KOK.tygSily} tygodni`, kokL(tyg.at(-1).v, 'min w tym tygodniu') + kokSlupki(tyg))}
  ${kokK('c', 'Najmniej ćwiczone', 'propozycja', top ? `<ul class="kkcw">${malo.join('')}</ul>` : '<p class="kkn">Pojawi się razem z mapą mięśni.</p>')}
  ${kokK('d', 'Następna siła', nd ? dataS(nd) : '', t ? `${kokL(t.min, 'min')}<p>${t.n}</p><ul>${(t.cw || []).slice(0, 6).map((x) => `<li><span>${CW[x].nazwa}</span></li>`).join('')}</ul>` : '<p class="kkn">Brak siły w planie na najbliższe tygodnie.</p>')}</div>`;
}

// ----- Ramka, dolny pasek, klawisze -----
const KOK_F = { forma: kokForma, regen: kokRegen, plan: kokPlan, rok: kokRok, sila: kokSila };
function kokLicz(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
  const t0 = performance.now(); const l = [...el.querySelectorAll('[data-licz]')]; const TRWA = 700;
  const krok = (t) => { const u = Math.min(1, (t - t0) / TRWA); const e = 1 - (1 - u) ** 3; l.forEach((x) => { const v = Number(x.dataset.licz) * e; x.textContent = x.dataset.m === '1' ? prz(v) : tysS(v); }); if (u < 1) { requestAnimationFrame(krok); } };
  requestAnimationFrame(krok);
}
function kokRys() {
  let k = $('#kok'); if (!k) { k = document.createElement('div'); k.id = 'kok'; document.body.append(k); }
  policzForme(); k.innerHTML = `<div class="kkt"></div><main>${KOK_F[kokE]()}</main><div class="kkd" role="toolbar" aria-label="Kokpit">${KOK_EK.map(([e, n, ik]) => `<button data-a="kokpit" data-id="${e}" class="${e === kokE ? 'akt' : ''}" aria-pressed="${e === kokE}">${i(ik, 21)}<span>${n}</span></button>`).join('')}<button data-a="kokzam" aria-label="Zamknij kokpit">${i('x', 21)}</button></div><div class="kkh" hidden></div>`;
  k.querySelectorAll('[data-licz]').forEach((x) => { if (x.dataset.m !== '1') { x.textContent = tysS(Number(x.dataset.licz)); } }); sierotki(k.querySelector('main')); kokLicz(k);
}
const kokZam = () => { const k = $('#kok'); if (k) { k.remove(); } kokE = null; };
Object.assign(AK, {
  kokpit: (d) => { kokE = KOK_F[d] ? d : 'forma'; kokRys(); }, kokzam: kokZam,
  kokdzien: (d) => { kokZam(); $('#kal').innerHTML = ''; stos = [['plan']]; if (KOMP()) { rysuj(); AK.dzienk(d); } else { wybr = d; idz('dzien', d); } },
  kokcw: (d) => { kokZam(); $('#kal').innerHTML = ''; stos = [['baza']]; idz('cwicz', d); },
});
document.addEventListener('keydown', (e) => {
  if (!kokE) { return; }
  const n = KOK_EK.findIndex((x) => x[0] === kokE); const na = { ArrowRight: n + 1, ArrowLeft: n - 1 }[e.key] ?? (/^[1-5]$/.test(e.key) ? Number(e.key) - 1 : null);
  if (e.key === 'Escape') { kokZam(); } else if (na !== null) { kokE = KOK_EK[(na + KOK_EK.length) % KOK_EK.length][0]; kokRys(); }
});
function kokTip(e) {
  const h = kokE && $('.kkh'); if (!h) { return; }
  const c = e.target.closest('#kok [data-tip]'); h.hidden = !c; if (!c) { return; }
  h.textContent = c.dataset.tip; const s = h.getBoundingClientRect(); h.style.transform = `translate(${Math.min(innerWidth - s.width - 12, Math.max(12, e.clientX - s.width / 2))}px,${Math.max(12, e.clientY - s.height - 16)}px)`;
}
document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { kokTip(e); } });
document.addEventListener('click', kokTip);
let kokSz = innerWidth; addEventListener('resize', () => { if (kokE && innerWidth !== kokSz) { kokRys(); } kokSz = innerWidth; });
// Wejście: na komputerze przycisk w górnym menu, w telefonie na górze Dziś i Postępów
IK.kok = '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 12l3-3 2.500 2 4.500-4"/>';
const kokRysuj = rysuj; rysuj = function (z) { kokRysuj(z); const n = document.querySelector('#nav nav'); if (KOMP() && n) { n.insertAdjacentHTML('beforeend', `<button data-a="kokpit" data-id="forma">${i('kok')}<span>Kokpit</span></button>`); } };
const kokWej = () => (KOMP() ? '' : `<button class="zm kokw" data-a="kokpit" data-id="forma"><span>Kokpit<small>Forma, regeneracja, plan, rok i siła</small></span>${i('kok', 22)}</button>`);
const kokStPost = E.postepy; E.postepy = () => kokStPost().replace('Postępy</div>', (x) => `${x}${kokWej()}`);
const kokStDzis = E.dzis; E.dzis = () => kokStDzis().replace('<div class="siatka">', (x) => `${kokWej()}${x}`);


// ===== Zawody: oficjalne wyniki i przygotowania przed każdym startem =====
// Wyniki są tylko w bazie (ustawienia 'zawody'), nigdy w plikach strony.
// Przykład: { d: '2026-05-02', n: 'Bieg', t: '20k', km: 21, up: 300, sek: 7200, m: 50, z: 120, fap: 330 }
// m = miejsce, z = liczba na mecie, fap = tempo przeliczone na płaskie w s/km
const ZA = { tyg: 8, odstep: 2, maks: 300, minKmH: 1, maksKmH: 25 };
const zaL = () => [...ust('zawody', { l: [] }).l].sort((a, b) => (a.d < b.d ? 1 : -1));
const zaZap = (l) => zapUst('zawody', { l });
const zaKlucz = (x) => `${x.d}|${x.n}|${x.t || ''}`;
const zaTempo = (s) => naMin(Math.round(s));
// Ilu zawodników z mety zostało za Tobą, w procentach
const zaZa = (x) => (x.m && x.z ? Math.round(((x.z - x.m) / x.z) * 100) : null);

// Przepuszcza tylko sensowne wpisy z pliku albo formularza
function zaPopraw(x) {
  const l = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; }; const o = { d: String(x.d || ''), n: String(x.n || '').trim().slice(0, 80), t: String(x.t || '').trim().slice(0, 40), km: l(x.km), up: l(x.up), sek: l(x.sek), m: l(x.m), z: l(x.z), fap: l(x.fap) };
  const v = o.sek ? o.km / (o.sek / 3600) : 0; const dobre = /^\d{4}-\d{2}-\d{2}$/.test(o.d) && !Number.isNaN(Date.parse(o.d)) && o.d <= DZIS && o.n && v >= ZA.minKmH && v <= ZA.maksKmH && (!o.z || o.m <= o.z);
  return dobre ? o : null;
}

// Trening z zegarka z dnia zawodów; biegi nocne mają w zegarku czasem datę o dzień inną
const zaZeg = (x) => BG.filter((b) => Math.abs((Date.parse(b.d) - Date.parse(x.d)) / DOBA) < ZA.odstep && b.km >= x.km * 0.6).sort((a, b) => b.km - a.km)[0];
function zaPrzed(x) {
  const z = zaZeg(x); const dz = z && z.d < x.d ? z.d : x.d; const od = dd(dz, -7 * ZA.tyg); const l = BG.filter((b) => b.d >= od && b.d < dz); if (!l.length) { return null; }
  const f = PRG[dd(dz, -1)]; const pelna = f && DANE.GAR[0].d <= dd(dz, -42);
  return { km: kokSuma(l, 'km') / ZA.tyg, up: kokSuma(l, 'up') / ZA.tyg, naj: Math.max(...l.map((b) => b.km)), kon: pelna ? Math.round(f.kondycja) : null, sw: pelna ? Math.round(f.swiezosc) : null, hr: z && z.hr };
}

// Ta sama trasa w różnych latach
function zaPary(l) {
  const g = {}; l.forEach((x) => { const k = `${x.n}|${x.t}|${x.km}`; (g[k] = g[k] || []).push(x); });
  return Object.values(g).filter((q) => q.length > 1).map((q) => {
    const [a, b] = q; const r = b.sek - a.sek; const pa = zaPrzed(a); const pb = zaPrzed(b); const w = (n, x, y) => `<tr><td>${n}</td><td>${x}</td><td>${y}</td></tr>`;
    return `<div class="ka"><h3>Ta sama trasa, ${b.d.slice(0, 4)} i ${a.d.slice(0, 4)}</h3><p style="margin-bottom:10px"><b>${esc(a.n)}${a.t ? `, ${esc(a.t)}` : ''}.</b> ${Math.abs(r) < 60 ? 'Czas prawie taki sam.' : `W ${a.d.slice(0, 4)} roku ${r > 0 ? 'szybciej' : 'wolniej'} o ${zegarS(Math.abs(r))}.`}</p>
    <table class="ant zat"><tr><th></th><th>${b.d.slice(0, 4)}</th><th>${a.d.slice(0, 4)}</th></tr>${w('Czas', zegarS(b.sek), zegarS(a.sek))}${a.z && b.z ? w('Miejsce', `${b.m} z ${b.z}`, `${a.m} z ${a.z}`) : ''}${pa && pb ? w('Bieg w tygodniu przed startem', `${Math.round(pb.km)} km`, `${Math.round(pa.km)} km`) + w('W górę w tygodniu', `${tysS(pb.up)} m`, `${tysS(pa.up)} m`) + w('Najdłuższy bieg przed', `${Math.round(pb.naj)} km`, `${Math.round(pa.naj)} km`) : ''}</table></div>`;
  }).join('');
}
function zaKarta(x, k) {
  const p = zaPrzed(x); const za2 = zaZa(x); const poz = [['Czas', zegarS(x.sek)], ['Tempo', `${zaTempo(x.sek / x.km)} /km`], x.fap && ['Tempo po płaskim', `${zaTempo(x.fap)} /km`], x.z && ['Miejsce', `${x.m} z ${x.z}`]].filter(Boolean);
  return `<div class="ka zaw"><div class="w mz" style="align-items:flex-start"><div><b style="font-size:19px">${esc(x.n)}</b><p class="m">${x.t ? `${esc(x.t)}, ` : ''}${dataS(x.d)} ${x.d.slice(0, 4)}</p></div><button data-a="zausun" data-id="${k}" aria-label="Usuń wynik" style="padding:6px">${i('x', 18)}</button></div>
  <p style="margin:6px 0 10px">${km2(x.km)} km${x.up ? `, ${tysS(x.up)} m w górę` : ''}</p><div class="anl">${poz.map(([a, b]) => `<div><small>${a}</small><b class="dl" style="font-size:24px">${b}</b></div>`).join('')}</div>
  ${za2 !== null ? `<div class="zas" role="img" aria-label="Za Tobą ${za2}% stawki"><i style="width:${za2}%"></i></div><p class="m">Za Tobą na mecie: ${za2}% zawodników</p>` : ''}
  ${p ? `<p style="margin-top:10px"><b>${ZA.tyg} tygodni przed startem:</b> średnio ${Math.round(p.km)} km biegu i ${tysS(p.up)} m w górę tygodniowo, najdłuższy bieg ${Math.round(p.naj)} km.${p.kon !== null ? ` Kondycja ${p.kon}, świeżość ${zPlusem(p.sw)}.` : ''}${p.hr ? ` Średnie tętno na zawodach ${p.hr}.` : ''}</p>` : ''}</div>`;
}
E.zawody = () => {
  const l = zaL(); const dod = `<button class="ko" data-a="zadodaj" aria-label="Dodaj wynik">${i('plus')}</button>`; const plik = (n) => `<label class="zm" style="cursor:pointer"><span>${n}<small>Plik „Trener - zawody.json” z folderu trener-personalny</small></span>${i('dal', 20)}<input type="file" accept=".json,application/json" data-zaplik hidden></label>`;
  if (!l.length) { return `<div class="s">${gora('Zawody', dod)}<p style="margin:0 4px 14px">Tu zbiorą się oficjalne wyniki: czas, miejsce i to, jak trenowałeś przed startem.</p>${plik('Wczytaj wyniki z pliku')}<button class="zm" data-a="zadodaj"><span>Dodaj wynik ręcznie</span>${i('plus', 20)}</button></div>`; }
  const naj = l.filter((x) => x.z).sort((a, b) => zaZa(b) - zaZa(a))[0]; const kaf = [['Starty', l.length, ''], ['Dystans', tysS(kokSuma(l, 'km')), 'km'], ['W górę', tysS(kokSuma(l, 'up')), 'm'], ['Na trasie', tysS(kokSuma(l, 'sek') / 3600), 'h']];
  return `<div class="s">${gora('Zawody', dod)}<div class="ka"><div class="anl">${kaf.map(([a, b, c]) => `<div><small>${a}</small><b class="dl">${b}</b> <small>${c}</small></div>`).join('')}</div>${naj ? `<p style="margin-top:12px">Najwyżej w stawce: <b>${esc(naj.n)}</b>, ${naj.d.slice(0, 4)}. Na mecie było za Tobą ${zaZa(naj)}% zawodników.</p>` : ''}</div>${zaPary(l)}${l.map(zaKarta).join('')}${plik('Wczytaj więcej wyników')}<p class="m" style="margin:10px 4px">Wyniki z Rate My Trail i SportApp. Przygotowania liczę z Twoich treningów w Garminie, a kondycję od początku 2026 roku.</p></div>`;
};
ZAKL.zawody = 'post';

// Dokłada wyniki; ten sam start wczytany drugi raz nie robi kopii
function zaDodaj(nowe) { const m = new Map(zaL().map((x) => [zaKlucz(x), x])); const bylo = m.size; nowe.forEach((x) => m.set(zaKlucz(x), x)); zaZap([...m.values()].slice(0, ZA.maks)); return m.size - bylo; }
document.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-zaplik]') || !e.target.files[0]) { return; }
  try {
    const p = JSON.parse(await e.target.files[0].text()); if (p.program !== 'Trener zawody' || !Array.isArray(p.l)) { throw new Error('zły plik'); }
    const d = p.l.map(zaPopraw).filter(Boolean); const n = zaDodaj(d); rysuj(true); komunikat(n ? `Dodane wyniki: ${n}` : 'Te wyniki już tu są');
  } catch { komunikat('To nie jest plik z wynikami zawodów'); }
});
FORMY.zawody = (f) => {
  const c = String(f.get('c') || '').split(':').map(Number); const sek = c.length === 3 && c.every((v) => v >= 0) ? c[0] * 3600 + c[1] * 60 + c[2] : 0;
  const x = zaPopraw({ d: f.get('d'), n: f.get('n'), t: f.get('t'), km: liczbaP(f.get('km')), up: liczbaP(f.get('up')), sek, m: liczbaP(f.get('m')), z: liczbaP(f.get('z')) }); if (!x) { komunikat('Sprawdź datę, dystans, czas i miejsce'); return false; }
  zaDodaj([x]); komunikat('Zapisane'); return true;
};
Object.assign(AK, {
  zawody: () => { if (kokE) { kokZam(); } if ($('#kal')) { $('#kal').innerHTML = ''; } idz('zawody'); },
  zadodaj: () => arkusz(`<form data-f="zawody"><div class="h" style="font-size:26px;margin:0 4px 16px">Wynik zawodów</div>${poleJ('Nazwa zawodów', 'n', 'text', '', 'maxlength="80" required')}${poleJ('Trasa, np. 50k', 't', 'text', '', 'maxlength="40"')}${poleJ('Data', 'd', 'date', '', `max="${DZIS}" required`)}${poleJ('Dystans w km', 'km', 'text', '', 'inputmode="decimal" required')}${poleJ('Metry w górę', 'up', 'text', '', 'inputmode="numeric"')}${poleJ('Czas, np. 4:12:30', 'c', 'text', '', 'pattern="[0-9]{1,2}:[0-5][0-9]:[0-5][0-9]" required')}${poleJ('Miejsce', 'm', 'text', '', 'inputmode="numeric"')}${poleJ('Ilu na mecie', 'z', 'text', '', 'inputmode="numeric"')}<button class="cz kol">Zapisz</button></form>`),
  zausun: (d) => { const x = zaL()[Number(d)]; if (x) { arkusz(`<div class="h" style="font-size:26px;margin:0 4px 10px">Usunąć wynik?</div><p class="m" style="margin:0 4px 16px">${esc(x.n)}, ${dataK(x.d)}</p><button class="cz kol" data-a="zausunt" data-id="${d}">Usuń</button><button class="cz" style="margin-top:8px;background:var(--ink);box-shadow:none" data-a="zamark">Zostaw</button>`); } },
  zausunt: (d) => { const l = zaL(); l.splice(Number(d), 1); zaZap(l); zamA(); rysuj(true); komunikat('Usunięte'); },
});
// Wejście w Postępach i w Kokpicie na ekranie Rok
const zaStPost = E.postepy; E.postepy = () => zaStPost().replace('Postępy</div>', (x) => { const n = zaL().length; return `${x}<button class="zm zawej" data-a="zawody"><span>Zawody<small>${n ? `${n} ${naSl(n, 'start', 'starty', 'startów')}, czasy i miejsca` : 'Wczytaj swoje wyniki'}</small></span>${i('dal', 20)}</button>`; });
KOK_F.rok = () => { const n = zaL().length; return kokRok().replace(/<\/ul><\/section><\/div>$/, `</ul><button class="kkza" data-a="zawody"><span>Zawody${n ? `<small>${n} ${naSl(n, 'start', 'starty', 'startów')}</small>` : ''}</span>${i('dal', 18)}</button></section></div>`); };

// ===== Na dworze: pogoda, inwersja, góry, kamery, inspiracje i mapa (przeniesione ze SportApp) =====
// Logika i treści są w osobnym pliku teren.js, wczytywanym przy pierwszym wejściu na taki ekran:
//   ekran -> zTeren() -> teren.js (raz) -> prognozy w tle -> wstaw() wypełnia puste karty
IK.teren = '<circle cx="8" cy="8" r="3.500"/><path d="M8 1.500v1M1.500 8h1M3.400 3.400l.7.7M12.600 3.400l-.7.7M2.500 20.500l7-9 4 5 2.500-3 5.500 7z"/>';
IK.kam = '<rect x="2.500" y="6.500" width="13" height="11" rx="2.500"/><path d="m15.500 11 6-3.500v9l-6-3.500"/>';
IK.mapa = '<path d="m3 6 6-2.500 6 2.500 6-2.500V18l-6 2.500L9 18l-6 2.500zM9 3.500V18M15 6v14.500"/>';
IK.trasa = '<circle cx="6" cy="5" r="2.500"/><circle cx="18" cy="19" r="2.500"/><path d="M8.500 5H15a3.500 3.500 0 0 1 0 7H9a3.500 3.500 0 0 0 0 7h6.500"/>';
IK.odsw = '<path d="M20 12a8 8 0 1 1-2.300-5.700M20 3.500V8h-4.500"/>'; IK.cel = '<path d="M5 21V4M5 4.500h12l-2.500 4 2.500 4H5"/>';
const TE_WAZNE_MS = 30 * 6e4;    // tyle prognoza w pamięci uchodzi za świeżą
const TE_KAMERY_MS = 5 * 6e4;
const TE_WIECZOR = 17; const TE_CIEMNO = [17, 7]; const TE_GODZ = 36e5;
const TE_WERSJA = (document.querySelector('[data-w]') || { dataset: {} }).dataset.w || '0';
const TE_ZRODLA = [['Prognoza IMGW', 'https://meteo.imgw.pl/dyn'], ['Ostrzeżenia IMGW', 'https://meteo.imgw.pl/dyn/#osmet=true'], ['meteo.pl (ICM)', 'https://www.meteo.pl/'], ['Windy', 'https://www.windy.com/49.573/19.529?49.4,19.5,9'], ['Lawiny TOPR', 'https://lawiny.topr.pl/'], ['GOPR', 'https://www.gopr.pl/']];
const te = { p: null, gory: null, tydz: null, dzis: null, pokazane: new Set(), kat: 'wszystkie', reg: null, miejsce: null, rodzaj: 'bieg', q: '', hity: [], rada: null, dz: null };

const teSkrypt = (n) => new Promise((ok, zle) => { const s = document.createElement('script'); s.src = `${n}?w=${TE_WERSJA}`; s.onload = ok; s.onerror = () => { s.remove(); zle(new Error(n)); }; document.body.append(s); });
const teWez = () => { te.p = te.p || teSkrypt('teren.js').catch((e) => { te.p = null; throw e; }); return te.p; };
const teJest = () => typeof TEREN !== 'undefined';
const teEkran = () => stos[stos.length - 1][0];
const wstaw = (id, h) => { const x = document.getElementById(id); if (x) { x.innerHTML = h; sierotki(x); } };
const teBlad = '<p class="m">Nie udało się pobrać prognozy. Pociągnij ekran w dół albo spróbuj za chwilę.</p>';
const teCzek = (t) => `<p class="m">${t}</p>`;
// Ekran, który potrzebuje paczki: najpierw napis, po wczytaniu rysuje się jeszcze raz
const zTeren = (tyt, f) => (...a) => {
  if (teJest()) { return f(...a); }
  const e = teEkran(); teWez().then(() => { if (teEkran() === e) { rysuj(true); } }).catch(() => wstaw('te-start', 'Brak internetu. Ten ekran wczyta się po połączeniu z siecią.'));
  return `<div class="s">${gora(tyt)}<p class="m" id="te-start" role="status" style="margin:0 4px">Wczytuję</p></div>`;
};
// Wynik w pamięci przez pół godziny, żeby powrót na ekran nie pytał serwera od nowa
const tePam = (k, f) => { const s = te[k]; if (s && Date.now() - s.kiedy < TE_WAZNE_MS) { return s.w; } const w = f().then((x) => { if (!x) { te[k] = null; } return x; }).catch(() => { te[k] = null; return null; }); te[k] = { kiedy: Date.now(), w }; return w; };
const teGodz = (ms) => TEREN.clock(ms); const teDzien = (ms) => TEREN.dayLabel(ms); const PLD = 12 * TE_GODZ;
const teOd = (t) => t.replace('start spod domu', 'start w Myszkowie').replace(/ od domu/g, ' od Myszkowa').replace(/ - /g, ', ');
const teLacz = (l) => esc(teOd(l.join(', '))); const teKm = (x) => `${prz(Math.round(x * 10) / 10)} km`;
const teLink = (u, t) => `<a class="telk" href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const teZr = () => `<div class="h h2">Sprawdź u źródła</div><div class="telks">${TE_ZRODLA.map(([t, u]) => teLink(u, t)).join('')}</div>`;
const teWiersz = (x, nad, pod) => `<button class="pdz" data-a="trasa" data-id="${x.id}"><span><small class="m">${nad}</small><b>${esc(x.title)}</b><small class="m">${pod}</small></span>${i('dal', 20)}</button>`;

// ----- Ekran główny -----
E.teren = zTeren('Na dworze', () => {
  setTimeout(teLaduj, 0);
  return `<div class="s szer">${gora('Na dworze')}
  <div class="kafy k4 tek">${kaf('idzt', 'kamery', 'Kamery', `${TEREN.CAMERAS.length} na żywo`, 'kam')}${kaf('idzt', 'gory', 'Góry na 7 dni', `${TEREN.PEAKS.length} szczytów`, 'gory')}${kaf('idzt', 'inspir', 'Inspiracje', `${TEREN.POM.length} pomysłów`, 'trasa')}${kaf('idzt', 'mapa', 'Odkrywaj', 'Mapa ze szlakami', 'mapa')}</div>
  <form class="szuk tes" data-tef="1">${i('szuk')}<input id="te-q" type="search" placeholder="Pogoda, np. Szczyrk" aria-label="Pogoda w miejscowości" value="${esc(te.q)}" autocomplete="off" enterkeyhint="search"><button data-a="tepog">Sprawdź</button></form>
  <div class="tesi"><div><div class="ka"><h3>Inwersja, czy warto?</h3><div id="te-inw">${teCzek('Sprawdzam 5 modeli pogody')}</div></div>
  <div class="ka"><h3><span id="te-dzt">Dobra pogoda na</span><button data-a="teinne">Inne</button></h3><div id="te-dzis">${teCzek('Sprawdzam pogodę w miejscach startu')}</div></div></div>
  <div><div class="ka"><h3>Góry, najbliższe 4 dni<button data-a="idzt" data-id="gory">7 dni</button></h3><div id="te-gory">${teCzek('Sprawdzam Beskidy i Tatry')}</div></div></div>
  <div><div class="ka"><h3>Pomysły na najbliższy czas</h3>${TEREN.seasonPicks(TEREN.POM.filter((x) => x.km)).map((p) => teWiersz(p.idea, esc(teOd(p.label)), teLacz(p.reasons))).join('')}${TEREN.PLANY.filter((p) => TEREN.daysUntil(p.d) > 0).map((p) => `<div class="pdz"><span><small class="m">Za ${TEREN.daysUntil(p.d)} dni</small><b>${esc(p.t)}</b><small class="m">${esc(p.o)} ${esc(p.k[0].toUpperCase() + p.k.slice(1))}.</small></span></div>`).join('')}</div></div></div>${teZr()}</div>`;
});
function teLaduj() {
  tePam('gory', () => TEREN.loadMountainOutlook()).then((o) => { wstaw('te-inw', o ? teInw(o) : teBlad); wstaw('te-gory', o ? o.days.map(teGoraDz).join('') : teBlad); });
  teDzis();
}
function teInw(o) {
  const v = o.verdict; const s = v.summit; const l = []; const st = (x) => `${prz(x)}°`;
  const kiedy = s && v.from ? `${teDzien(v.from)} ${teGodz(v.from)}-${teGodz(v.to)}, ${s.name}` : '';
  const tyt = v.worth && kiedy ? `Warto: ${kiedy}` : kiedy ? `Może: ${kiedy}` : 'W najbliższych 4 dniach nie warto';
  const rada = !v.worth || !s ? '' : /tatry/i.test(s.region) ? 'W Tatrach od 1 marca do 30 listopada na szlak wchodzisz dopiero od świtu.' : `Bądź na szczycie przed ${teGodz(v.from)}. Wieczorem sprawdź jeszcze prognozę IMGW.`;
  if (o.observed) { const q = o.observed; l.push(`<b>Teraz, pomiar IMGW z ${esc(q.time)}:</b> Zakopane ${st(q.zakopaneC)}, Kasprowy ${st(q.kasprowyC)}. ${q.inversion ? 'Jest inwersja, na górze cieplej niż w dolinie.' : q.stable ? 'Blisko inwersji.' : 'Bez inwersji.'}`); }
  o.inversionDays.forEach((d) => l.push(`<b>${teDzien(d.date + PLD)}:</b> inwersja ${esc(d.when)}, ${esc(d.regions.join(', '))}, wyżej do ${prz(d.maxC)}° cieplej.`));
  o.alerts.slice(0, 4).forEach((a) => l.push(`<b>${teDzien(a.from)} ${teGodz(a.from)}-${teGodz(a.to + TE_GODZ)}:</b> ${esc(a.summit.name)} nad chmurami${a.cloudTopM ? `, chmury do ok. ${a.cloudTopM} m` : ''}.`));
  return `<b class="tet">${esc(tyt)}</b><p class="m">${teLacz(v.reasons)}.</p>${rada ? `<p>${rada}</p>` : ''}${l.map((x) => `<p class="tep">${x}</p>`).join('')}${s && s.ideaId && kiedy ? `<button class="zm" style="margin-top:12px" data-a="trasa" data-id="${s.ideaId}"><span>Zobacz trasę na ${esc(s.name)}</span>${i('dal', 20)}</button>` : ''}`;
}
function teGoraDz(d) {
  const [a, b] = d.ranking; if (!a) { return ''; }
  const sr = `<span><small class="m">${teDzien(d.date + PLD)}</small><b>${d.good ? `${esc(a.summit.name)}, ${a.summit.heightM} m` : 'W górach słabo'}</b><small class="m">${d.good ? '' : `Najlepiej wypada ${esc(a.summit.name)}: `}${teLacz(d.good ? a.reasons : a.reasons.slice(0, 3))}.${d.good && b ? ` Druga opcja: ${esc(b.summit.name)}.` : ''}</small></span>`;
  return a.summit.ideaId && d.good ? `<button class="pdz" data-a="trasa" data-id="${a.summit.ideaId}">${sr}${i('dal', 20)}</button>` : `<div class="pdz">${sr}</div>`;
}
// Do 17:00 patrzymy na resztę dnia, później na jutro od 8 do 18
function teOkno() {
  const n = new Date(); const o = new Date(n); const jutro = n.getHours() >= TE_WIECZOR; if (jutro) { o.setDate(o.getDate() + 1); o.setHours(8, 0, 0, 0); }
  const k = new Date(o); k.setHours(jutro ? 18 : 20, 0, 0, 0); return { od: o.getTime(), do: Math.max(k.getTime(), o.getTime() + 3 * TE_GODZ), jutro };
}
async function teDzis() {
  const w = teOkno(); const l = TEREN.POM.filter((x) => x.quickTrip); wstaw('te-dzt', `${w.jutro ? 'Jutro' : 'Dziś'} dobra pogoda na`);
  const p = await tePam('dzis', async () => { const x = await TEREN.loadOutlooks(l.map((q) => q.start), w.od, w.do); return x.some(Boolean) ? x : null; });
  if (!p) { wstaw('te-dzis', teBlad); return; }

  let wy = TEREN.pickForDay(l, p, {}, te.pokazane); if (!wy.length && te.pokazane.size) { te.pokazane.clear(); wy = TEREN.pickForDay(l, p, {}, te.pokazane); }
  wy.forEach((x) => te.pokazane.add(x.idea.id));
  wstaw('te-dzis', wy.length ? wy.map((x) => teWiersz(x.idea, `${esc(x.label || x.idea.categoryTitle)}, ${teKm(x.idea.km)}`, `${teLacz(x.reasons)}.`)).join('') : '<p>W okolicy pada albo mocno wieje. Lepszy będzie trening pod dachem.</p><button class="cz kol" style="margin-top:12px" data-a="idz" data-id="wybor">Wybierz trening</button>');
}
AK.teren = () => idz('teren'); AK.idzt = (d) => idz(d); AK.teinne = () => { teDzis(); };

// ----- Pogoda w wybranym miejscu -----
const TE_KOL = { warto: 'ok', 'raczej-tak': 'ok', slabo: 'swi', 'nie-warto': 'zly' };
E.pogodam = zTeren('Pogoda', () => {
  const m = te.miejsce; const a = te.rada;
  const srodek = te.hity.length ? `<div class="ka"><h3>Wybierz miejsce</h3>${te.hity.map((h, n) => `<button class="pdz" data-a="tehit" data-id="${n}"><span><b>${esc(h.name)}</b><small class="m">${esc(h.region)}, ${Math.round(h.elevation)} m</small></span>${i('dal', 20)}</button>`).join('')}</div>` : a === 'czekaj' ? '<p class="m" role="status" style="margin:16px 4px">Sprawdzam 5 modeli pogody</p>' : a === 'brak' ? '<p role="status" style="margin:16px 4px">Nie mam takiego miejsca albo prognozy. Sprawdź pisownię i spróbuj jeszcze raz.</p>' : a ? `<div class="ka"><h3>${esc(m.name)}</h3><b class="tet">${esc(teOd(a.summary))}</b><p class="m">${m.region ? `${esc(m.region)}, ` : ''}${Math.round(m.elevation)} m n.p.m.</p></div>${a.days.map(teRadaDz).join('')}<div class="telks">${teLink(`https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lon}`, 'Nawiguj')}</div>${teZr()}` : '';
  return `<div class="s">${gora('Pogoda')}<form class="szuk tes" data-tef="1">${i('szuk')}<input id="te-q" type="search" placeholder="Pogoda, np. Szczyrk" aria-label="Miejscowość" value="${esc(te.q)}" autocomplete="off" enterkeyhint="search"><button data-a="tepog">Sprawdź</button></form>
  <div class="seg" style="margin:12px 0">${[['bieg', 'Bieg'], ['rower', 'Rower'], ['gory', 'Góry']].map(([k, n]) => `<button class="${te.rodzaj === k ? 'akt' : ''}" data-a="terodz" data-id="${k}" aria-pressed="${te.rodzaj === k}">${n}</button>`).join('')}</div>${srodek}</div>`;
});
// Gdy większość modeli widzi opad w najlepszych godzinach, dzień nie dostaje oceny „Warto”
const teMokro = (d) => { const q = /^(\d+) z (\d+) modeli/.exec(d.reasons[0]); return !!q && q[1] * 2 < Number(q[2]); };
const tePopraw = (a) => { a.days.forEach((d) => { if (teMokro(d) && /^(warto|raczej-tak)$/.test(d.verdict)) { d.verdict = 'slabo'; } }); return a; };
const teRadaDz = (d) => `<div class="ka"><h3>${esc(TEREN.dayLabelShort(d.date))}<span class="ted ${TE_KOL[d.verdict] || ''}">${TEREN.VERDICT_LABELS[d.verdict]}</span></h3><b class="tet">Najlepiej ${teGodz(d.best.from)}-${teGodz(d.best.to)}</b><p>${teLacz(d.reasons)}.</p>${d.ridge ? `<p class="tep"><b>Na ok. 1500 m:</b> ${prz(d.ridge.tempC)}°, wiatr ${d.ridge.windKmh} km/h.</p>` : ''}${d.seaOfClouds ? `<p class="tep"><b>Morze chmur:</b> ${esc(teOd(d.seaOfClouds))}</p>` : ''}${d.risks.map((r) => `<p class="tep"><b>Uwaga:</b> ${esc(teOd(r))}</p>`).join('')}<p class="m tep">${esc(teOd(d.agreement))}</p></div>`;
const tePokaz = () => { if (teEkran() === 'pogodam') { rysuj(true); } };
async function teRadz(m) {
  te.miejsce = m; te.hity = []; te.rada = 'czekaj'; tePokaz(); const r = te.rodzaj;
  const a = await TEREN.adviseForPlace(m, r).catch(() => null); if (te.miejsce !== m || te.rodzaj !== r) { return; }
  te.rada = a && a.days.length ? tePopraw(a) : 'brak'; tePokaz();
}
AK.tepog = async () => {
  const q = ($('#te-q') || { value: '' }).value.trim(); if (!q) { return; }
  te.q = q; te.hity = []; te.miejsce = null; te.rada = 'czekaj'; document.activeElement.blur(); if (teEkran() !== 'pogodam') { idz('pogodam'); } else { rysuj(true); }
  const l = await TEREN.searchPlaces(q).catch(() => []); if (te.q !== q) { return; }
  if (!l.length) { te.rada = 'brak'; tePokaz(); return; }
  if (l.length === 1 || l[0].name.toLowerCase() === q.toLowerCase()) { teRadz(l[0]); return; }
  te.rada = null; te.hity = l; tePokaz();
};
AK.tehit = (n) => teRadz(te.hity[n]); AK.terodz = (d) => { te.rodzaj = d; if (te.miejsce) { teRadz(te.miejsce); } else { rysuj(true); } };
document.addEventListener('submit', (e) => { if (e.target.dataset.tef) { e.preventDefault(); } });

// ----- Góry na 7 dni -----
const TE_OC = { super: 'Bardzo dobre warunki', good: 'Dobre warunki', fair: 'Średnio', poor: 'Słabo' };
const teMorze = (d) => (d.sea === 'none' || !d.seaFrom ? '' : `<p class="tep"><b>Morze chmur ${d.sea === 'likely' ? 'prawdopodobne' : 'możliwe'}:</b> ${teGodz(d.seaFrom)}-${teGodz(d.seaTo)}, ${esc(d.seaVotes || '')}${d.cloudTopM ? `, chmury do ok. ${d.cloudTopM} m` : ''}.</p>`);
const teDzPel = (ms) => `${teDzien(ms + PLD)}, ${new Date(ms + PLD).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}`;
E.gory = zTeren('Góry na 7 dni', () => {
  tePam('tydz', () => TEREN.loadMountainWeek()).then((w) => { te.w = w; wstaw('te-tydz', w ? teTydz(w) : `<div class="ka">${teBlad}</div>`); });
  return `<div class="s">${gora('Góry na 7 dni')}<div id="te-tydz"><p class="m" role="status" style="margin:0 4px">Sprawdzam Tatry, Beskidy i Karkonosze</p></div>${teZr()}</div>`;
});
function teTydz(w) {
  const m = w.grid.flat().filter((d) => d && d.sea !== 'none' && d.seaFrom).sort((a, b) => a.seaFrom - b.seaFrom);
  const skr = (x) => new Date(x + PLD).toLocaleDateString('pl-PL', { weekday: 'short' }).replace('.', '');
  return `<div class="ka"><h3>Najlepsze wyjścia</h3>${w.best.length ? w.best.map((d) => `<div class="pdz"><span><small class="m">${teDzPel(d.date)}</small><b>${esc(d.peak.name)}, ${d.peak.heightM} m</b><small class="m">${TE_OC[d.rating]}: ${teLacz(d.reasons)}.</small></span></div>`).join('') : '<p>W tym tygodniu słabo na każdym szczycie. Lepiej wybrać Jurę.</p>'}</div>
  <div class="ka"><h3>Szczyty dzień po dniu</h3><div class="teg"><span></span>${w.days.map((d) => `<small>${skr(d)}<br>${new Date(d + PLD).getDate()}</small>`).join('')}${TEREN.PEAKS.map((p, a) => `<b>${esc(p.name)}</b>${w.grid[a].map((d, b) => (d ? `<button class="o-${d.rating}" data-a="tegd" data-id="${a}-${b}" aria-label="${esc(p.name)}, ${teDzPel(d.date)}, ${TE_OC[d.rating]}">${d.tempMaxC}°${d.sea !== 'none' ? '<i></i>' : ''}</button>` : '<span class="m">-</span>')).join('')}`).join('')}</div>
  <div class="leg teleg"><span><i class="o-super"></i>bardzo dobrze</span><span><i class="o-good"></i>dobrze</span><span><i class="o-fair"></i>średnio</span><span><i class="o-poor"></i>słabo</span><span><i class="mch"></i>morze chmur</span></div><p class="m tep">Dotknij dnia, żeby zobaczyć powody. Od czwartego dnia prognoza jest orientacyjna.</p></div>
  <div class="ka"><h3>Morze chmur</h3>${m.length ? m.slice(0, 8).map((d) => `<p class="tep"><b>${teDzPel(d.date)}:</b> ${esc(d.peak.name)} ${teGodz(d.seaFrom)}-${teGodz(d.seaTo)}, ${d.sea === 'likely' ? 'prawdopodobne' : 'możliwe'}, ${esc(d.seaVotes || '')}.</p>`).join('') : '<p>Modele nie widzą go w tym tygodniu pod żadnym z tych szczytów.</p>'}</div>`;
}
AK.tegd = (x) => {
  const [a, b] = x.split('-'); const d = te.w.grid[a][b]; const p = d.peak; const kam = TEREN.CAMERAS.some((c) => c.peak === p.name);
  arkusz(`<div class="h" style="font-size:28px;margin:0 4px 4px">${esc(p.name)}, ${p.heightM} m</div><p class="m" style="margin:0 4px 12px">${teDzPel(d.date)}, ${esc(p.region)}</p><div style="margin:0 4px 16px"><b class="tet">${TE_OC[d.rating]}</b><p>${teLacz(d.reasons)}.</p>${teMorze(d)}${TEREN.warnings(p).map((q) => `<p class="tep">${esc(q)}</p>`).join('')}</div>${kam ? `<button class="zm" style="margin-bottom:10px" data-a="tekam" data-id="${esc(p.region === 'Tatry' ? 'Tatry' : p.region)}"><span>Kamery w pobliżu</span>${i('dal', 20)}</button>` : ''}<div class="telks">${teLink(`https://www.google.com/maps/dir/?api=1&destination=${p.point[1]},${p.point[0]}`, 'Nawiguj')}</div>`);
};
AK.tekam = (r) => { $('#ark').innerHTML = ''; te.reg = r; idz('kamery'); };

// ----- Kamery: jeden region naraz, żeby telefon nie ciągnął 60 zdjęć -----
let teKamT = null;
const teCiemno = () => { const h = new Date().getHours(); return h >= TE_CIEMNO[0] || h < TE_CIEMNO[1]; };
E.kamery = zTeren('Kamery', () => {
  const T2 = TEREN; const reg = T2.REGIONS.filter((r) => T2.CAMERAS.some((c) => c.region === r.name)); if (!reg.some((r) => r.name === te.reg)) { te.reg = reg[0].name; }
  const l = T2.CAMERAS.map((c, n) => ({ c, n })).filter((x) => x.c.region === te.reg); const t = Date.now(); const ciemno = teCiemno();
  clearInterval(teKamT); teKamT = setInterval(() => { if (teEkran() !== 'kamery') { clearInterval(teKamT); return; } if (document.visibilityState === 'visible') { rysuj(true); } }, TE_KAMERY_MS);
  const miejsca2 = [...new Set(l.map((x) => x.c.peak))];
  return `<div class="s szer">${gora('Kamery')}${chip(reg.map((r) => [r.name, r.label]), te.reg, 'tereg')}<p class="m" style="margin:12px 4px 0">Zdjęcia z ${teGodz(t)}, odświeżają się co 5 minut. Dotknij, żeby otworzyć obraz na żywo.</p>${miejsca2.map((m) => `<div class="h h2">${esc(m)}</div><div class="siat">${l.filter((x) => x.c.peak === m).map(({ c }) => { const dz = T2.daylightUrl(c); const zd = ciemno && dz; return `<a class="kam" href="${esc(T2.pageUrl(c))}" target="_blank" rel="noopener"><img src="${esc(zd ? dz : T2.imageUrl(c, t))}" alt="" loading="lazy" ${dz && !zd ? `data-zap="${esc(dz)}"` : ''}><span>${esc(c.title.replace(/ - /g, ', '))}${zd ? '<small class="m">ostatnie zdjęcie za dnia</small>' : ''}</span></a>`; }).join('')}</div>`).join('')}<p class="m" style="margin:14px 4px 0;font-size:14px">Obrazy: webcamera.pl, Windy, Dreamlink, Szpindlerowy Młyn. Część kamer na stokach działa tylko w sezonie.</p></div>`;
});
AK.tereg = (d) => { te.reg = d; rysuj(); };
// Kamera nie odpowiada: najpierw ostatnie zdjęcie za dnia, a gdy go nie ma, sam napis
document.addEventListener('error', (e) => { const o = e.target; if (!o.matches || !o.matches('.kam img,.tef img')) { return; } if (o.dataset.zap) { o.src = o.dataset.zap; delete o.dataset.zap; return; } o.closest('.kam') ? o.replaceWith(Object.assign(document.createElement('em'), { textContent: 'Kamera teraz nie odpowiada' })) : o.remove(); }, true);

// ----- Inspiracje -----
const teRodz = { trail: 'bieg w terenie', bieg: 'bieg', szosa: 'rower szosowy', gravel: 'gravel', pieszo: 'pieszo' };
const teKszt = (x) => (x.ksz ? `<svg class="teks" viewBox="-4 -4 108 68" aria-hidden="true"><path d="${x.ksz}"/></svg>` : `<span class="teks">${i('trasa', 30)}</span>`);
E.inspir = zTeren('Inspiracje', () => { const l = TEREN.POM.filter((x) => te.kat === 'wszystkie' || x.category === te.kat); return `<div class="s szer">${gora('Inspiracje')}${chip([['wszystkie', 'Wszystkie'], ...Object.entries(TEREN.KAT)], te.kat, 'tekat')}<div class="siat" style="margin-top:14px">${l.map((x) => `<button class="ka tei" data-a="trasa" data-id="${x.id}">${teKszt(x)}<span><b>${esc(x.title)}</b><small class="m">${[x.km && teKm(x.km), x.up && `${x.up} m w górę`, x.days > 1 && `${x.days} dni`].filter(Boolean).join(', ') || esc(x.region)}</small><small>${esc(x.hook)}</small></span></button>`).join('')}</div></div>`; });
AK.tekat = (d) => { te.kat = d; rysuj(); }; AK.trasa = (d) => idz('trasa', d);
E.trasa = zTeren('Trasa', (id) => {
  const x = TEREN.POM.find((q) => q.id === id); if (!x) { return E.inspir(); } const [lon, lat] = x.start;
  const li = [['Dystans', x.km && teKm(x.km)], ['W górę', x.up && `${x.up} m`], ['Leśne drogi i ścieżki', x.km && `${Math.round(x.pathShare * 100)}%`], ['Ruchliwe drogi', x.km && (x.dangerKm ? teKm(x.dangerKm) : 'brak')], ['Podejście', x.podb && `${x.podb.gainM} m na ${x.podb.lengthM} m`], ['Średnie nachylenie', x.podb && `${prz(x.podb.avgGrade)}%`], ['Rodzaj', teRodz[x.activity]], ['Kiedy', x.season], ['Start', x.skad], ['Parking', x.park]].filter((q) => q[1]);
  return `<div class="s">${gora(x.categoryTitle)}<div class="h h1" style="margin:0 4px 8px;font-size:33px">${esc(x.title)}</div><p style="margin:0 4px 16px;font-size:18px">${esc(x.hook)}</p>${x.ksz ? `<div class="ka tekd">${teKszt(x)}</div>` : ''}<div class="ka">${li.map(([a, b]) => `<div class="rg"><span>${a}</span><b class="pr">${esc(String(b))}</b></div>`).join('')}</div>
  <div class="ka" id="te-tp"><button class="zm" data-a="tetp" data-id="${x.id}"><span>Sprawdź pogodę na starcie</span>${i('dal', 20)}</button></div>${x.ksz ? `<button class="cz kol" data-a="tegpx" data-id="${x.id}">Zapisz plik GPX</button>` : ''}<div class="telks" style="margin-top:12px">${teLink(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`, 'Nawiguj na start')}</div>
  <div class="h h2">O trasie</div><p style="margin:0 4px">${esc(x.opis)}</p>${x.etapy.length ? `<div class="h h2">Etapy</div><ol class="kr">${x.etapy.map((q, n) => `<li><span class="n">${n + 1}</span><span>${esc(q.title.replace(/^Dzień \d+: /, '').replace(/ - /g, ', '))}${q.sleep ? `<small class="m" style="display:block">Nocleg: ${esc(q.sleep.replace(/ - /g, ', '))}</small>` : ''}</span></li>`).join('')}</ol>` : ''}${x.uw.length ? `<div class="h h2">Warto wiedzieć</div><ul class="kr">${x.uw.map((q) => `<li><span class="n">${i('ok', 22)}</span><span>${esc(q)}</span></li>`).join('')}</ul>` : ''}
  ${x.mie.length ? `<div class="h h2">Po drodze</div><div class="tef">${x.mie.map((q) => `<a href="${esc(q.u)}" target="_blank" rel="noopener"><img src="${esc(q.f)}" alt="" loading="lazy"><b>${esc(q.t)}</b></a>`).join('')}</div><p class="m" style="margin:6px 4px 0;font-size:14px">Zdjęcia i opisy: Wikipedia.</p>` : ''}${x.zr.length ? `<div class="h h2">Źródła</div><div class="telks">${x.zr.map((q) => teLink(q.url, q.label)).join('')}</div>` : ''}</div>`;
});
AK.tetp = async (id) => {
  const x = TEREN.POM.find((q) => q.id === id); wstaw('te-tp', teCzek('Sprawdzam pogodę'));
  const a = await TEREN.adviseForPlace({ name: x.skad, region: x.region, lat: x.start[1], lon: x.start[0], elevation: 0 }, x.mountains || x.activity === 'pieszo' ? 'gory' : /szosa|gravel/.test(x.activity) ? 'rower' : 'bieg').catch(() => null);
  wstaw('te-tp', a && a.days.length ? `<h3>Pogoda na starcie</h3>${tePopraw(a).days.map((d) => `<div class="pdz"><span><small class="m">${esc(TEREN.dayLabelShort(d.date))}, ${teGodz(d.best.from)}-${teGodz(d.best.to)}</small><b>${TEREN.VERDICT_LABELS[d.verdict]}</b><small class="m">${teLacz(d.reasons)}.</small></span></div>`).join('')}` : teBlad);
};
AK.tegpx = async (id) => {
  const x = TEREN.POM.find((q) => q.id === id); const l = x.sl || await fetch(`trasy/${id}.json?w=${TE_WERSJA}`).then((o) => (o.ok ? o.json() : null)).catch(() => null); if (!l) { komunikat('Nie udało się pobrać trasy'); return; }
  const g = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Trener" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(x.title)}</name><trkseg>${l.map(([a, b, c]) => `<trkpt lat="${b}" lon="${a}"><ele>${c}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;
  tePlik(g, `${id}.gpx`);
};
async function tePlik(g, nazwa) {
  const p = new File([g], nazwa, { type: 'application/gpx+xml' });
  // Na iPhonie arkusz udostępniania pozwala od razu wybrać Garmin Connect
  if (navigator.canShare && navigator.canShare({ files: [p] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [p] }); return; } catch (e) { if (e.name === 'AbortError') { return; } } }
  const u = URL.createObjectURL(p); const a = Object.assign(document.createElement('a'), { href: u, download: p.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4);
}

// ----- Odkrywaj: mapa ze szczytami i trasami biegaczy -----
let teMapa = null; const TE_SRODEK = [19.53, 49.58];
const teMapaWez = () => { te.mp = te.mp || (() => { document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `mapa.css?w=${TE_WERSJA}` })); return teSkrypt('mapa.js'); })().catch((e) => { te.mp = null; throw e; }); return te.mp; };
E.mapa = zTeren('Odkrywaj', () => { setTimeout(teMapuj, 0); return `<div class="s temap"><div id="te-mapa" role="application" aria-label="Mapa gór"></div><button class="ko temw" data-a="wroc" aria-label="Wróć">${i('wst')}</button><div class="temp"><button data-a="temw" id="te-warst">Mapa turystyczna</button><button data-a="tem3" id="te-3d" aria-pressed="false">Teren 3D</button><button data-a="temj">Moje miejsce</button></div><p class="m" id="te-mst" role="status">Wczytuję mapę</p></div>`; });
async function teMapuj() {
  if (teMapa) { teMapa.remove(); teMapa = null; }
  try { await teMapaWez(); } catch { wstaw('te-mst', 'Brak internetu, mapa się nie wczytała.'); return; }
  const w = $('#te-mapa'); if (!w) { return; }
  const K = TEREN.KAFLE; const r = (u, z, a) => ({ type: 'raster', tiles: [u], tileSize: 256, maxzoom: z, attribution: a }); MAPA.setWorkerUrl(new URL(`mapa-worker.js?w=${TE_WERSJA}`, location.href).href);
  const m = new MAPA.Map({ container: w, center: TE_SRODEK, zoom: 9, attributionControl: { compact: true }, style: { version: 8, sources: { sat: r(K.SAT_TILES, 18, 'Esri, Maxar, Earthstar Geographics'), topo: r(K.TOPO_TILES, 17, 'OpenTopoMap (CC-BY-SA)'), szl: r(K.TRAIL_TILES, 18, 'waymarkedtrails.org, OpenStreetMap'), dem: { type: 'raster-dem', tiles: [K.DEM_TILES], tileSize: 256, maxzoom: 15, encoding: 'terrarium' } }, layers: [{ id: 'sat', type: 'raster', source: 'sat' }, { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: 'none' } }, { id: 'szl', type: 'raster', source: 'szl', paint: { 'raster-opacity': 0.75 } }] } });
  teMapa = m; m.once('load', () => { const s = $('#te-mst'); if (s) { s.remove(); } });
  const zn = (p, kl, h, f) => { const b = document.createElement('button'); b.className = kl; b.innerHTML = h; b.addEventListener('click', (e) => { e.stopPropagation(); f(); }); new MAPA.Marker({ element: b, anchor: 'bottom' }).setLngLat(p).addTo(m); };
  TEREN.PEAKS.forEach((p) => zn(p.point, 'tezn', `${esc(p.name)}<small>${p.heightM} m</small>`, () => teSzczyt(p)));
  TEREN.RUNNER_ROUTES.forEach((x) => zn(x.start.point, 'tezn tebg', i('bieg', 18), () => teBieg(x)));
}
async function teSzczyt(p) {
  arkusz(`<div class="h" style="font-size:28px;margin:0 4px 4px">${esc(p.name)}, ${p.heightM} m</div><p class="m" style="margin:0 4px 12px">${esc(p.region)}</p><div id="te-sz" style="margin:0 4px 14px">${teCzek('Sprawdzam warunki')}</div><div id="te-sw" class="tesw"></div><div class="telks">${teLink(`https://www.google.com/maps/dir/?api=1&destination=${p.point[1]},${p.point[0]}`, 'Nawiguj')}</div>`);
  te.wiki = te.wiki || TEREN.loadSummaries(); te.wiki.then((x) => { const q = x.get(p.id); if (q) { wstaw('te-sw', `${q.thumb ? `<img src="${esc(q.thumb)}" alt="">` : ''}<p>${esc(q.extract.split('\n')[0].replace(/^(.{300}\S*)\s.+$/, '$1…'))}</p><p>${teLink(q.url, 'Więcej w Wikipedii')}</p>`); } });
  const w = await tePam('tydz', () => TEREN.loadMountainWeek()); const l = w ? w.grid[TEREN.PEAKS.indexOf(p)].filter(Boolean).slice(0, 4) : [];
  wstaw('te-sz', l.length ? l.map((d) => `<p class="tep"><b>${teDzPel(d.date)}:</b> ${TE_OC[d.rating].toLowerCase()}, ${teLacz(d.reasons.slice(0, 2))}.</p>`).join('') : teBlad);
}
const teBieg = (x) => arkusz(`<div class="h" style="font-size:28px;margin:0 4px 4px">${esc(x.name.replace(/ - /g, ', '))}</div><p class="m" style="margin:0 4px 12px">${esc([x.region, TEREN.ROUTE_KIND_LABEL[x.kind], TEREN.routeNumbers(x).replace(' · +', ', w górę ')].filter(Boolean).join(', '))}</p><p style="margin:0 4px 10px">${esc(x.route)}</p><p class="m" style="margin:0 4px 14px">${esc(x.note)}</p><div class="telks">${teLink(`https://www.google.com/maps/dir/?api=1&destination=${x.start.point[1]},${x.start.point[0]}`, `Nawiguj: ${x.start.name}`)}${teLink(x.source.url, `Źródło: ${x.source.label.replace(/ - /g, ', ')}`)}</div>`);
AK.temw = (d, b) => { if (!teMapa || !teMapa.getLayer('topo')) { return; } const t = teMapa.getLayoutProperty('topo', 'visibility') !== 'visible'; teMapa.setLayoutProperty('topo', 'visibility', t ? 'visible' : 'none'); b.textContent = t ? 'Satelita' : 'Mapa turystyczna'; };
AK.tem3 = (d, b) => { if (!teMapa || !teMapa.getSource('dem')) { return; } const t = !teMapa.getTerrain(); teMapa.setTerrain(t ? { source: 'dem', exaggeration: 1.3 } : null); teMapa.easeTo({ pitch: t ? 60 : 0, duration: 800 }); b.setAttribute('aria-pressed', t); b.classList.toggle('akt', t); };
AK.temj = () => navigator.geolocation.getCurrentPosition((p) => { if (teMapa) { teMapa.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 12 }); } }, () => komunikat('Brak dostępu do lokalizacji'));

// ----- Przed i po treningu, kręgosłup, oddech -----
const roRys = (m0) => { const m = obRo(m0); return (m.z && spF()[m.z] ? `<button class="rorys" data-a="spzdj" data-id="${m.z}" data-t="${esc(m.o)}" aria-label="Powiększ zdjęcie: ${esc(m.n)}"><img src="data:image/webp;base64,${spF()[m.z]}" alt="" style="object-fit:cover"></button>` : m.c ? `<button class="rorys" data-a="cwicz" data-id="${m.c}" aria-label="Pokaż ruch: ${esc(m.n)}">${obrazCw(m.c)}</button>` : m.f ? `<span class="rorys ${m.dwa ? 'dwa2' : ''}"><img src="foto/r-${m.f}-1.webp" alt="" loading="lazy">${m.dwa ? `<img src="foto/r-${m.f}-2.webp" alt="" loading="lazy">` : ''}</span>` : ''); };
const roCw = (m, n) => `<div class="ka ro">${roRys(m)}<div><b>${n + 1}. ${esc(m.n)}</b><b class="rod">${esc(m.d)}</b><p>${esc(m.o)}</p>${m.x ? `<p class="m">${esc(m.x)}</p>` : ''}</div>${roKroki(obRo(m))}</div>`;
const roZrob = (id) => (dzien(DZIS).rozruch || []).includes(id);
const roKaf = (z) => `<button class="kaf" data-a="zestaw" data-id="${z.id}"><b>${esc(z.t)}</b><small>${roZrob(z.id) ? 'zrobione dziś' : esc(z.m)}</small></button>`;
const roGr = (g) => TEREN.ZEST.filter((z) => z.g === g).map(roKaf).join('');
E.rozruch = zTeren('Codzienny ruch', () => `<div class="s">${gora('Codzienny ruch')}<div class="kafy k4">${roGr('trening')}</div><div class="h h2">Na co dzień</div><div class="kafy">${roGr('dzien')}</div><div class="h h2">Gotowe zestawy</div>${zeLista()}<div class="kafy k4">${TEREN.ZEST.filter((z) => z.g === 'gotowe' && !ZE_LISTA.some((x) => x.id === z.id)).map(roKaf).join('')}</div>
<div class="h h2">Przy okazji</div>${TEREN.PORCJE.map((p) => `<div class="ka"><h3>${esc(p.t)}<span class="m" style="font-size:15px;font-weight:500">${esc(p.m)}</span></h3>${p.r.map((m) => `<div class="ro rop">${roRys(m)}<div><p><b>${esc(m.n)}, ${esc(m.d)}.</b> ${esc(m.o)}</p>${roJak(obRo(m))}</div></div>`).join('')}</div>`).join('')}<div class="h h2">Jak rozluźnić spięte mięśnie</div><ol class="kr">${TEREN.ROZL.map((x, n) => `<li><span class="n">${n + 1}</span><span>${esc(x)}</span></li>`).join('')}</ol></div>`);
E.zestaw = zTeren('Zestaw', (id) => { const z = TEREN.ZEST.find((x) => x.id === id); return `<div class="s">${gora(z.m)}<div class="h h1" style="margin:0 4px 8px;font-size:33px">${esc(z.t)}</div><p style="margin:0 4px 16px">${esc(z.o)}</p>${z.r.map(roCw).join('')}${z.w.length ? `<div class="ka"><h3>Warto wiedzieć</h3>${z.w.map((x) => `<p class="tep">${esc(x)}</p>`).join('')}</div>` : ''}<button class="cz ${roZrob(id) ? '' : 'kol'}" data-a="rozrob" data-id="${id}">${roZrob(id) ? 'Zrobione, cofnij' : 'Zrobione'}</button></div>`; });
AK.rozruch = () => idz('rozruch'); AK.zestaw = (d) => idz('zestaw', d);
AK.rozrob = (d) => { const l = dzien(DZIS).rozruch || []; const ma = l.includes(d); zapDzien(DZIS, { rozruch: ma ? l.filter((x) => x !== d) : [...l, d] }); if (ma) { rysuj(true); return; } AK.wroc(); komunikat('Zapisane'); };

// ----- Wiedza: Co się dzieje, pigułki, kalkulatory -----
E.sytuacje = zTeren('Co się dzieje?', () => `<div class="s">${gora('Co się dzieje?')}${TEREN.SYT.map((s) => `<button class="rz lew" style="min-height:62px" data-a="sytuacja" data-id="${s.id}"><b class="sr">${esc(s.t)}</b>${i('dal', 20)}</button>`).join('')}</div>`);
E.sytuacja = zTeren('Co się dzieje?', (id) => { const s = TEREN.SYT.find((x) => x.id === id); return `<div class="s">${gora('Co się dzieje?')}<div class="h h1" style="margin:0 4px 14px;font-size:33px">${esc(s.t)}</div><div class="ka"><h3>Co zrobić teraz</h3>${s.r.map((x) => `<p class="tep">${esc(x)}</p>`).join('')}</div><div class="ka"><h3>Dlaczego</h3><p>${esc(s.d)}</p></div>${s.l ? `<div class="ka ost"><h3>Kiedy do lekarza</h3><p>${esc(s.l)}</p></div>` : ''}${s.k.map(([a, b, t]) => `<button class="zm" style="margin-bottom:10px" data-a="${a}" data-id="${b}"><span>${esc(t)}</span>${i('dal', 20)}</button>`).join('')}</div>`; });
E.pigulki = zTeren('Pigułki wiedzy', () => `<div class="s">${gora('Pigułki wiedzy')}${TEREN.PIG.map((p) => `<details class="ka pig"><summary><b>${esc(p.t)}</b><small class="m">${esc(p.s)}</small></summary>${p.w.map((x) => `<p class="tep">${esc(x)}</p>`).join('')}</details>`).join('')}</div>`);
E.kalkul = zTeren('Policz', () => `<div class="s">${gora('Policz')}<div class="kafy k4">${TEREN.POLICZ.map((t) => kaf('policz', t.id, esc(t.t), esc(t.o), 'zeg')).join('')}</div></div>`);
AK.sytuacja = (d) => idz('sytuacja', d); AK.policz = (d) => idz('policz', d);
const PO_DYST = [['5', '5 km'], ['10', '10 km'], ['21.0975', 'Półmaraton'], ['42.195', 'Maraton']]; const PO_TERAZ = () => new Date(Date.now() + 7 * DOBA).toISOString().slice(0, 10);
const PO_POLA = { tempa: ['dyst', 'czas', 'wiek'], vdot: ['dyst', 'czas'], strefy: ['maks'], pogoda: ['temp', 'czas'], odliczanie: ['data'], odpoczynek: ['km', 'data'], paliwo: ['dlugo', 'temp'], cooper: ['metry', 'wiek'] };
const PO_OPIS = { czas: ['Czas', '45:00'], wiek: ['Wiek', '40'], maks: ['Tętno maksymalne', () => String(DANE.TETNO.maksymalne)], temp: ['Temperatura, °C', '15'], data: ['Dzień startu', PO_TERAZ], km: ['Dystans, km', '21,1'], dlugo: ['Czas wysiłku', '1:45:00'], metry: ['Metry w 12 minut', '2600'] };
const poWart = () => ust('policz', {}); const poDom = (k) => { const x = PO_OPIS[k][1]; return typeof x === 'function' ? x() : x; };
E.policz = zTeren('Policz', (id) => { const t = TEREN.POLICZ.find((x) => x.id === id); const w = poWart(); setTimeout(() => poLicz(id), 0); return `<div class="s">${gora('Policz')}<div class="h h1" style="margin:0 4px 14px;font-size:33px">${esc(t.t)}</div><div class="ka" data-po="${id}">${PO_POLA[id].map((k) => (k === 'dyst' ? `<label class="pl"><span>Dystans</span><select class="inp" name="dyst">${PO_DYST.map(([a, b]) => `<option value="${a}" ${(w.dyst || '10') === a ? 'selected' : ''}>${b}</option>`).join('')}</select></label>` : `<label class="pl"><span>${PO_OPIS[k][0]}</span><input class="inp" name="${k}" type="${k === 'data' ? 'date' : 'text'}" ${k === 'temp' || k === 'data' ? '' : 'inputmode="decimal"'} value="${esc(k === 'data' ? poDom(k) : w[k] || poDom(k))}"></label>`)).join('')}</div><div id="po-wy" aria-live="polite"></div></div>`; });
function poLicz(id) {
  const L = TEREN.licz; const pole = (k) => { const x = document.querySelector(`[data-po] [name=${k}]`); return x ? x.value : ''; }; const li = (k) => Number(pole(k).replace(',', '.')); const cz = (k) => L.parseTime(pole(k));
  const tab = (t, l) => `<div class="ka"><h3>${t}</h3>${l.map(([a, b]) => `<div class="rg"><span>${a}</span><b class="pr">${b}</b></div>`).join('')}</div>`; const lst = (t, l) => `<div class="ka"><h3>${t}</h3>${l.map((x) => `<p class="tep">${esc(x)}</p>`).join('')}</div>`; const uw = (x) => `<p class="m" style="margin:0 4px 12px">${x}</p>`;
  const te1 = L.fmtPace; const zak = (a) => `${te1(a[0])}-${te1(a[1])}`; const zle = uw('Uzupełnij dane. Czas wpisz jako 45:00 albo 1:45:00.'); const zaDni = (n) => dataS(new Date(Date.parse(pole('data')) + n * DOBA).toISOString().slice(0, 10));
  const F = {
    tempa: () => { const c = cz('czas'); if (!c || !li('wiek')) { return zle; } const p = L.paces(c, li('dyst'), li('wiek')); return tab('Tempa treningowe na km', [['Spokojny bieg', zak(p.easy)], ['Długi bieg', `${te1(p.long)} i wolniej`], ['Kilometrówki', zak(p.rep1k)], ['Tempo na 10 km', te1(p.race10kPerKm)], ['400 m', `${L.fmtTime(p.rep400[0])}-${L.fmtTime(p.rep400[1])}`]]) + tab('Ten sam poziom formy', p.predictions.map((x) => [x.label, L.fmtTime(x.sec)])) + uw('Według Gallowaya i Skarżyńskiego. Prognoza maratonu z krótkiego dystansu bywa zbyt optymistyczna.'); },
    vdot: () => { const c = cz('czas'); if (!c) { return zle; } const v = L.vdotFromRace(c, li('dyst')); if (!v) { return uw('Ten wynik jest poza tabelą Danielsa, która obejmuje VDOT od 30 do 70.'); } return tab('Forma', [['VDOT', prz(Math.round(v.vdot * 10) / 10)]]) + tab('Tempa na km', [['E, spokojnie', `${te1(v.easy)} i wolniej`], ['M, maraton', te1(v.marathon)], ['P, próg', te1(v.threshold)], ['I, interwały', te1(v.interval)], ['R, 400 m', L.fmtTime(v.rep400)]]) + tab('Ten sam poziom formy', PO_DYST.map(([, n], x) => [n, L.fmtTime(v.races[x])])) + uw('W tygodniu: P do 10% kilometrów, I do 8%, R do 5%. Tempa zmieniaj najwyżej co 3 tygodnie.'); },
    strefy: () => { const m = li('maks'); if (!m) { return zle; } return tab('Zakresy Skarżyńskiego', L.zones(m).map((z) => [`${z.name}<small>${z.use}</small>`, z.low ? `${z.low}-${z.high}` : `do ${z.high}`])) + lst('Galloway', [`Spokojne dni poniżej ${Math.round(m * 0.7)}.`, `Długi bieg około ${Math.round(m * 0.65)}, pod koniec najwyżej ${Math.round(m * 0.7)}.`, `W interwałach odpoczywaj, aż tętno spadnie poniżej ${Math.round(m * 0.65)}.`]); },
    pogoda: () => { const p = L.heatPercent(li('temp')); const c = cz('czas'); return tab('Wpływ na wynik', [['Dolicz', p ? `${prz(p)}%` : 'nic'], ...(p && c ? [['Realny czas', L.fmtTime(c * (1 + p / 100))]] : [])]) + lst('Ubiór i rady', L.clothing(li('temp'))); },
    odliczanie: () => { if (!pole('data')) { return zle; } return [[7, 'Ostatni mocny trening. Przed 10 km: 8-12 razy 400 m, przed półmaratonem 10 razy 1 km w tempie startu.'], [6, 'Trucht albo marsz i dłuższe rozciąganie, bez przebieżek.'], [5, 'Rozbieganie i przebieżki.'], [4, 'Rozbieganie i przebieżki. Od dziś więcej węglowodanów.'], [3, 'Dzień wolny, obowiązkowy.'], [2, 'Krótkie rozbieganie i 4-5 przebieżek. Ostatni dzień na saunę i obcięcie paznokci.'], [1, '20-30 minut truchtu i 4-5 przebieżek albo nic. Na obiad makaron, lekka kolacja. Spakuj numer, agrafki, plaster, wazelinę i żele.'], [0, 'Śniadanie najpóźniej 3 godziny przed. Rozgrzewka 50 minut przed. Pierwsze kilometry 3-6 s/km wolniej niż plan.']].map(([n, t]) => `<div class="ka"><h3>${n ? `${n} ${n === 1 ? 'dzień' : 'dni'} przed` : 'Start'}<span class="m" style="font-size:15px;font-weight:500">${zaDni(-n)}</span></h3><p>${t}</p></div>`).join(''); },
    odpoczynek: () => { const k = li('km'); if (!k || !pole('data')) { return zle; } const d = L.recoveryDays(k); return tab('Biegaj lekko do', [['Skarżyński', d.skarzynski], ['Galloway', d.galloway], ['Daniels', d.daniels]].map(([a, n]) => [`${a}<small>${n} ${n === 1 ? 'dzień' : 'dni'}</small>`, zaDni(n)])) + lst('W tym czasie', ['Zaraz po mecie około 1,5 km marszu i picie co 20 minut przez 3 godziny.', 'Trucht i rozbiegania, bez mocnych akcentów.', 'Zmęczenie może wrócić po 2-3 dniach, mięśnie odbudowują się 3-10 dni.']); },
    paliwo: () => { const c = cz('dlugo'); if (!c) { return zle; } const f = L.fuel(c / 60, li('temp')); return (f.needed ? tab('Na całą trasę', [['Węglowodany', `ok. ${f.carbsG} g`], ['Żele', f.gels], ['Banany', f.bananas], ['Picie', `${prz(f.litres[0])}-${prz(f.litres[1])} l`], ['Sól', '1/4-1/2 łyżeczki na litr']]) : '') + uw(esc(teOd(f.note))); },
    cooper: () => { const m = li('metry'); if (!m || !li('wiek')) { return zle; } const r = L.cooperRating(m, li('wiek'), 'm'); return tab('Wynik', [['Ocena', r.label], ['VO2max, szacunek', prz(r.vo2)], ...(r.nextAt ? [['Do wyższej oceny', `${r.nextAt} m`]] : [])]) + uw('Normy dla mężczyzn według wieku, z książki Skarżyńskiego.'); },
  };
  wstaw('po-wy', F[id]());
}
document.addEventListener('input', (e) => { const p = e.target.closest('[data-po]'); if (!p) { return; } poLicz(p.dataset.po); }); 
document.addEventListener('change', (e) => { if (e.target.closest('[data-po]') && e.target.name !== 'data') { zapUst('policz', { ...poWart(), [e.target.name]: e.target.value }); } });

// ----- Wejścia: Dziś, Ćwiczenia i Wiedza -----
Object.assign(ZAKL, { teren: 'dzis', pogodam: 'dzis', gory: 'dzis', kamery: 'dzis', inspir: 'dzis', trasa: 'dzis', rozruch: 'sila', zestaw: 'sila', sytuacje: 'wiedza', sytuacja: 'wiedza', pigulki: 'wiedza', kalkul: 'wiedza', policz: 'wiedza' });
const teWej = () => `<div class="kafy k4 tew">${kaf('teren', '', 'Na dworze', 'Pogoda, góry, kamery', 'teren')}${kaf('rozruch', '', 'Codzienny ruch', `Dziś: ${spDzis().toLowerCase()}`, 'mob')}${kaf('idzt', 'inspir', 'Inspiracje', 'Trasy, wyprawy, podbiegi', 'trasa')}${kaf('idzt', 'plany', 'Wielkie plany', 'Korona, triathlony, wyzwania', 'cel')}</div>`;
// Zestawy na zmianę co dzień, licząc od daty, więc każdy telefon pokazuje ten sam
const spDzis = () => SP_ZESTAWY[(Date.parse(DZIS) / 864e5) % SP_ZESTAWY.length];
const teStDzis = E.dzis; E.dzis = () => teStDzis().replace('<div class="siatka">', (x) => `${teWej()}${x}`);
const teStBaza = E.baza; E.baza = () => teStBaza().replace('<div class="kafy">', (x) => `${x}${kaf('rozruch', '', 'Codzienny ruch', 'Przed i po biegu, plecy', 'mob')}`);
const teStWie = E.wiedza; E.wiedza = (...a) => teStWie(...a).replace('<div class="h h2">Działy', (x) => `<div class="kafy" style="margin-top:14px">${kaf('idzt', 'sytuacje', 'Co się dzieje?', 'Coś boli, brak sił', 'uraz')}${kaf('idzt', 'pigulki', 'Pigułki', 'Krótkie ciekawostki', 'wiedza')}${kaf('idzt', 'kalkul', 'Policz', 'Tempa, strefy, picie', 'zeg')}</div>${x}`);

// ===== Serie z zegarka, służba w karcie dnia, samopoczucie na ekranie treningu =====

// ----- Służba: widoczna przy treningu na dziś i do zmiany w każdym dniu -----
// Wolna służba też ma znak, żeby przypadkowe dotknięcie nie przeszło niezauważone
// Dotknięcie znaku otwiera zmianę tego dnia
function slZnak(iso) { const d = KAL[iso]; const z = (n, k = '') => `<button class="slz ${k}" data-a="slmenu" data-id="${iso}" aria-label="${n}, zmień">${n}</button>`; return !d ? '' : d.sl ? z('Służba') : d.dyz ? z('Wolna służba', 'wol') : ''; }
// W karcie na Dziś zmiana jest zawsze pod ręką, także po zrobionym treningu
function slDzis() {
  const d = KAL[DZIS]; if (!d.sl && !d.dyz) { return ''; }
  const op = !d.sl ? 'Dziś masz wolne.' : GDN[DZIS] ? 'Dziś jesteś w pracy.' : 'Trening w pracy, najlepiej po 17:00.';
  return `<div class="sld">${slZnak(DZIS)}<span>${op}</span><button class="slprz" data-a="${d.dyz ? 'wolne' : 'sldod'}" data-id="${DZIS}">${d.sl ? 'Mam dziś wolne od służby' : 'Jednak mam dziś służbę'}</button></div>`;
}
AK.slmenu = (iso) => pokaz(`<div class="h" style="font-size:26px;margin:0 4px 4px">${KAL[iso].sl ? 'Służba' : 'Wolna służba'}</div><p class="m" style="margin:0 4px 14px">${DNP[nrD(iso)]}, ${dataS(iso)}</p>${slZmiana(iso)}`);
function slZmiana(iso) {
  const d = KAL[iso];
  if (d.dyz) { return wierszO('wolne', iso, d.sl ? 'Mam wolne od służby' : 'Jednak mam służbę', d.sl ? 'dostaniesz trening do domu' : 'wróci trening w pracy', 'odl'); }
  return wierszO('sldod', iso, d.sl ? 'Jednak nie mam tego dnia służby' : 'Mam tego dnia służbę', d.sl ? 'wróci trening z planu' : 'dostaniesz trening do zrobienia w pracy', 'odl');
}
// Służba poza stałym rytmem co 3 dni, np. za kolegę
AK.sldod = (iso) => {
  const k = KAL[iso];
  if (k.sl) { const o = JSON.parse(wzorPlanu[iso]); k.sl = false; k.p = o.p.map(zOpisu); k.z = o.z && zOpisu(o.z); k.k = o.k && zOpisu(o.k); } else { k.sl = true; dopasuj(k); }
  swiezyDzis(iso); odswiez(); komunikat(k.sl ? 'Służba dopisana' : 'Służba usunięta');
};
// Każde zaznaczenie trafia do grafiku, osobno od treningów
['wolne', 'sldod'].forEach((a) => {
  const st = AK[a]; AK[a] = (iso) => {
    if (typeof zamA === 'function') { zamA(); }
    const d = KAL[iso]; const zmiany = { ...grafik().zmiany }; const sl = !d.sl; delete zmiany[iso]; if (sl !== d.dyz) { zmiany[iso] = sl ? 'dodana' : 'wolna'; }
    zapUst('sluzby', { ...grafik(), zmiany }); st(iso);
  };
});
const slStDzien = dzienH; dzienH = function (iso) { const h = slStDzien(iso); return KAL[iso] && iso >= DZIS && (GDN[iso] || []).length ? `${h}<div style="margin-top:14px">${slZmiana(iso)}</div>` : h; };

// ----- „Jak się dziś czujesz?” tylko po wejściu w dzisiejszy trening, znika po odpowiedzi -----
const samTr = (id) => {
  if (dzienTr() !== DZIS || GDN[DZIS] || bezT(DZIS)) { return ''; }
  if (dzien(DZIS).forma) { const l = polecany(); return forma === 'slabo' && l !== id ? `<button class="zm" style="margin-top:12px" data-a="trening" data-id="${l}"><span>Lżej na dziś: ${T[l].n}<small>${T[l].min} min</small></span>${i('dal', 20)}</button>` : ''; }
  return `<div class="ka" style="margin-top:12px"><h3>Jak się dziś czujesz?</h3><div class="seg">${Object.entries(FORMA_N).map(([k, n]) => `<button data-a="forma" data-id="${k}">${n}</button>`).join('')}</div></div>`;
};
const samStTr = E.trening; E.trening = (id) => samStTr(id).replace(/(Zaczynam<\/button>.*?<\/div>)/s, (x) => `${x}${samTr(id)}`);

// ----- Serie z zegarka na ekranie analizy -----
// Serie daje funkcja „intervals” w Supabase: sz.serie = [{ praca, sek, powt, kg, kat, cw }], przerwy mają praca = false.
// undefined = analiza sprzed tej zmiany, null = pliku nie dało się odczytać, [] = zegarek nie zapisał serii
const SE_NAZWY = {"0":["Wyciskanie na klatkę",{"1":"Wyciskanie sztangi leżąc","6":"Wyciskanie hantli leżąc","9":"Wyciskanie hantli na skosie","8":"Wyciskanie sztangi na skosie","22":"Wyciskanie leżąc na suwnicy","10":"Wyciskanie na skosie na suwnicy","12":"Wyciskanie kettlebell leżąc","20":"Wyciskanie z wyciągu jedną ręką"}],"1":["Wspięcia na palce",{"18":"Wspięcia na palce stojąc","17":"Wspięcia na palce ze sztangą","6":"Wspięcia na palce siedząc","7":"Wspięcia siedząc z ciężarem","19":"Wspięcia stojąc z ciężarem","15":"Wspięcia na jednej nodze"}],"2":["Kardio",{}],"3":["Spacer z ciężarem",{"1":"Spacer farmera","7":"Spacer farmera"}],"4":["Drwal",{"2":"Drwal z wyciągiem"}],"5":["Brzuch i tułów",{"6":"Pallof, wypychanie z wyciągu","7":"Skłon boczny z wyciągiem","46":"Rosyjski skręt"}],"6":["Brzuszki",{"1":"Brzuszki z wyciągiem","0":"Rowerek","24":"Kołyska"}],"7":["Uginanie ramion",{"8":"Uginanie ramion z wyciągiem","9":"Uginanie młotkowe z wyciągiem","16":"Uginanie młotkowe z hantlami","37":"Uginanie ramion z hantlami","3":"Uginanie ramion ze sztangą","24":"Uginanie ramion z kettlebell"}],"8":["Martwy ciąg",{"0":"Martwy ciąg ze sztangą","2":"Martwy ciąg z hantlami","20":"Martwy ciąg z kettlebell","15":"Martwy ciąg sumo","17":"Martwy ciąg ze sztangą heksagonalną","23":"Rumuński martwy ciąg","1":"Martwy ciąg na prostych nogach","14":"Martwy ciąg na jednej nodze z hantlem"}],"9":["Rozpiętki",{"0":"Krzyżowanie linek","2":"Rozpiętki z hantlami"}],"10":["Unoszenie bioder",{"0":"Unoszenie bioder ze sztangą","1":"Hip thrust ze sztangą","11":"Mostek","30":"Mostek na jednej nodze","23":"Wymach kettlebell","44":"Muszla"}],"11":["Stabilizacja bioder",{"1":"Martwy robak","17":"Wyprost biodra w klęku","27":"Odwodzenie nogi z wyciągiem","11":"Chód bokiem z gumą"}],"12":["Wymach bioder",{"0":"Wymach kettlebell jedną ręką"}],"13":["Prostowanie tułowia",{}],"14":["Unoszenie bokiem",{"34":"Unoszenie hantli bokiem","10":"Unoszenie ramion przodem","5":"Unoszenie przodem z wyciągiem","14":"Unoszenie bokiem z wyciągiem"}],"15":["Uginanie nóg",{"0":"Uginanie nóg"}],"16":["Unoszenie nóg",{"1":"Unoszenie nóg w zwisie","0":"Unoszenie kolan w zwisie","8":"Unoszenie prostych nóg leżąc"}],"17":["Wykroki",{"32":"Wykroki","21":"Wykroki z hantlami","10":"Wykroki ze sztangą","78":"Wykroki w marszu","77":"Wykroki w marszu z hantlami","11":"Wykroki w tył ze sztangą","18":"Przysiad bułgarski z hantlami","7":"Przysiad bułgarski ze sztangą","61":"Wykrok w bok"}],"18":["Podrzut i rwanie",{}],"19":["Deska",{"43":"Deska","66":"Deska boczna","34":"Wspinacz"}],"20":["Skoki",{"3":"Przysiad z wyskokiem","33":"Skok na skrzynię"}],"21":["Podciąganie",{"38":"Podciąganie","39":"Podciąganie podchwytem","13":"Ściąganie drążka","25":"Ściąganie drążka szeroko","5":"Ściąganie drążka wąsko","19":"Przenoszenie z wyciągiem stojąc","42":"Podciąganie z gumą"}],"22":["Pompki",{"77":"Pompki","15":"Pompki diamentowe","33":"Pompki na kolanach"}],"23":["Wiosłowanie",{"5":"Face pull","18":"Wiosłowanie siedząc z wyciągiem","1":"Wiosłowanie stojąc z wyciągiem","20":"Wiosłowanie jedną ręką z wyciągiem","2":"Wiosłowanie hantlem","9":"Wiosłowanie kettlebell","46":"Wiosłowanie sztangą","45":"Wiosłowanie sztangą","35":"Wiosłowanie w podporze"}],"24":["Wyciskanie nad głowę",{"14":"Wyciskanie sztangi nad głowę","15":"Wyciskanie hantli nad głowę","25":"Wyciskanie żołnierskie","20":"Wyciskanie nad głowę na suwnicy","17":"Wyciskanie hantli siedząc","1":"Wyciskanie Arnolda"}],"25":["Stabilizacja barków",{"4":"Rotacja barku na zewnątrz","33":"Rotacja barku do środka"}],"26":["Szrugsy",{}],"27":["Siady z leżenia",{}],"28":["Przysiad",{"61":"Przysiad","6":"Przysiad ze sztangą","8":"Przysiad ze sztangą z przodu","37":"Przysiad z ciężarem przy klatce","29":"Przysiad z hantlami","38":"Przysiad z kettlebell","0":"Wypychanie nóg","66":"Wejścia na stopień","83":"Rzut piłką o ścianę","79":"Przysiad z wyciskaniem","100":"Przysiad bez ciężaru"}],"29":["Całe ciało",{"0":"Burpee"}],"30":["Prostowanie ramion",{"39":"Prostowanie ramion z wyciągiem","19":"Prostowanie ramion z liną","0":"Pompki tyłem na ławce","2":"Pompki na poręczach","15":"Prostowanie ramion nad głową"}],"31":["Rozgrzewka",{}],"32":["Bieg",{}],"33":["Rower",{}],"35":["Ruch",{}],"36":["Pozycja",{}],"37":["Ćwiczenia z gumą",{}],"38":["Liny",{}],"39":["Orbitrek",{}],"41":["Rower stacjonarny",{}],"42":["Ergometr",{}],"44":["Worek z piaskiem",{}],"45":["Sanie",{}],"46":["Młot",{}],"47":["Schody",{}],"49":["Taśmy TRX",{}],"50":["Opona",{}],"52":["Bieżnia",{}]};
const seProba = {}; // po jednej próbie doczytania na trening
const seSila = (g) => g.ik === 'sila' || /siłow/i.test(g.ty || '');
const seNazwa = (s) => { const k = SE_NAZWY[s.kat]; return k ? k[1][s.cw] || k[0] : 'Ćwiczenie bez nazwy'; };
const seCzas = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`);
const seOpis = (s) => [s.powt && `${s.powt} ${naSl(s.powt, 'powtórzenie', 'powtórzenia', 'powtórzeń')}`, s.kg && `${prz(s.kg)} kg`].filter(Boolean).join(' x ') || (s.sek ? seCzas(s.sek) : 'bez liczby powtórzeń');
function seGrupy(l) {
  const m = new Map(); l.filter((s) => s.praca).forEach((s) => { const n = seNazwa(s); if (!m.has(n)) { m.set(n, []); } m.get(n).push(s); }); return [...m];
}
function seKarta(iv, sz) {
  const kom = (t, p) => `<div class="ka"><h3>Serie z zegarka</h3><p>${t}</p>${p ? `<button class="cz" style="margin-top:12px" data-a="sepobierz" data-id="${iv}">Pobierz serie</button>` : ''}</div>`;
  if (sz.serie === undefined) { return anTrwa[iv] ? kom('Pobieram serie z zegarka.') : kom('Tych serii jeszcze nie ma w aplikacji.', 1); }
  if (sz.serie === null) { return kom('Nie udało się odczytać pliku z zegarka.', 1); }

  const gr = seGrupy(sz.serie); if (!gr.length) { return kom('Zegarek nie zapisał w tym treningu żadnej serii.'); }
  const praca = sz.serie.filter((s) => s.praca); const prze = sz.serie.filter((s) => !s.praca && s.sek).map((s) => s.sek); const suma = (f) => praca.reduce((a, s) => a + f(s), 0);
  const kg = Math.round(suma((s) => (s.kg || 0) * (s.powt || 0))); const powt = suma((s) => s.powt || 0);
  const L = [[praca.length, naSl(praca.length, 'seria', 'serie', 'serii')], powt && [powt, naSl(powt, 'powtórzenie', 'powtórzenia', 'powtórzeń')], kg && [tys(kg), 'kg razem'], prze.length && [seCzas(Math.round(srA(prze))), 'średnia przerwa']].filter(Boolean);
  return `<div class="ka anl">${L.map(([a, b]) => `<div><b class="dl">${a}</b> <small>${b}</small></div>`).join('')}</div>
  <div class="ka"><h3>Serie z zegarka</h3>${gr.map(([n, l]) => `<div class="secw"><b>${n}</b>${l.map((s, k) => `<div class="rg"><span>Seria ${k + 1}</span><b>${seOpis(s)}</b></div>`).join('')}</div>`).join('')}${gr.some(([n]) => n === 'Ćwiczenie bez nazwy') ? '<p class="m" style="margin-top:12px;font-size:15px">Przy ćwiczeniu bez nazwy zegarek nie rozpoznał ruchu.</p>' : ''}</div>`;
}
AK.sepobierz = (iv) => { seProba[iv] = 1; delete anBlad[iv]; anPobierz(iv).then(() => { const sz = anDaj(iv); if (!sz || !sz.serie) { komunikat('Serii nie udało się pobrać'); } }); rysuj(true); };
const seStAn = E.analiza; E.analiza = (iv) => {
  const h = seStAn(iv); const g = DANE.GAR.find((x) => x.iv === iv); if (!g) { return h; }
  const sz = anDaj(iv); const sila = seSila(g) || (sz && sz.serie && sz.serie.length);
  if (seSila(g) && sz && sz.serie === undefined && !seProba[iv] && navigator.onLine) { seProba[iv] = 1; setTimeout(() => anPobierz(iv), 0); }

  // Serie i komentarz zaraz pod liczbami, przed wykresem tętna
  const n = h.indexOf('</div></div>', h.indexOf('class="ka anl"')) + '</div></div>'.length;
  return `${h.slice(0, n)}${sz && sila ? seKarta(iv, sz) : ''}${bzTak(g) ? '' : `<div style="margin-bottom:12px">${uwPrz(g)}</div>`}${h.slice(n)}`;
};
// Na Dziś przy treningu siłowym widać, że serie są w środku
const seWiersz = (g) => (g.iv && seSila(g) ? `<button class="zm" data-a="analiza" data-id="${g.iv}"><span>Serie i ćwiczenia</span>${i('dal', 20)}</button>` : '');

// ===== Zła noc: zamiast treningu odpoczynek albo coś bardzo lekkiego =====
// Zła noc to krótki sen, słaba ocena snu z Garmina, położenie się nad ranem albo własne zaznaczenie.
// Na 364 nocach z lat 2025-2026 progi zadziałałyby 42 razy, czyli mniej więcej co dziewiąty dzień.
const NOC = { senMin: 300, ocenaMin: 60, poznoMin: 120, naRaz: 3 }; // minuty snu; ocena 0-100; koniec aktywności po 2:00
const NOC_WYB = { pozno: ['Położyłem się nad ranem', 'położyłeś się nad ranem'], malo: ['Spałem bardzo krótko', 'spałeś bardzo krótko'], przerwy: ['Ciągle się budziłem', 'sen był przerywany'], stres: ['Miałem dużo stresu', 'masz za sobą dużo stresu'] };
const DOBA_MIN = 1440;
const nocMin = (g) => { const [h, m] = (g.g || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
// Nocne wyjście z zegarka: zaczęte przed 3:00 dziś albo wczoraj i trwające po 2:00
const nocWyjscie = () => [[DZIS, 0], [dd(DZIS, -1), -DOBA_MIN]].some(([d, p]) => (GDN[d] || []).some((g) => { const a = nocMin(g); if (a === null) { return false; } const kon = a + p + g.min; return a + p < 180 && kon >= NOC.poznoMin; }));
const nocMimo = () => !!dzien(DZIS).nocmimo;
function nocPowody() {
  const n = DANE.NOCE[DZIS] || {}; const wl = dzien(DZIS).nocz || []; const l = [];
  if (n.sen && n.sen < NOC.senMin) { l.push(`spałeś tylko ${hm(n.sen)} h`); } else if (wl.includes('malo')) { l.push(NOC_WYB.malo[1]); }
  if (n.ocena && n.ocena < NOC.ocenaMin) { l.push(`Garmin ocenił ten sen na ${n.ocena} ze 100`); }
  if (wl.includes('pozno')) { l.push(NOC_WYB.pozno[1]); } else if (nocWyjscie()) { l.push('byłeś na nogach po drugiej w nocy'); }
  ['przerwy', 'stres'].filter((k) => wl.includes(k)).forEach((k) => l.push(NOC_WYB[k][1]));
  return l;
}
const nocZla = () => !nocMimo() && nocPowody().length > 0;
const nocChory = () => { const r = rapDzis(); return r.pow.includes('infekcja') || r.pow.includes('hrv2'); };
const odpuszczam = () => !nocMimo() && !grDnia(DZIS) && rapDzis().werdykt === 'odpocznij';
function odpuscTekst() {
  const l = nocPowody(); const t = l.length > 1 ? `${l.slice(0, -1).join(', ')} i ${l.at(-1)}` : l[0];
  return `${t ? `${t[0].toUpperCase()}${t.slice(1)}. ` : 'Wskaźniki z nocy są wyraźnie słabsze. '}Dziś bez treningu, plan poczeka.`;
}

// Bardzo lekkie rzeczy na taki dzień. lez: można też przy początku infekcji
// p = przygotuj, k = kroki, c = co masz czuć, x = uważaj
const NOC_RZECZY = [
  { id: "l-nsdr", n: "Odpoczynek na leżąco bez snu", m: 20, lez: 1, o: "Leżysz i przez 20 minut nic nie robisz. Nie musisz zasnąć. Huberman robi tak po krótkiej nocy i często dopiero wtedy decyduje, czy trenować.", p: "Mata lub łóżko, koc, budzik nastawiony na 20 minut i ciemny, cichy pokój.", k: ["Połóż się na plecach, nogi wyprostuj i lekko rozsuń. Gdy czujesz dół pleców, podłóż poduszkę pod kolana.", "Ręce ułóż obok ciała, zamknij oczy.", "Oddychaj nosem, wydech ma być dłuższy niż wdech.", "Przechodź uwagą po ciele: stopy, łydki, uda, brzuch, dłonie, barki, szczęka, czoło. W każdym miejscu zostań na 2-3 oddechy i rozluźnij mięśnie.", "Gdy odpłyniesz myślami, wróć do miejsca, na którym skończyłeś. Jeśli zaśniesz, też dobrze.", "Po budziku przeciągnij się, przekręć na bok i posiedź minutę, zanim wstaniesz."], c: "Ciężkie, rozluźnione ręce i nogi oraz wolniejszy oddech.", x: "Późnym popołudniem nie leż dłużej niż 30 minut, bo wieczorem trudniej będzie zasnąć." },
  { id: "l-sciana", n: "Odpoczynek z nogami na ścianie", m: 8, lez: 1, o: "Leżysz na plecach, a nogi opierasz pionowo o ścianę. Odciążasz nogi i dół pleców po długim dniu albo wycieczce. To odpoczynek, mięśnie nie pracują.", p: "Wolny kawałek ściany, mata lub koc, cienka poduszka pod głowę.", k: ["Usiądź na podłodze bokiem do ściany, biodrem tuż przy niej.", "Połóż się na plecach i jednocześnie obróć, przenosząc nogi na ścianę.", "Oprzyj pięty o ścianę, kolana mogą być lekko ugięte. Cały dół pleców leży na podłodze.", "Ręce połóż wzdłuż ciała, dłońmi w górę. Zamknij oczy i oddychaj nosem przez 5-8 minut.", "Na koniec ugnij kolana, przekręć się na bok i posiedź pół minuty, zanim wstaniesz."], c: "Lekkie ciągnięcie z tyłu nóg i coraz lżejsze stopy.", x: "Jeśli ciągnie pod kolanami, odsuń biodra od ściany o 10-20 cm. Gdy drętwieją stopy, zejdź wcześniej." },
  { id: "l-balon", n: "Podbijanie balonu", m: 5, o: "Podbijasz balon tak, żeby nie spadł. Rozruszasz ręce, oczy i koordynację prawie bez wysiłku.", p: "Nadmuchany balon i trochę wolnego miejsca.", k: ["Stań swobodnie, stopy na szerokość bioder, kolana lekko ugięte. Łokcie trzymaj blisko ciała.", "Podbijaj balon otwartą dłonią od spodu, lekko, trochę powyżej głowy.", "Przez minutę na zmianę: raz prawa ręka, raz lewa.", "Przez drugą minutę dołóż łokieć i kolano w dowolnej kolejności.", "Na koniec usiądź na krześle i przez minutę podbijaj balon samymi stopami."], c: "Lekkie rozgrzanie barków i skupienie wzroku. Oddech zostaje spokojny.", x: "Odsuń stolik i nie rzucaj się za balonem. Może spaść, zaczynasz od nowa." },
  { id: "l-ksiazka", n: "Oddychanie brzuchem z książką", m: 5, lez: 1, o: "Leżysz na plecach z książką na brzuchu i oddychasz tak, żeby książka się unosiła. Dzięki niej widzisz, czy oddychasz przeponą, a dłuższy wydech uspokaja.", p: "Mata i lekka książka.", k: ["Połóż się na plecach, ugnij kolana, stopy postaw płasko na szerokość bioder.", "Połóż książkę na brzuchu, na wysokości pępka. Ręce ułóż wzdłuż ciała.", "Wdech nosem, licz do 4. Brzuch unosi książkę, klatka prawie się nie rusza.", "Wydech ustami, licz do 6. Książka powoli opada.", "Powtarzaj przez 5 minut, czyli około 30 oddechów."], c: "Ruch brzucha w górę i w dół. Barki i szyja są luźne.", x: "Nie nabieraj powietrza na siłę. Gdy zakręci Ci się w głowie, oddychaj zwyczajnie." },
  { id: "l-alfabet", n: "Krążenie kostką: litery stopą", m: 4, lez: 1, o: "Siedzisz i dużym palcem stopy rysujesz w powietrzu litery. W ten sposób kostka rusza się w każdą stronę, a noga nie dźwiga ciężaru.", p: "Krzesło, najlepiej boso.", k: ["Usiądź prosto na krześle, obie stopy na podłodze.", "Unieś jedną nogę, tak żeby stopa była kilkanaście centymetrów nad podłogą. Kolano trzymaj nieruchomo.", "Dużym palcem rysuj duże, drukowane litery od A do Z. Porusza się tylko stopa w kostce.", "Jeśli noga się męczy, oprzyj łydkę na drugim krześle.", "Po całym alfabecie zmień nogę."], c: "Pracę wokół kostki i z przodu łydki.", x: "Rysuj płynnie, bez szarpania. Gdy łapie skurcz, postaw stopę i zrób przerwę." },
  { id: "l-zmysly", n: "Wolny spacer bez zegarka", m: 15, o: "Spokojne wyjście na powietrze, w którym nie liczysz tempa ani kilometrów. Światło dzienne pomaga też wrócić do zwykłych godzin snu.", p: "Wygodne buty i ubranie na pogodę.", k: ["Zostaw zegarek w domu i wybierz płaską, znaną drogę.", "Idź wyraźnie wolniej niż zwykle, ręce luźno wzdłuż ciała.", "Patrz przed siebie i na boki. Znajdź 5 rzeczy, których wcześniej tu nie zauważyłeś.", "W połowie zatrzymaj się na minutę i policz, ile różnych dźwięków słyszysz.", "Zawróć po 7-8 minutach, żeby cały spacer trwał około kwadransa."], c: "Spokojny oddech. Przez cały czas możesz swobodnie rozmawiać.", x: "Wróć, zanim się zmęczysz. Przy dużej senności nie prowadź samochodu, wyjdź spod domu." },
  { id: "l-zegar", n: "Małe ruchy miednicą na plecach", m: 5, o: "Leżysz na plecach i powoli przechylasz samą miednicę. Ruch ma tylko kilka centymetrów i rozluźnia dół pleców.", p: "Mata.", k: ["Połóż się na plecach, ugnij kolana, stopy na szerokość bioder. Ręce obok ciała.", "Dociśnij dół pleców do podłogi, kość ogonowa lekko się uniesie. To jest godzina 12.", "Przechyl miednicę w drugą stronę, między lędźwiami a podłogą zrobi się mała szpara. To jest godzina 6.", "Przechodź powoli między 12 a 6, razem 8 razy.", "Potem przenoś ciężar z prawego pośladka na lewy, też 8 razy. Na koniec zrób miednicą po 3 pełne kółka w każdą stronę."], c: "Delikatny ruch w dole pleców. Kolana i klatka prawie się nie poruszają.", x: "Ruch ma być mały i bez bólu. Jeśli czujesz ból pleców, przerwij." },
  { id: "l-osemki", n: "Rozluźnianie szyi: ósemki nosem", m: 3, lez: 1, o: "Siedzisz prosto i powoli poruszasz głową tak, jakbyś czubkiem nosa rysował w powietrzu leżącą ósemkę. Rozluźnia kark, który sztywnieje po krótkim śnie i patrzeniu w telefon.", p: "Krzesło z oparciem.", k: ["Usiądź prosto, plecy oprzyj o oparcie, stopy na podłodze. Barki opuść, dłonie połóż na udach.", "Patrz przed siebie i wyobraź sobie ósemkę leżącą na boku, szeroką jak talerz.", "Prowadź nos po tym kształcie: w prawo i w górę, łukiem w dół, przez środek, potem w lewo i w górę, łukiem w dół i znów do środka.", "Jedna ósemka trwa około 6 sekund. Zrób 6, potem 6 w przeciwnym kierunku.", "Na koniec przez pół minuty patrz przez okno na najdalszy punkt."], c: "Lekkie rozciąganie po bokach szyi. Barki się nie poruszają.", x: "Ruch ma być mały, nie odchylaj głowy mocno do tyłu. Przerwij przy zawrotach głowy, bólu albo drętwieniu ręki." },
  { id: "l-boso", n: "Chodzenie boso po różnych powierzchniach", m: 5, o: "Układasz w rzędzie kilka miękkich i twardszych rzeczy, a potem powoli po nich chodzisz. Ćwiczysz stopy i równowagę.", p: "Złożony ręcznik, twarda poduszka, mata i koc. Ułóż je w rzędzie przy ścianie.", k: ["Stań boso na pierwszej rzeczy, jedną ręką możesz dotykać ściany.", "Zrób krok: najpierw połóż piętę, potem całą stopę i dopiero wtedy przenieś ciężar.", "Postój na każdej powierzchni 3 sekundy i poczuj, jak stopa się do niej dopasowuje.", "Dojdź do końca, obróć się i wróć.", "Przejdź całość 4-5 razy."], c: "Pracę drobnych mięśni stopy i kostki, szczególnie na poduszce.", x: "Ręcznik na gładkiej podłodze może się ślizgać, połóż go na macie. Przy słabej równowadze cały czas trzymaj się ściany." },
  { id: "l-recznik", n: "Otwieranie klatki na zwiniętym ręczniku", m: 5, lez: 1, o: "Kładziesz się plecami na cienkim wałku z ręcznika, który leży wzdłuż kręgosłupa. Barki opadają na boki, a klatka się otwiera. Dobre po spaniu w kłębku i po garbieniu się.", p: "Ręcznik kąpielowy zwinięty wzdłuż w wałek grubości 5-6 cm, mata.", k: ["Połóż wałek na macie tak, jak będzie leżał Twój kręgosłup, od głowy do dołu pleców.", "Usiądź tuż przed końcem wałka. Pośladki zostają na podłodze.", "Połóż się powoli, podpierając się rękami. Wałek ma być dokładnie między łopatkami, a głowa też na nim leży.", "Ugnij kolana, stopy postaw płasko. Rozłóż ręce na boki, dłońmi w górę.", "Oddychaj spokojnie przez 3-5 minut. Z każdym wydechem pozwól barkom opaść niżej.", "Żeby wstać, przekręć się na bok i podeprzyj ręką."], c: "Łagodne rozciąganie z przodu klatki i barków. Plecy leżą wygodnie.", x: "Gdy wałek uwiera, zwiń cieńszy. Gdy drętwieją ręce, przysuń je bliżej bioder." },
  { id: "l-skarpety", n: "Zbieranie skarpetek palcami stóp", m: 4, o: "Siedzisz i palcami stopy podnosisz skarpetki z podłogi. Wzmacnia drobne mięśnie, które trzymają łuk stopy.", p: "Krzesło, 6 skarpetek i miska.", k: ["Usiądź boso na krześle. Rozłóż skarpetki przed sobą, miskę postaw obok stopy.", "Połóż stopę na skarpetce i zegnij palce, tak żeby ją złapać.", "Unieś stopę, przenieś skarpetkę nad miskę i rozprostuj palce.", "Zbierz wszystkie 6 jedną stopą, potem wysyp je i powtórz drugą.", "Zrób po 2 rundy na każdą stopę."], c: "Pracę pod spodem stopy i w palcach.", x: "Gdy złapie skurcz, postaw stopę płasko i przez chwilę ją rozmasuj." },
  { id: "l-zwolnione", n: "Powolny ruch całego ciała przy muzyce", m: 4, o: "Stoisz i przez jedną piosenkę bardzo wolno poruszasz rękami i tułowiem. Przypomina tai-chi, ale nie ma tu układu do zapamiętania.", p: "Spokojna piosenka i trochę miejsca.", k: ["Stań szerzej niż biodra, kolana lekko ugięte. Włącz muzykę.", "Przenieś ciężar na lewą nogę i jednocześnie powoli unieś lewą rękę ponad bark. Prawa zostaje niżej.", "Wróć przez środek, obie ręce na wysokości klatki.", "Przenieś ciężar na prawą nogę i unieś prawą rękę. Jedno przejście z boku na bok trwa około 8 sekund.", "Powtarzaj do końca piosenki. Ostatnie pół minuty postój spokojnie, ręce opuszczone."], c: "Lekką pracę nóg i swobodne barki. Oddech się nie przyspiesza.", x: "Bez głębokich skłonów i mocnych skrętów. Przy zawrotach głowy usiądź." },
  { id: "l-pisanie", n: "Rysowanie słabszą ręką", m: 5, lez: 1, o: "Rysujesz prosty przedmiot ręką, którą zwykle nie piszesz. To nie jest trening mięśni, tylko spokojne zajęcie dla głowy na dzień, w którym ciało ma odpocząć.", p: "Kartka, ołówek i kubek postawiony przed Tobą.", k: ["Usiądź wygodnie przy stole, oba przedramiona oprzyj na blacie.", "Weź ołówek do słabszej ręki. Trzymaj go lekko, tak jak do pisania.", "Przez 2 minuty rysuj kubek, powoli i bez odrywania ołówka od kartki.", "Narysuj go drugi raz, ale patrz tylko na kubek, a nie na kartkę.", "Na koniec podpisz rysunek tą samą ręką i dopisz datę."], c: "Skupienie, a po chwili spokojniejszy oddech. Rysunek może być krzywy.", x: "Nie ściskaj ołówka. Gdy męczy się dłoń, odłóż go i rozluźnij palce." },
];
let lekPrzes = 0;
function lekDzis() { const l = nocChory() ? NOC_RZECZY.filter((x) => x.lez) : NOC_RZECZY; const od = (Date.parse(DZIS) / 864e5 + lekPrzes) * NOC.naRaz; return [...Array(NOC.naRaz)].map((_, n) => l[(od + n) % l.length]); }
const lekWiersz = (x) => `<button class="zm lekw" data-a="idzl" data-id="${x.id}">${miniOb(x.id)}<span>${x.n}<small>${roZrob(x.id) ? 'zrobione' : `${x.m} min`}</small></span>${i('dal', 20)}</button>`;
const odpuscKarta = (jest) => `<div class="h" style="font-size:25px">Dziś odpuść trening</div><p class="m" style="margin:6px 0 14px">${odpuscTekst()}</p>${jest ? '' : '<button class="cz kol" data-a="nocnic">Nic dziś nie robię</button>'}<p style="font-weight:600;margin:18px 0 4px">Albo coś bardzo lekkiego</p>${lekDzis().map(lekWiersz).join('')}<div class="nocl"><button data-a="lekinne">Pokaż inne</button><button data-a="nocmimo">Jednak chcę trening</button></div>`;

E.lekkie = () => `<div class="s">${gora('Na zmęczenie')}<p style="margin:0 4px 14px">Na dzień po złej nocy. Wybierz jedną rzecz i zrób ją bez pośpiechu.</p>${NOC_RZECZY.map(lekWiersz).join('')}</div>`;
E.lekkie1 = (id) => { const x = NOC_RZECZY.find((y) => y.id === id); const z = roZrob(id); return `<div class="s">${gora(`${x.m} min`)}${ruchD(id)}<div class="h h1" style="margin:18px 4px 8px;font-size:33px">${x.n}</div><p style="margin:0 4px 16px">${x.o}</p><div class="ka"><h3>Przygotuj</h3><p>${x.p}</p></div><div class="h h2">Jak zrobić</div><ol class="kr">${x.k.map((k, n) => `<li><span class="n">${n + 1}</span><span>${k}</span></li>`).join('')}</ol><div class="ka" style="margin-top:14px"><h3>Co masz czuć</h3><p>${x.c}</p></div><div class="ka"><h3>Uważaj</h3><p>${x.x}</p></div><button class="cz ${z ? '' : 'kol'}" data-a="rozrob" data-id="${id}">${z ? 'Zrobione, cofnij' : 'Zrobione'}</button></div>`; };
Object.assign(ZAKL, { lekkie: 'sila', lekkie1: 'sila' });
const nocWybor = () => { const wl = dzien(DZIS).nocz || []; return `<div class="h" style="font-size:26px;margin:0 4px 6px">Jaka była noc?</div><p class="m" style="margin:0 4px 14px">Zaznacz, co się zgadza. Trener od razu odpuści trening na dziś.</p>${Object.entries(NOC_WYB).map(([k, [t]]) => `<button class="zm" data-a="nocz" data-id="${k}" aria-pressed="${wl.includes(k)}"><span>${t}</span>${wl.includes(k) ? ptak : '<i class="kwa"></i>'}</button>`).join('')}<button class="cz" style="margin-top:16px" data-a="zamark">Gotowe</button>`; };
const nocZapis = (d) => { zapDzien(DZIS, d); dzisId = null; przelicz(); rysuj(true); };
Object.assign(AK, {
  idzl: (d) => idz('lekkie1', d), lekinne: () => { lekPrzes += 1; rysuj(true); },
  nocjak: () => arkusz(nocWybor()),
  nocz: (k) => { const l = dzien(DZIS).nocz || []; nocZapis({ nocz: l.includes(k) ? l.filter((x) => x !== k) : [...l, k], nocmimo: false }); arkusz(nocWybor()); },
  nocmimo: () => { nocZapis({ nocmimo: true }); komunikat('Wrócił trening z planu'); },
  nocnic: () => { zapBez({ ...bezDni(), [DZIS]: 'Odpoczynek' }); komunikat('Zapisane. Odpocznij dziś'); },
});
const nocStBaza = E.baza; E.baza = () => nocStBaza().replace('<label class="szuk">', (x) => `<!--noc-->${x}`).replace(/<\/div>(\s*)<!--noc-->/, (x, s) => `${kaf('idzt', 'lekkie', 'Na zmęczenie', 'Po złej nocy, bardzo lekko', 'mob')}</div>${s}`);

// ===== Raport poranny: same obliczenia, bez ekranu =====
// Porównuje ostatnie noce z własną normą z 6 tygodni. Zwraca werdykt, trend i siłę sygnałów infekcji.
// Przykład: HRV 2 noce o 30% niżej i tętno wyżej o 5 daje werdykt „odpocznij”.
const RaportLicz = (() => {
  const P = {
    normaOd: 3, normaDo: 44, minNocy: 14, minNocyInne: 7, swieza: 2,
    hrvDuzo: 0.75, hrvSrednio: 0.85, hrvNoc: 0.82, tetnoDuzo: 4, tetnoSrednio: 3, oddechDuzo: 2, oddechSrednio: 1, spo2Nizej: 2, spo2Malo: 90,
    senKrotki: 360, senMalo: 390, senDobry: 420, duzoPracy: 1.3, swiezoscMin: -20, mocnyPkt: 60, ciezko: 9,
    trendHrv: 0.05, trendTetno: 1.5, trendSen: 30, infSlaba: 2, infMocna: 3,
  };
  const POLA = ['hrv', 'tetno', 'sen', 'spo2', 'oddech'];
  const WERDYKT = ['mocniej', 'plan', 'lzej', 'odpocznij']; // od najlżejszego do najostrożniejszego

  const dodaj = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const sr = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
  const okno = (noce, d, pole, od, do_) => { const l = []; for (let n = od; n <= do_; n += 1) { const v = (noce[dodaj(d, -n)] || {})[pole]; if (v) { l.push(v); } } return l; };

  function wskaznik(noce, d, pole) {
    const baza = okno(noce, d, pole, P.normaOd, P.normaDo); const min = pole === 'hrv' ? P.minNocy : P.minNocyInne; const norma = baza.length >= min ? sr(baza) : null;
    const odch = norma ? Math.sqrt(sr(baza.map((x) => (x - norma) ** 2))) : null;
    return { teraz: (noce[d] || {})[pole] || null, dwie: okno(noce, d, pole, 0, 1), sr7: sr(okno(noce, d, pole, 0, 6)), nowe: okno(noce, d, pole, 0, 2), stare: okno(noce, d, pole, 3, 6), norma, odch };
  }

  // Zmiana: średnia z 3 ostatnich nocy wobec 4 wcześniejszych
  const zmiana = (w) => (w.nowe.length >= 2 && w.stare.length >= 2 ? sr(w.nowe) - sr(w.stare) : null);
  function trend(w) {
    let p = 0; const h = zmiana(w.hrv); const t = zmiana(w.tetno); const s = zmiana(w.sen);
    if (h !== null) { const u = h / sr(w.hrv.stare); p += u >= P.trendHrv ? 1 : u <= -P.trendHrv ? -1 : 0; }
    if (t !== null) { p += t >= P.trendTetno ? -1 : t <= -P.trendTetno ? 1 : 0; }
    if (s !== null) { p += s >= P.trendSen ? 0.5 : s <= -P.trendSen ? -0.5 : 0; }
    return h === null && t === null ? 'brak' : p >= 1 ? 'rosnie' : p <= -1 ? 'spada' : 'stoi';
  }

  // Punkty tylko za odejście od własnej normy. Sama saturacja z nadgarstka jest za mało dokładna, dlatego daje najwyżej 1 punkt.
  function infekcja(w, slabo) {
    const z = []; let p = 0; const dodajP = (n, k) => { p += n; z.push(k); };
    if (w.hrv.norma && w.hrv.dwie.length === 2) { const u = sr(w.hrv.dwie) / w.hrv.norma; if (u < P.hrvDuzo) { dodajP(2, 'hrv'); } else if (u < P.hrvSrednio) { dodajP(1, 'hrv'); } }
    if (w.tetno.norma && w.tetno.teraz) { const r = w.tetno.teraz - w.tetno.norma; if (r >= P.tetnoDuzo) { dodajP(2, 'tetno'); } else if (r >= P.tetnoSrednio) { dodajP(1, 'tetno'); } }
    if (w.oddech.norma && w.oddech.teraz) { const r = w.oddech.teraz - w.oddech.norma; if (r >= P.oddechDuzo) { dodajP(2, 'oddech'); } else if (r >= P.oddechSrednio) { dodajP(1, 'oddech'); } }
    if (w.spo2.norma && w.spo2.teraz && w.spo2.norma - w.spo2.teraz >= P.spo2Nizej) { dodajP(1, 'spo2'); }
    if (slabo) { dodajP(1, 'samopoczucie'); }
    return { p, z, stan: p >= P.infMocna && z.length >= 2 ? 'mocny' : p >= P.infSlaba ? 'slaby' : 'brak' };
  }

  // d: dzień raportu; f: { swiezosc, min7, zwykle }; o: { zlaNoc, poSluzbie, sluzba, pktWczoraj, ciezkie, slabo, stan }
  function licz(d, noce, f, o) {
    const jest = (x) => { const n = noce[x] || {}; return n.hrv || n.tetno; };
    const a = [...Array(P.swieza + 1)].map((_, n) => dodaj(d, -n)).find(jest) || null; const dzis = a === d;
    const w = Object.fromEntries(POLA.map((k) => [k, wskaznik(noce, a || d, k)])); const inf = infekcja(w, o.slabo);
    const duzo = f.zwykle > 0 && f.min7 > f.zwykle * P.duzoPracy; const senD = (noce[d] || {}).sen || null; const pow = []; let v = 1;
    const co = (n, k) => { v = Math.max(v, n); pow.push(k); };

    if (inf.stan === 'mocny') { co(3, 'infekcja'); } else if (inf.z.includes('hrv') && sr(w.hrv.dwie) < w.hrv.norma * P.hrvDuzo) { co(3, 'hrv2'); } else if (inf.stan === 'slaby') { co(2, 'infekcja'); }
    if (dzis && w.hrv.norma && w.hrv.teraz && w.hrv.teraz < w.hrv.norma * P.hrvNoc && !pow.includes('hrv2')) { co(2, 'hrv1'); }
    if (o.zlaNoc) { co(3, 'zlanoc'); }
    if (senD && senD < P.senKrotki) { co(2, 'sen'); }
    // Słabszy tydzień się nie liczy, gdy ostatnia noc wróciła do normy i trend rośnie
    const tr = trend(w); const powrot = dzis && tr === 'rosnie' && w.hrv.norma && w.hrv.teraz >= w.hrv.norma;
    if (!powrot && w.hrv.norma && w.hrv.sr7 < w.hrv.norma - 0.5 * w.hrv.odch) { co(2, 'dolek'); }
    if (f.swiezosc !== null && f.swiezosc <= P.swiezoscMin) { co(2, 'zmeczenie'); }
    if (o.ciezkie) { co(2, 'ciezkie'); }
    // Starsza, prostsza ocena poranka steruje zamianą treningu, więc raport nie może być od niej śmielszy
    if (o.stan === 'alarm') { co(3, 'hrv2'); } else if (['noc', 'zmeczenie', 'dolek'].includes(o.stan) && v < 2 && !powrot) { co(2, o.stan === 'noc' ? 'hrv1' : o.stan); }

    const dobrze = dzis && w.hrv.norma && w.hrv.teraz >= w.hrv.norma && senD >= P.senDobry && (f.swiezosc === null || f.swiezosc >= 0);
    if (v === 1 && dobrze && tr !== 'spada' && !duzo && !o.sluzba && !o.poSluzbie && !inf.p) { v = 0; }
    return { d, noc: a, dzis, w, inf, trend: tr, powrot: !!powrot, duzo, sen: senD, pow: [...new Set(pow)], werdykt: WERDYKT[v], spo2Malo: w.spo2.nowe.length === 3 && sr(w.spo2.nowe) < P.spo2Malo };
  }
  // ----- Dłuższy trend: ostatnie 2 tygodnie wobec 4 wcześniejszych -----
  const D = { nowe: 14, dni: 42, minNowe: 8, minStare: 14, hrv: 0.05, tetno: 1.5, sen: 20 };
  function dlugi(d, noce) {
    const jeden = (pole) => {
      const a = okno(noce, d, pole, 0, D.nowe - 1); const b = okno(noce, d, pole, D.nowe, D.dni - 1); if (a.length < D.minNowe || b.length < D.minStare) { return null; }
      const r = sr(a) - sr(b); const prog = pole === 'hrv' ? D.hrv * sr(b) : D[pole]; return { teraz: sr(a), przed: sr(b), kier: r >= prog ? 1 : r <= -prog ? -1 : 0 };
    };
    const w = { hrv: jeden('hrv'), tetno: jeden('tetno'), sen: jeden('sen') }; const p = (w.hrv ? w.hrv.kier : 0) - (w.tetno ? w.tetno.kier : 0);
    return { ...w, stan: !w.hrv && !w.tetno ? 'brak' : p > 0 ? 'rosnie' : p < 0 ? 'spada' : 'stoi' };
  }

  // ----- Prognoza HRV: co dobę połowa drogi do normy, po bardzo ciężkim dniu niżej -----
  // Sprawdzone na 112 nocach: średni błąd 6 do 7 ms. Przedłużanie linii trendu myliło się bardziej (7 do 13 ms).
  const G = { powrot: 0.5, ciezkiPkt: 100, ciezkiSpadek: 4.5, minProb: 4, okno: 90, maksSpadek: 12, czesc: 0.8 };
  // pkt(d): punkty treningu danego dnia. Spadek po ciężkim dniu liczę z własnych nocy, gdy jest ich dość.
  function reakcja(d, noce, pkt) {
    const l = [];
    for (let n = 1; n <= G.okno; n += 1) {
      const x = dodaj(d, -n); const po = (noce[dodaj(x, 1)] || {}).hrv; const b = okno(noce, x, 'hrv', 0, 13); if (pkt(x) >= G.ciezkiPkt && po && b.length >= D.minNowe) { l.push(sr(b) - po); }
    }
    return l.length >= G.minProb ? Math.max(0, Math.min(G.maksSpadek, sr(l))) : G.ciezkiSpadek;
  }
  function naprzod(noce, a, ile, pkt, spadek) {
    const b = okno(noce, a, 'hrv', 0, D.dni - 1); const st = (noce[a] || {}).hrv; if (!st || b.length < P.minNocy) { return null; }
    const norma = sr(b); const w = []; let h = st;
    for (let n = 1; n <= ile; n += 1) { h = norma + (h - norma) * G.powrot; const c = pkt(dodaj(a, n - 1)) >= G.ciezkiPkt ? spadek : 0; h -= c; w.push(h); }
    return w;
  }
  function prognoza(d, noce, ile, pkt) {
    const spadek = reakcja(d, noce, pkt); const w = naprzod(noce, d, ile, pkt, spadek); if (!w) { return null; }
    const bl = []; for (let n = ile; n <= G.okno; n += 1) { const a = dodaj(d, -n); const p = naprzod(noce, a, ile, pkt, spadek); if (p) { p.forEach((v, k) => { const r = (noce[dodaj(a, k + 1)] || {}).hrv; if (r) { bl.push(Math.abs(v - r)); } }); } }
    bl.sort((x, y) => x - y); return { w: w.map((v, k) => ({ d: dodaj(d, k + 1), hrv: v })), spadek, blad: bl.length >= P.minNocy ? bl[Math.floor(bl.length * G.czesc)] : 10 };
  }
  return { licz, dodaj, dlugi, prognoza, P };
})();
if (typeof module !== 'undefined') { module.exports = RaportLicz; }

// ===== Raport poranny: trend zdrowia z ostatnich nocy i rada na dziś =====
// Liczy raport-licz.js. Zastępuje na Dziś karty „Na początek dnia” i „Dziś lżej”; pełna lista rad zostaje pod „Więcej”.
const RAP_OD = 4; // od tej godziny zaczyna się nowy dzień
const RAP_DNI = 7;
const RAP_NAPRZOD = 2; // na tyle dni do przodu sprawdzam świeżość z planu
const RAP_ZMIANA = 3; // mniejsza różnica świeżości to jeszcze nie zmiana
const RAP_WER = { mocniej: 'Możesz zrobić więcej', plan: 'Trening z planu', lzej: 'Dziś lżej', odpocznij: 'Dziś odpocznij' };
const RAP_TREND = { rosnie: 'poprawia się', stoi: 'bez zmian', spada: 'pogarsza się', brak: 'za mało nocy' };
const RAP_INF = { brak: 'brak sygnałów', slaby: 'słaby sygnał', mocny: 'wyraźny sygnał' };
const RAP_WSK = [['hrv', 'HRV w nocy', 'ms', -1], ['tetno', 'Tętno spoczynkowe', '', 1], ['sen', 'Sen', 'h', -1], ['spo2', 'Saturacja', '%', -1], ['oddech', 'Oddech w nocy', '/min', 1]];
const RAP_PROG = { hrv: 0.1, tetno: 0.075, sen: 0.12, spo2: 0.02, oddech: 0.08 }; // od jakiej różnicy wobec normy piszę „niżej” lub „wyżej”
const ciezkieDwa = () => { const l = ocenyOd(dd(DZIS, -RAP_DNI)).filter((x) => x.r).slice(-2); return l.length === 2 && l.every((x) => x.r >= CIEZKO); };
const slD = (iso) => !!(KAL[iso] && KAL[iso].sl);

const rapDzis = () => RaportLicz.licz(DZIS, DANE.NOCE, { swiezosc: PRZEB.length ? PRZEB.at(-1).swiezosc : null, min7: RANO.min7, zwykle: RANO.zwykle }, { zlaNoc: nocZla(), poSluzbie: slD(dd(DZIS, -1)), sluzba: slD(DZIS), ciezkie: ciezkieDwa(), slabo: forma === 'slabo', stan: RANO.stan });

// Jedna ocena w całej aplikacji: procent gotowości i dobór treningu idą za raportem
const RAP_SUFIT = { odpocznij: SUFIT.alarm, lzej: SUFIT.noc };
const stPrzeliczR = przelicz; przelicz = function () { stPrzeliczR(); if (RANO.stan === 'dolek' && rapDzis().powrot) { RANO.stan = 'dobrze'; } };
if (RANO.stan === 'dolek' && rapDzis().powrot) { RANO.stan = 'dobrze'; }
const stGotP = gotP; gotP = function () { const g = stGotP(); const s = RAP_SUFIT[rapDzis().werdykt]; return s === undefined || g.p <= s ? g : { ...g, p: s, sufit: true }; };

const rapLiczba = (k, v) => (k === 'sen' ? hm(v) : k === 'oddech' ? prz(Math.round(v * 10) / 10) : String(Math.round(v)));

// Co widać w danych: najpierw najważniejszy powód, potem okoliczności z ostatnich dni
function rapOpis(r) {
  const w = r.w; const h = w.hrv; const o = []; const zn = r.inf.z; const n2 = h.dwie.length ? Math.round(srG(h.dwie)) : 0; const norma = Math.round(h.norma);
  if (!r.noc) { return ['Od trzech dni nie mam danych z nocy, więc nie ocenię trendu. Sprawdź, czy zegarek zsynchronizował się z Garmin Connect, i pociągnij ekran w dół.']; }
  if (!r.dzis) { o.push(`Zegarek nie przesłał jeszcze tej nocy, oceniam po nocy z ${dataS(r.noc)}. Po synchronizacji pociągnij ekran w dół.`); }

  if (r.pow.includes('infekcja')) {
    const l = [zn.includes('hrv') && `HRV z dwóch nocy to ${n2} przy normie ${norma}`, zn.includes('tetno') && `tętno spoczynkowe ${w.tetno.teraz} przy normie ${Math.round(w.tetno.norma)}`, zn.includes('oddech') && `oddech ${rapLiczba('oddech', w.oddech.teraz)} przy normie ${rapLiczba('oddech', w.oddech.norma)}`, zn.includes('spo2') && `saturacja ${Math.round(w.spo2.teraz)}% przy normie ${Math.round(w.spo2.norma)}%`, zn.includes('samopoczucie') && 'słabe samopoczucie'].filter(Boolean).join(', ');
    o.push(`${l[0].toUpperCase()}${l.slice(1)}. ${r.inf.stan === 'mocny' ? 'Kilka wskaźników naraz odeszło od normy, tak bywa na początku infekcji.' : 'Może to być początek infekcji albo zwykłe zmęczenie, rozstrzygną następne noce.'}`);
  } else if (r.pow.includes('hrv2')) { o.push(`Od dwóch nocy HRV jest dużo niżej, średnio ${n2} przy normie ${norma}. Przyczyną może być infekcja, alkohol, stres albo ciężkie dni.`); } else if (r.pow.includes('hrv1')) { o.push(`HRV spadło w nocy do ${h.teraz} przy normie ${norma}. Jedna taka noc nie zmienia planu na tydzień, dziś wystarczy mniej.`); } else if (r.pow.includes('dolek')) { o.push(`Średnie HRV z tygodnia to ${Math.round(h.sr7)} przy normie ${norma}, więc organizm nie odrobił jeszcze ostatnich dni.`); } else if (r.powrot) { o.push(`HRV wróciło do normy, dziś ${h.teraz}. Poprzednie noce były słabsze, ale masz to już za sobą.`); } else if (h.norma && h.teraz) { o.push(`HRV ${h.teraz} mieści się blisko Twojej normy ${norma}${w.tetno.teraz && !zn.includes('tetno') ? `, tętno spoczynkowe ${w.tetno.teraz} też jest w porządku` : ''}.`); } else if (!h.norma) { o.push('Mam jeszcze za mało nocy, żeby policzyć Twoją normę HRV.'); }

  if (r.pow.includes('zlanoc')) { o.push(odpuscTekst()); } else if (r.sen && r.sen < RaportLicz.P.senKrotki) { o.push(`Spałeś tylko ${hm(r.sen)} h${slD(dd(DZIS, -1)) ? ', na służbie' : ''}.`); }
  if (r.pow.includes('ciezkie')) { o.push('Dwa ostatnie treningi oceniłeś jako bardzo ciężkie.'); }
  if (r.pow.includes('zmeczenie')) { o.push(`Świeżość ${PRZEB.at(-1).swiezosc}, zmęczenie z ostatnich dni jest duże.`); } else if (r.duzo) { o.push(`W siedem dni ćwiczyłeś ${Forma.godz(RANO.min7)}, a zwykle ${Forma.godz(RANO.zwykle)}.`); }
  return o;
}

// Dokąd to idzie: świeżość dziś i za dwa dni, liczona z planu
function rapDalej(r) {
  const a = PRZEB.length ? PRZEB.at(-1).swiezosc : null; const dz = dd(DZIS, RAP_NAPRZOD); const b = PRG[dz] ? PRG[dz].swiezosc : null; if (a === null || b === null) { return ''; }
  if (r.werdykt === 'odpocznij') { return 'Najwięcej powie następna noc. Jeśli wskaźniki zostaną nisko, jutro też odpocznij.'; }
  const kiedy = DNP[nrD(dz)].toLowerCase(); const z = `(${DNP[nrD(dz)].toLowerCase()}: ${zPlusem(b)}, teraz ${zPlusem(a)})`;
  if (b - a >= RAP_ZMIANA) { return `Przy tym planie świeżość wzrośnie w ciągu dwóch dni ${z}, więc wskaźniki mają szansę iść w górę.`; }
  if (a - b >= RAP_ZMIANA && b >= 0) { return `Najbliższe dwa dni planu trochę obniżą świeżość ${z}, ale zostanie na plusie.`; }
  if (a - b >= RAP_ZMIANA) { return `Najbliższe dwa dni planu obniżą świeżość ${z}, więc kolejne noce mogą być trochę słabsze.`; }
  return `Plan na najbliższe dwa dni utrzyma świeżość na podobnym poziomie ${z}.`;
}

// Rady: co zrobić i czego nie robić, zależnie od werdyktu i rodzaju treningu
function rapRady(r) {
  const tak = []; const nie = []; const d = KAL[DZIS]; const id = polecany(); const t = T[id]; const plan = d && d.p[0]; const zrobione = !!(GDN[DZIS] || []).length; const wolne = bezT(DZIS); const wer = r.werdykt; const chory = r.pow.includes('infekcja') || r.pow.includes('hrv2'); let nowy = null;
  const cel = PRS[2]; const sila = t && t.cw && t.r !== 'mob';

  if (chory) { tak.push('Sprawdź gardło i temperaturę. Przy gorączce, bólu w klatce albo duszności zrezygnuj z ruchu i skontaktuj się z lekarzem.'); }
  if (zrobione) { tak.push('Dzisiejszy trening jest już zrobiony. Zjedz porządny posiłek i pij regularnie do wieczora.'); } else if (wolne) { tak.push('Masz dziś dzień bez treningu. Wystarczy pół godziny spokojnego spaceru.'); } else if (r.pow.includes('zlanoc') && !chory) { tak.push('Odeśpij, jeśli możesz. Drzemka do 30 minut i nie później niż po południu, żeby nie zepsuć następnej nocy.', 'Gdy chcesz się poruszać, wybierz jedną lekką rzecz z karty „Trening na dziś”.'); } else if (wer === 'odpocznij') { tak.push('Zamiast treningu wybierz spokojny spacer, 20 do 30 minut, jeśli czujesz się na siłach.'); } else if (wer === 'lzej') {
    if (id !== plan) { tak.push(`Zamiast „${T[plan].n}” zrób „${t.n}”, ${t.min} min.`); } else { nowy = grDnia(DZIS) ? null : lzejszy(d); tak.push(sila ? `„${t.n}” zrób o jedną serię krócej i kończ każdą z zapasem 3 powtórzeń.` : t.r === 'mob' ? `„${t.n}”, ${t.min} min, to dobry wybór na dziś.` : `„${t.n}” zrób spokojnie, z tętnem do ${cel}, i skróć o jedną trzecią.`); }
  } else { tak.push(`„${t.n}”, ${t.min} min, według planu.${wer === 'mocniej' && t.r !== 'mob' ? ` Jeśli masz ochotę, dołóż ${sila ? 'jedną serię w dwóch ćwiczeniach' : '10 minut w spokojnym tempie'}.` : ''}`); }

  if (slD(DZIS)) { tak.push('Dziś służba, więc zostaw siły na wyjazdy i ćwicz tylko przy spokojnym dniu.'); } else if (slD(dd(DZIS, -1))) { tak.push('Jesteś po służbie. Najpierw odeśpij, ćwicz dopiero po południu.'); }
  if (r.sen && r.sen < RaportLicz.P.senDobry) { tak.push(`Połóż się dziś wcześniej, ta noc dała Ci ${hm(r.sen)} h.`); }

  if (r.pow.includes('zlanoc') && !chory) { nie.push('Bez siły, interwałów, sauny i morsowania. Wróć do planu po dobrej nocy.'); } else if (wer === 'odpocznij') { nie.push('Bez siły, interwałów, sauny i morsowania, dopóki wskaźniki nie wrócą do normy.'); } else if (wer === 'lzej') { nie.push('Bez interwałów i ciężkich serii, przełóż je na dzień po dobrej nocy.'); } else if (wer === 'plan' && !zrobione) { nie.push(r.duzo ? 'Nie dokładaj nic ponad plan, ostatni tydzień był dłuższy niż zwykle.' : r.trend === 'spada' ? 'Nie dokładaj nic ponad plan, bo ostatnie noce są coraz słabsze.' : 'Nie nadrabiaj opuszczonych treningów, plan na dziś wystarczy.'); }
  if (r.spo2Malo) { nie.push('Saturacja od trzech nocy jest poniżej 90%. Czujnik na nadgarstku bywa niedokładny, ale jeśli to się powtarza, powiedz o tym lekarzowi.'); }
  return { tak: tak.slice(0, 4), nie, nowy: nowy && nowy !== id ? nowy : null };
}

// Siedem ostatnich nocy, przerywana linia to własna norma
function rapWykres(k, w, d) {
  const l = [...Array(RAP_DNI)].map((_, n) => (DANE.NOCE[dd(d, n - RAP_DNI + 1)] || {})[k] || null); const pelne = l.filter(Boolean); if (pelne.length < 2) { return '<span></span>'; }
  const og = [...pelne, ...(w.norma ? [w.norma] : [])]; const a = Math.min(...og); const b = Math.max(...og); const roz = Math.max(b - a, a * 0.04); const y = (v) => 26 - ((v - a) / roz) * 22; const x = (n) => 2 + n * 12; const pkt = l.map((v, n) => (v ? `${x(n)},${y(v).toFixed(1)}` : null)); const ost = pkt.filter(Boolean).at(-1).split(',');
  return `<svg viewBox="0 0 76 30" aria-hidden="true">${w.norma ? `<line x1="0" x2="76" y1="${y(w.norma)}" y2="${y(w.norma)}" stroke="var(--m)" stroke-width="1" stroke-dasharray="3 3"/>` : ''}<polyline points="${pkt.filter(Boolean).join(' ')}" fill="none" stroke="var(--akc)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${ost[0]}" cy="${ost[1]}" r="3.500" fill="var(--akc)"/></svg>`;
}
function rapWsk(r) {
  return RAP_WSK.map(([k, n, j, zly]) => {
    const w = r.w[k]; if (!w.teraz) { return ''; }
    const u = w.norma ? w.teraz / w.norma - 1 : 0; const st = !w.norma ? 'zbieram dane do normy' : Math.abs(u) < RAP_PROG[k] ? `w normie, zwykle ${rapLiczba(k, w.norma)}` : `${u < 0 ? 'niżej' : 'wyżej'}, zwykle ${rapLiczba(k, w.norma)}`; const zle = w.norma && Math.abs(u) >= RAP_PROG[k] && Math.sign(u) === zly;
    return `<div class="rw"><span><b>${n}</b><small class="${zle ? 'zle' : ''}">${st}</small></span>${rapWykres(k, w, r.noc)}<span class="dl">${rapLiczba(k, w.teraz)}<small style="display:inline;font-size:14px"> ${j}</small></span></div>`;
  }).join('');
}

function rapTresc() {
  const r = rapDzis(); const { tak, nie, nowy } = rapRady(r); const chory = r.pow.includes('infekcja') || r.pow.includes('hrv2'); const zm = r.pow.some((x) => ['zmeczenie', 'ciezkie'].includes(x)) || (!chory && r.pow.includes('dolek')) ? 'duże' : r.duzo ? 'pracowity tydzień' : 'w normie';
  return `<div class="h wer ${r.werdykt}">${RAP_WER[r.werdykt]}</div><p>${rapOpis(r).join(' ')}</p>
  <div class="rst"><span><small>Trend</small><b>${RAP_TREND[r.trend]}</b></span><span><small>Infekcja</small><b>${r.noc ? RAP_INF[r.inf.stan] : 'brak danych'}</b></span><span><small>Zmęczenie</small><b>${zm}</b></span></div>
  ${rapWsk(r)}<h4>Zrób</h4><ul class="ocl ok">${tak.map((x) => `<li>${x}</li>`).join('')}</ul>${nie.length ? `<h4>Odpuść</h4><ul class="ocl uw">${nie.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
  ${nowy ? `<button class="cz kol" style="margin-top:14px" data-a="lzej" data-id="${nowy}">Zamień na: ${T[nowy].n.toLowerCase()}, ${T[nowy].min} min</button>` : ''}<p class="m" style="margin-top:14px;font-size:15px">${rapDlugo()} ${rapDalej(r)}</p>${RaportLicz.dlugi(DZIS, DANE.NOCE).stan === 'brak' ? '' : `<button class="zm" style="margin-top:10px" data-a="raptrend"><span>Trend z 6 tygodni i prognoza</span>${i('dal', 20)}</button>`}`;
}
const rapRano = () => GODZ() >= RAP_OD && GODZ() < WIECZOR;
AK.raporan = () => { arkusz(`<div class="rap" style="margin:0 4px"><p class="m">Raport poranny</p>${rapTresc()}</div><button class="cz" style="margin-top:20px" data-a="zamark">Zamknij</button>`); };
const stLzejZ = AK.lzej; AK.lzej = (id) => { $('#ark').innerHTML = ''; stLzejZ(id); };

// „Dziś lżej” i „Na początek dnia” są teraz w raporcie; z karty trenera zostają podsumowania i przyciski
lzejKarta = () => '';
const stKartaR = kartaTrener;
kartaTrener = function () {
  const h = stKartaR(); const k = h.indexOf('<h3>Na początek dnia'); if (k < 0) { return h; }
  if (GODZ() >= WIECZOR) { return h.slice(h.indexOf('<div class="ka trd">', k)); }
  const p = h.match(/<button class="zm"[\s\S]*?<\/button>/g); return p ? `<div class="ka trd">${p.join('')}</div>` : '';
};
const stDzisR = E.dzis;
E.dzis = () => {
  const h = stDzisR(); const cel = '<div class="ka"><h3>Trening na dziś'; if (GODZ() < RAP_OD) { return h; }
  if (!rapRano()) { return h.replace(cel, () => `<button class="zm" style="margin-bottom:14px" data-a="raporan"><span>Raport poranny<small>${RAP_WER[rapDzis().werdykt]}</small></span>${i('dal', 20)}</button>${cel}`); }
  // W telefonie raport stoi od razu pod paskiem tygodnia, na komputerze nad treningiem. „Regeneracja” ma te same liczby, więc wraca po 15:00.
  const kaf = teWej(); const gdzie = !KOMP() && h.includes(kaf) ? kaf : cel;
  return h.replace(regen(), '').replace(/(<div class="op"><div class="h">[^<]*<\/div>)<p>[\s\S]*?<\/p>/, '$1').replace(gdzie, () => `<div class="ka rap"><h3>Raport poranny<button data-a="podsum" data-id="${DZIS}">Więcej</button></h3>${rapTresc()}</div>${gdzie}`);
};

// ===== Dłuższy trend, prognoza i propozycje ruchu na kolejne dni =====
const RUCH_DNI = DNI_NAJ - 1;
const RUCH_SILA = { mob: 0, baza: 1, sila: 2, dlugi: 2, mocny: 3 }; // jak bardzo obciąża dany rodzaj treningu
const RUCH_NA = ['odpoczynek i rozciąganie', 'lekki ruch', 'zwykły trening', 'mocny trening'];
const RUCH_LEKKIE = { rower: 'trenlekko', bieg: 'bieg', mob: 'spacer' }; // lekkie formy na dni wolne
const RUCH_LEKKIE_SL = ['marsz', 'mob']; // to samo na służbie
const RUCH_WSTECZ = 10;
const SWIEZ_NISKO = -10;
const ruchPkt = (iso) => (GDN[iso] && GDN[iso].length ? sumaP(GDN[iso], 'pkt') : iso < DZIS || !KAL[iso] || bezT(iso) ? 0 : KAL[iso].p.reduce((s, id) => s + pktPlan(id), 0));

function rapDlugo() {
  return { rosnie: 'Ostatnie dwa tygodnie są lepsze niż cztery poprzednie.', spada: 'Ostatnie dwa tygodnie są słabsze niż cztery poprzednie.', stoi: 'Ostatnie dwa tygodnie są podobne do czterech poprzednich.', brak: '' }[RaportLicz.dlugi(DZIS, DANE.NOCE).stan];
}

// Najrzadsza ostatnio lekka forma, żeby ruch był różnorodny
function lekkaForma(sl, uzyte) {
  if (sl) { return RUCH_LEKKIE_SL[0]; }
  const min = Object.fromEntries(Object.keys(RUCH_LEKKIE).map((k) => [k, uzyte.filter((x) => x === k).length * 60])); for (let n = 0; n < RUCH_WSTECZ; n += 1) { (GDN[dd(DZIS, -n)] || []).forEach((g) => { if (min[g.ik] !== undefined) { min[g.ik] += g.min; } }); }
  return RUCH_LEKKIE[Object.keys(min).sort((a, b) => min[a] - min[b])[0]];
}

// Dla każdego dnia: na co będzie siła i czy plan do tego pasuje. Plan zmienia dopiero dotknięcie przycisku.
function rapRuch() {
  const r = rapDzis(); const f = PRZEB.at(-1); if (!f) { return {}; }
  const dl = RaportLicz.dlugi(DZIS, DANE.NOCE).stan; const pr = r.dzis ? RaportLicz.prognoza(DZIS, DANE.NOCE, RUCH_DNI, ruchPkt) : null; const w = {}; const uzyte = [];
  let k = f.kondycja; let z = f.zmeczenie; let pkt = ruchPkt(DZIS); let ciezko = pkt >= MOCNY_PKT;
  for (let n = 1; n <= RUCH_DNI; n += 1) {
    const iso = dd(DZIS, n); const d = KAL[iso]; k += (pkt - k) / 42; z += (pkt - z) / 7; if (!d) { break; }
    const sw = k - z; let na = 3; let pow = 'organizm powinien być wypoczęty'; const ogr = (x, t) => { if (x < na) { na = x; pow = t; } };
    if (d.sl) { ogr(2, 'służba, zostaw siły na wyjazdy'); } if (dl === 'spada') { ogr(2, 'ostatnie dwa tygodnie są słabsze'); } if (sw < 0) { ogr(2, 'zmęczenie jeszcze nie zeszło'); }
    if (sw <= SWIEZ_NISKO) { ogr(1, 'dużo zmęczenia z ostatnich dni'); } if (slD(dd(iso, -1))) { ogr(1, 'dzień po służbie'); } if (ciezko) { ogr(1, 'dzień wcześniej mocny trening'); } const tylkoNoc = r.pow.includes('zlanoc') && !nocChory(); if (tylkoNoc && n === 1) { ogr(1, 'najpierw odeśpij ostatnią noc'); } if (r.werdykt === 'odpocznij' && !tylkoNoc && n <= 2) { ogr(n - 1, 'najpierw wskaźniki muszą wrócić do normy'); } if (r.werdykt === 'lzej' && n === 1) { ogr(2, 'dzisiejsze wskaźniki są słabsze'); }

    const id = d.p[0]; const staly = !d.p.length || bezT(iso) || grDnia(iso) || !!(starty || []).find((s) => s.d === iso || s.data === iso); let nowy = null;
    if (!staly && RUCH_SILA[T[id].r] > na) { nowy = na === 0 ? (d.sl ? 'mob' : 'spacer') : [d.k, d.z].find((x) => x && T[x].r === 'baza' && na === 1 && T[x].min >= 20 && T[x].min <= 60) || (na >= 2 && [d.z, d.k].find((x) => x && RUCH_SILA[T[x].r] === 2)) || lekkaForma(d.sl, uzyte); }
    const wyk = nowy || id; if (wyk) { uzyte.push(IKT(wyk)); } const hp = pr && pr.w[n - 1]; w[iso] = { na, pow, nowy, hrv: hp && Math.round(hp.hrv) };
    pkt = nowy ? pktPlan(nowy) : ruchPkt(iso); ciezko = pkt >= MOCNY_PKT;
  }
  // Siła chroni plecy i kolana: gdy przez tydzień jej nie było i nie ma jej w planie, wstawiam ją w najlepszy dzień
  const byla = [...Array(7)].some((_, n) => (GDN[dd(DZIS, -n)] || []).some((g) => g.ik === 'sila')); const bedzie = [DZIS, ...Object.keys(w)].some((iso) => ((w[iso] && w[iso].nowy ? [w[iso].nowy] : KAL[iso] ? KAL[iso].p : [])).some((id) => IKT(id) === 'sila'));
  if (!byla && !bedzie) { const iso = Object.keys(w).find((x) => w[x].na >= 2 && !w[x].nowy && !KAL[x].sl && KAL[x].p.length && !bezT(x) && !grDnia(x) && RUCH_SILA[T[KAL[x].p[0]].r] <= 1); if (iso) { w[iso].nowy = 'siladom'; w[iso].pow = 'a od tygodnia nie ćwiczyłeś siły'; } }
  return w;
}
AK.ruchzm = (iso, b) => { const d = KAL[iso]; const st = d.p[0]; d.p = [b.dataset.n]; d.z = st; dopasuj(d); odswiez(); komunikat(`Zmienione: ${T[d.p[0]].n.toLowerCase()}`); };

// Prognoza i propozycja dopisane do każdego dnia w istniejącej karcie
const stNajb = najblizsze;
najblizsze = function (od, ile, tyt) {
  const h = stNajb(od, ile, tyt); if (od !== dd(DZIS, 1)) { return h; }
  const w = rapRuch(); const [glowa, ...dni] = h.split('<div class="nd">'); let jest = false;
  const nowe = dni.map((t, n) => { const x = w[dd(od, n)]; if (!x) { return t; } if (x.hrv) { jest = true; }
    const op = `<p class="ndo"><b>Siły na ${RUCH_NA[x.na]}</b>, ${x.pow}.${x.hrv ? ` HRV około ${x.hrv}.` : ''}</p>`; const zm = x.nowy ? `<button class="ndz" data-a="ruchzm" data-id="${dd(od, n)}" data-n="${x.nowy}"><span>Proponuję „${T[x.nowy].n}”, ${T[x.nowy].min} min</span><b>Zamień</b></button>` : '';
    return t.replace('<div class="ndt">', () => `${op}<div class="ndt">`).replace(/(<button class="ndp"|<\/div>(?:<\/div>)?\s*$)/, (y) => `${zm}${y}`); });
  const stopka = jest ? '<p class="m" style="font-size:14px;margin-top:8px">HRV to szacunek z Twoich nocy i planu. Im dalej, tym mniej pewny, rano liczę od nowa.</p>' : '';
  return [glowa, ...nowe].join('<div class="nd">').replace(/<\/div>\s*$/, () => `${stopka}</div>`);
};

// Sześć tygodni na wykresie: cienka linia to noce, gruba to średnia z 7 nocy, przerywana to prognoza
function trendWykres(k, n, j) {
  const W = 330; const H = 96; const dni = [...Array(42)].map((_, q) => dd(DZIS, q - 41)); const v = (d) => (DANE.NOCE[d] || {})[k] || null; const pel = dni.map(v).filter(Boolean); if (pel.length < 14) { return ''; }
  const pr = k === 'hrv' ? RaportLicz.prognoza(DZIS, DANE.NOCE, RUCH_DNI, ruchPkt) : null; const og = [...pel, ...(pr ? pr.w.flatMap((x) => [x.hrv - pr.blad, x.hrv + pr.blad]) : [])]; const a = Math.min(...og); const b = Math.max(...og); const x = (q) => (q / 45) * W; const y = (z) => H - 4 - ((z - a) / Math.max(1, b - a)) * (H - 8);
  const sr7 = dni.map((d, q) => { const l = [...Array(7)].map((_, m) => v(dd(d, -m))).filter(Boolean); return l.length >= 4 ? `${x(q).toFixed(1)},${y(srG(l)).toFixed(1)}` : null; }).filter(Boolean); const noce = dni.map((d, q) => (v(d) ? `${x(q).toFixed(1)},${y(v(d)).toFixed(1)}` : null)).filter(Boolean);
  const pas = pr ? `<polygon points="${[...pr.w.map((p, q) => `${x(42 + q)},${y(p.hrv + pr.blad)}`), ...pr.w.map((p, q) => `${x(42 + q)},${y(p.hrv - pr.blad)}`).reverse()].join(' ')}" fill="var(--akc)" opacity=".16"/><polyline points="${noce.at(-1)} ${pr.w.map((p, q) => `${x(42 + q)},${y(p.hrv)}`).join(' ')}" fill="none" stroke="var(--akc)" stroke-width="2" stroke-dasharray="3 4"/>` : '';
  const l = RaportLicz.dlugi(DZIS, DANE.NOCE)[k]; const li = (z) => rapLiczba(k, z);
  return `<div class="trw"><h4>${n}</h4>${l ? `<p>Ostatnie 2 tygodnie ${li(l.teraz)}${j}, wcześniejsze 4 tygodnie ${li(l.przed)}${j}.</p>` : ''}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${n}, 6 tygodni, od ${li(Math.min(...pel))} do ${li(Math.max(...pel))}${j}">${pas}<polyline points="${noce.join(' ')}" fill="none" stroke="var(--m)" stroke-width="1" opacity=".6"/><polyline points="${sr7.join(' ')}" fill="none" stroke="var(--akc)" stroke-width="3" stroke-linejoin="round"/></svg><p class="m">Najniżej ${li(Math.min(...pel))}, najwyżej ${li(Math.max(...pel))}${j}.</p></div>`;
}
AK.raptrend = () => {
  const pr = RaportLicz.prognoza(DZIS, DANE.NOCE, RUCH_DNI, ruchPkt);
  arkusz(`<div class="rap" style="margin:0 4px"><div class="h" style="font-size:28px">Trend z 6 tygodni</div>${trendWykres('hrv', 'HRV w nocy', ' ms')}${pr ? `<p>Prognoza na ${RUCH_DNI} dni: od ${Math.round(Math.min(...pr.w.map((x) => x.hrv)))} do ${Math.round(Math.max(...pr.w.map((x) => x.hrv)))} ms. Na Twoich wcześniejszych nocach taka prognoza w 8 przypadkach na 10 myliła się najwyżej o ${Math.round(pr.blad)} ms.</p>` : ''}${trendWykres('tetno', 'Tętno spoczynkowe', '')}${trendWykres('sen', 'Sen', ' h')}<p class="m" style="margin-top:14px;font-size:15px">Cienka linia to kolejne noce, gruba to średnia z 7 nocy, przerywana to prognoza. Choroby, alkoholu ani nocnego wyjazdu nie da się przewidzieć.</p></div><button class="cz" style="margin-top:20px" data-a="zamark">Zamknij</button>`);
};

// ===== Cała historia: wszystkie treningi od 2013 roku, zdrowie od 2020, HYROX i triathlon =====
// Dane są tylko w bazie (ustawienia 'archiwum'), nigdy w plikach strony. Trening w archiwum to lista:
// [data, godzina, grupa, rodzaj, nazwa, km, sekundy, w górę, tętno, najwyższe tętno, kalorie]
const HI = { ile: 20, wiecej: 40, minuty: 3, w: 340, h: 150, minDni: 5 };
const HI_G = { bieg: ['Bieg', 'bieg'], rower: ['Rower', 'rower'], gory: ['Wycieczki', 'gory'], basen: ['Basen', 'woda'], otwarte: ['Wody otwarte', 'woda'], sup: ['SUP i kajak', 'woda'], sila: ['Siła', 'sila'], kardio: ['Kardio', 'serce'], mob: ['Joga i pilates', 'mob'], zaw: ['HYROX i triathlon', 'serce'], inne: ['Inne', 'serce'] };
// Numer pola w dniu zdrowia, nazwa, jednostka, zapis wartości
const HI_Z = { sen: [1, 'Sen', 'h', (v) => hm(v)], tetno: [2, 'Tętno spoczynkowe', '', (v) => Math.round(v)], hrv: [4, 'HRV', 'ms', (v) => Math.round(v)], stres: [3, 'Stres', '', (v) => Math.round(v)], wytrz: [5, 'Wytrzymałość', '', (v) => tysS(v)], podb: [6, 'Podbiegi', '', (v) => Math.round(v)], pulap: [0, 'Pułap tlenowy', '', (v) => prz(v)] };
const HI_S = { skierg: 'SkiErg', sled_push: 'Sanie, pchanie', sled_pull: 'Sanie, ciągnięcie', burpee_jump_over: 'Burpee', row: 'Wioślarz', farmers_carry: 'Farmer', lunges: 'Wykroki', wall_balls: 'Rzuty piłką', roxzone: 'Przejścia' };
let hiF = { co: 'treningi', rok: 'wszystkie', gr: 'wszystkie', ile: HI.ile, z: 'sen' };
const hiA = () => ust('archiwum', null);
const hiGr = (g) => (/^SUP/.test(g.ty) ? 'sup' : /basen/.test(g.ty) ? 'basen' : /ływan/.test(g.ty) ? 'otwarte' : /Multi/.test(g.ty) ? 'zaw' : /Siatk|Tenis|Kosz|Snow|Narc|Wspin/.test(g.ty) ? 'inne' : /Chodz/.test(g.ty) ? 'gory' : { bieg: 'bieg', sila: 'sila', rower: 'rower', gory: 'gory', mob: 'mob' }[RODZAJ(g.ty)] || 'kardio');
const hiMin = (d, g) => Date.parse(`${d}T${g || '00:00'}:00Z`) / 6e4;

// Łączy archiwum z bieżącymi treningami; ten sam trening w obu miejscach liczy się raz
let hiPam = null;
function hiL() {
  const klucz = DANE.GAR.length; if (hiPam && hiPam.klucz === klucz && hiPam.a === hiA()) { return hiPam.l; }
  const ter = DANE.GAR.map((g) => ({ d: g.d, g: g.g, gr: hiGr(g), ty: g.n, n: '', km: g.km || 0, sek: g.sek || g.min * 60, up: g.up || 0, hr: g.hr || 0, hm: g.hm || 0, kcal: g.kcal || 0 })); const dni = {}; ter.forEach((g) => { (dni[g.d] = dni[g.d] || []).push(hiMin(g.d, g.g)); });
  // Bieżący trening zostaje, a z archiwum bierze dokładniejszą grupę i nazwę
  hiA().t.filter((x) => dni[x[0]]).forEach((x) => { const g = ter.find((q) => q.d === x[0] && Math.abs(hiMin(q.d, q.g) - hiMin(x[0], x[1])) <= HI.minuty); if (g) { g.gr = x[2]; g.n = x[4]; g.ty = x[3]; } });
  const st = hiA().t.map(([d, g, gr, ty, n, km, sek, up, hr, hmx, kcal]) => ({ d, g, gr, ty, n, km, sek, up, hr, hm: hmx, kcal })).filter((x) => !(dni[x.d] || []).some((m) => Math.abs(m - hiMin(x.d, x.g)) <= HI.minuty));
  hiPam = { klucz, a: hiA(), l: [...st, ...ter].sort((a, b) => (a.d + a.g < b.d + b.g ? 1 : -1)) }; return hiPam.l;
}

const hiWiersz = (x, k) => `<button class="rz lew wb" data-a="hiw" data-id="${k}"><span class="ikb">${i(HI_G[x.gr][1], 24)}</span><span class="sr"><b>${esc(x.n || x.ty)}</b><span class="m">${dataK(x.d)}${x.n && !x.n.includes(x.ty) ? `, ${esc(x.ty[0].toLowerCase() + x.ty.slice(1))}` : ''}${x.up > 100 ? `, ${tysS(x.up)} m w górę` : ''}</span></span><span class="pb"><b class="dl">${x.km ? `${prz(x.km)} km` : zegarS(x.sek)}</b>${x.km ? `<small class="m">${zegarS(x.sek)}</small>` : ''}</span></button>`;
function hiTreningi() {
  const w = hiL(); const lata = [...new Set(w.map((x) => x.d.slice(0, 4)))]; const r = w.filter((x) => hiF.rok === 'wszystkie' || x.d.startsWith(hiF.rok)); const l = r.filter((x) => hiF.gr === 'wszystkie' || x.gr === hiF.gr); const jest = Object.keys(HI_G).filter((k) => r.some((x) => x.gr === k));
  const okr = hiF.rok === 'wszystkie' ? [...lata].reverse().map((x) => [x, x.slice(2)]) : MSCM.map((m, n) => [`${hiF.rok}-${String(n + 1).padStart(2, '0')}`, m.slice(0, 3).toLowerCase()]); const sl = okr.map(([k, n]) => [k, n, kokSuma(l.filter((x) => x.d.startsWith(k)), 'sek') / 3600]); const mx = Math.max(1, ...sl.map((x) => x[2]));
  const poz = [[tysS(l.length), naSl(l.length, 'trening', 'treningi', 'treningów')], [tysS(kokSuma(l, 'sek') / 3600), 'godzin'], [tysS(kokSuma(l, 'km')), 'kilometrów'], [tysS(kokSuma(l, 'up')), 'metrów w górę']];
  return `${chip([['wszystkie', 'Wszystkie lata'], ...lata.map((x) => [x, x])], hiF.rok, 'hirok')}${chip([['wszystkie', 'Każdy sport'], ...jest.map((k) => [k, HI_G[k][0]])], hiF.gr, 'higr')}
  <div class="ka" style="margin-top:14px"><div class="anl hil">${poz.map(([a, b]) => `<div><b class="dl">${a}</b><small>${b}</small></div>`).join('')}</div><div class="slb" style="--n:${sl.length}">${sl.map(([, n, v]) => `<div aria-label="${n}: ${Math.round(v)} godzin"><b>${v ? Math.round(v) : ''}</b><i style="height:${Math.max(v ? 3 : 0, (v / mx) * 130)}px"></i><span>${n}</span></div>`).join('')}</div><p class="m" style="font-size:15px;margin-top:8px">Godziny ruchu ${hiF.rok === 'wszystkie' ? 'w kolejnych latach' : `w ${hiF.rok} roku`}.</p></div>
  <div class="siat">${l.slice(0, hiF.ile).map((x) => hiWiersz(x, w.indexOf(x))).join('')}</div>${l.length ? '' : '<p class="m" style="margin:0 4px">W tym czasie nie ma takich treningów.</p>'}${l.length > hiF.ile ? `<button class="zm" data-a="hiwiecej"><span>Pokaż starsze</span>${i('plus', 20)}</button>` : ''}`;
}

// Dni zdrowia z archiwum, a dalej noce z zegarka
function hiDni(k) {
  const a = hiA(); const p = HI_Z[k][0]; if (!p) { return a.v; }
  const l = a.z.filter((x) => x[p]).map((x) => [x[0], x[p]]); const pole = { sen: 'sen', hrv: 'hrv', tetno: 'tetno' }[k]; if (!pole) { return l; }
  const jest = new Set(l.map((x) => x[0])); return [...l, ...Object.entries(DANE.NOCE).filter(([d, n]) => n[pole] && !jest.has(d)).map(([d, n]) => [d, n[pole]])].sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
const hiSr = (l) => l.reduce((s, x) => s + x[1], 0) / l.length;
const hiGrupy = (l, n, min) => { const m = {}; l.forEach((x) => { const k = x[0].slice(0, n); (m[k] = m[k] || []).push(x); }); return Object.entries(m).filter(([, x]) => x.length >= min).map(([k, x]) => [k, hiSr(x), x.length]).sort((a, b) => (a[0] < b[0] ? -1 : 1)); };
function hiWykres(ms, f) {
  if (ms.length < 3) { return ''; }
  const nr = (k) => +k.slice(0, 4) * 12 + +k.slice(5, 7) - 1; const a = nr(ms[0][0]); const b = nr(ms.at(-1)[0]); const v = ms.map((x) => x[1]); const mn = Math.min(...v); const mx = Math.max(...v); const X = (n) => 4 + ((n - a) / Math.max(1, b - a)) * (HI.w - 8); const Y = (q) => 22 + (1 - (q - mn) / (mx - mn || 1)) * (HI.h - 62);
  // Przerwa w danych przerywa linię
  const d = ms.map((x, n) => `${n && nr(x[0]) - nr(ms[n - 1][0]) < 4 ? 'L' : 'M'}${X(nr(x[0])).toFixed(1)} ${Y(x[1]).toFixed(1)}`).join(''); const lata = [...Array(Math.floor(b / 12) - Math.ceil(a / 12) + 1)].map((_, n) => Math.ceil(a / 12) + n); const naj = (q) => ms.find((x) => x[1] === q);
  const pod = (x, dy) => { const px = X(nr(x[0])); return `<circle cx="${px}" cy="${Y(x[1])}" r="4" fill="var(--akc)"/><text x="${Math.min(HI.w - 22, Math.max(22, px))}" y="${Y(x[1]) + dy}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--t)">${f(x[1])}</text>`; };
  return `<svg viewBox="0 0 ${HI.w} ${HI.h}" style="width:100%;display:block" role="img" aria-label="Średnie miesięczne od ${f(mn)} do ${f(mx)}">${lata.map((r) => `<line x1="${X(r * 12)}" x2="${X(r * 12)}" y1="8" y2="${HI.h - 22}" stroke="var(--pow2)"/><text x="${Math.min(HI.w - 12, X(r * 12) + 3)}" y="${HI.h - 6}" font-size="12" fill="var(--m)">${String(r).slice(2)}</text>`).join('')}<path d="${d}" fill="none" stroke="var(--akc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${pod(naj(mx), -9)}${pod(naj(mn), 19)}</svg>`;
}
const HI_O = { sen: 'Godziny samego snu, bez pobudek.', tetno: 'Uderzenia na minutę, pomiar zegarka z każdego dnia.', hrv: 'Do września 2025 roku znam tylko średnią z tygodnia, później każdą noc.', stres: 'Skala Garmina od 0 do 100, średnia z całej doby.', wytrz: 'Wskaźnik wytrzymałości z Garmina.', podb: 'Wynik podbiegów z Garmina, od 0 do 100.', pulap: 'VO2 max z biegania, według Garmina.' };
function hiZdrowie() {
  const [, n, j, f] = HI_Z[hiF.z]; const l = hiDni(hiF.z); const min = hiF.z === 'pulap' ? 1 : HI.minDni; const ms = hiGrupy(l, 7, min); const rl = hiGrupy(l, 4, min).reverse(); const jd = j ? ` ${j}` : '';
  return `${chip(Object.entries(HI_Z).map(([k, x]) => [k, x[1]]), hiF.z, 'hiz')}<div class="ka" style="margin-top:14px"><h3>${n}, średnia z miesiąca</h3>${hiWykres(ms, f)}<p class="m" style="font-size:15px;margin-top:8px">${HI_O[hiF.z]}</p></div><div class="ka"><h3>Średnia z roku</h3>${rl.map(([r, v, ile]) => wiersz(r, `${ile} ${hiF.z === 'pulap' ? naSl(ile, 'pomiar', 'pomiary', 'pomiarów') : naSl(ile, 'dzień', 'dni', 'dni')}`, `<span class="dl" style="font-size:24px">${f(v)}${jd}</span>`)).join('')}</div>`;
}

const hiMj = (m) => m.replace('/ok.', ' z około ').replace('/', ' z ');
function hiHyrox() {
  const h = hiA().h; const skr = (x) => `${x.n.slice(0, 3)}<br>${x.d.slice(2, 4)}`; const bieg = (x) => x.sek - x.kara - Object.values(x.st).reduce((a, b) => a + b, 0);
  // Kategoria Pro ma cięższe sanie i ciężary, więc nie konkuruje o najlepszy czas stacji
  const rzad = (n, w) => { const naj = Math.min(...w.filter((_, k) => !/Pro/.test(h[k].n))); return `<tr><td>${n}</td>${w.map((v) => `<td${v === naj ? ' class="naj"' : ''}>${zegarS(v)}</td>`).join('')}</tr>`; };
  return `<div class="ka"><h3>HYROX, stacja po stacji</h3><div class="hit"><table class="ant"><tr><th></th>${h.map((x) => `<th>${skr(x)}</th>`).join('')}</tr>${rzad('Bieg 8 km', h.map(bieg))}${Object.entries(HI_S).map(([k, n]) => rzad(n, h.map((x) => x.st[k]))).join('')}</table></div><p class="m" style="font-size:15px;margin-top:10px">Wyróżniony jest najlepszy czas. Kategoria Pro ma większe ciężary, dlatego jej nie porównuję.</p></div>
  ${[...h].reverse().map((x) => `<div class="ka"><div class="w mz"><b style="font-size:19px">${esc(x.n)}</b><b class="dl" style="font-size:26px">${zegarS(x.sek)}</b></div><p class="m">${dataS(x.d)} ${x.d.slice(0, 4)}, miejsce ${esc(hiMj(x.m))} w kategorii ${esc(x.kat)}</p>${x.u ? `<p style="margin-top:8px">${esc(x.u)}</p>` : ''}</div>`).join('')}
  ${hiA().tri.map((x) => `<div class="ka"><div class="w mz"><b style="font-size:19px">${esc(x.n)}</b><b class="dl" style="font-size:26px">${zegarS(x.sek)}</b></div><p class="m" style="margin-bottom:6px">${dataS(x.d)} ${x.d.slice(0, 4)}, miejsce ${esc(hiMj(x.m))}</p>${x.cz.map((c) => { const [, a, b, q] = /^(\S+) (\S+)(?: \((.+)\))?$/.exec(c) || [0, c, '', '']; return wiersz({ T1: 'Pierwsza zmiana', T2: 'Druga zmiana' }[a] || esc(a), esc((q || '').replace('/', ' / ')), `<span class="dl" style="font-size:24px">${esc(b)}</span>`); }).join('')}</div>`).join('')}`;
}

const hiPlik = () => `<label class="cz kol" style="cursor:pointer">Wybierz plik<input type="file" accept=".json,application/json" data-hiplik hidden></label>`;
E.archiwum = () => {
  if (!hiA()) { return `<div class="s">${gora('Cała historia')}<div class="ka"><h3>Jedno wczytanie na komputerze</h3><p style="margin-bottom:14px">Wybierz plik „Trener - pełna historia.json” z folderu trener-personalny. Telefon pobierze dane sam.</p>${hiPlik()}</div></div>`; }
  return `<div class="s szer">${gora('Cała historia')}<div class="seg" style="margin-bottom:14px">${[['treningi', 'Treningi'], ['zdrowie', 'Zdrowie'], ['hyrox', 'HYROX i tri']].map(([k, n]) => `<button class="${hiF.co === k ? 'akt' : ''}" data-a="hico" data-id="${k}">${n}</button>`).join('')}</div>${{ treningi: hiTreningi, zdrowie: hiZdrowie, hyrox: hiHyrox }[hiF.co]()}</div>`;
};
ZAKL.archiwum = 'post';

document.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-hiplik]') || !e.target.files[0]) { return; }
  try {
    const p = JSON.parse(await e.target.files[0].text()); if (p.program !== 'Trener historia' || !['t', 'z', 'v', 'h', 'tri', 'zaw'].every((k) => Array.isArray(p[k]))) { throw new Error('zły plik'); }
    const { t, z, v, h, tri } = p; zapUst('archiwum', { t, z, v, h, tri }); if (p.plany) { zapUst('sportplan', p.plany); } if (p.zdjecia) { zapUst('sportfoto', p.zdjecia); }
    // Start, który już jest w Zawodach (dzień różnicy to bieg nocny), zostaje bez zmian
    const sa = zaL(); zaDodaj(p.zaw.map(zaPopraw).filter((x) => x && !sa.some((s) => Math.abs(Date.parse(s.d) - Date.parse(x.d)) <= DOBA))); rysuj(true); komunikat(`Wczytane treningi: ${tysS(t.length)}`);
  } catch (x) { console.warn(x); komunikat('To nie jest plik z pełną historią'); }
});
const hiFl = (k) => (d) => { hiF.ile = HI.ile; flt(hiF, k)(d); };
Object.assign(AK, {
  archiwum: () => idz('archiwum'), hico: hiFl('co'), hirok: (d) => { hiF.gr = 'wszystkie'; hiFl('rok')(d); }, higr: hiFl('gr'), hiz: hiFl('z'), hiwiecej: () => { hiF.ile += HI.wiecej; rysuj(true); },
  hiw: (d) => { const x = hiL()[Number(d)]; if (!x) { return; } const v = x.km / (x.sek / 3600); const wod = ['basen', 'otwarte'].includes(x.gr); const t = !x.km ? null : ['bieg', 'gory'].includes(x.gr) ? ['Średnie tempo', `${naMin(Math.round(x.sek / x.km))} /km`] : wod ? ['Tempo na 100 m', naMin(Math.round(x.sek / x.km / 10))] : ['Średnia prędkość', `${prz(v)} km/h`];
    arkusz(`<div class="h" style="font-size:26px;margin:0 4px 4px">${esc(x.n || x.ty)}</div><p class="m" style="margin:0 4px 14px">${x.n && x.n !== x.ty ? `${esc(x.ty)}, ` : ''}${dataS(x.d)} ${x.d.slice(0, 4)}${x.g ? `, ${x.g}` : ''}</p>${[x.km && ['Dystans', `${km2(x.km)} km`], ['Czas', zegarS(x.sek)], t, x.up && ['W górę', `${tysS(x.up)} m`], x.hr && ['Średnie tętno', x.hr], x.hm && ['Najwyższe tętno', x.hm], x.kcal && ['Kalorie', tysS(x.kcal)]].filter(Boolean).map(([a, b]) => `<div class="rg"><span>${a}</span><b class="dl">${b}</b></div>`).join('')}`); },
});
const hiStPost = E.postepy; E.postepy = () => hiStPost().replace(/(<button class="zm zawej"[\s\S]*?<\/button>)/, (x) => `${x}<button class="zm zawej" data-a="archiwum"><span>Cała historia<small>${hiA() ? `${tysS(hiL().length)} ${naSl(hiL().length, 'trening', 'treningi', 'treningów')} od ${hiL().at(-1).d.slice(0, 4)} roku, zdrowie i HYROX` : 'Wczytaj dane z Garmina i SportApp'}</small></span>${i('dal', 20)}</button>`);

// ===== Reszta SportApp: wielkie plany, Korona, triathlony, pętle, foto i sport, co nowego =====
// Prywatna część (plany, starty, trasy spod domu, zdjęcia z książki) jest w bazie:
//   plik z historią -> ustawienia 'sportplan' i 'sportfoto' -> spScal() dokłada ją do TEREN
const SP = { terminDni: 120, foto: 4, petli: 3, prob: 8, odchyl: 0.2, km: { bieg: [3, 42, 10], trail: [3, 60, 15], pieszo: [3, 40, 12], szosa: [15, 200, 60], gravel: [10, 150, 40] } };
const SP_START = { poraj: ['Poraj, las', [19.2135, 50.6796]], lesniow: ['Leśniów', [19.3783, 50.6332]] }; const SP_MYSZKOW = [19.322, 50.579];
const SP_ZESTAWY = ['Kręgosłup i biodra', 'Tył ciała i nogi', 'Góra pleców i oddech'];
const spP = () => ust('sportplan', null); const spF = () => ust('sportfoto', {});
const spPlik = (t) => `<div class="ka"><h3>Potrzebny plik z komputera</h3><p style="margin-bottom:14px">${t} Wybierz plik „Trener - pełna historia.json” z folderu trener-personalny. Telefon pobierze dane sam.</p>${hiPlik()}</div>`;
const spData = (d, ok) => `${ok ? 'około ' : ''}${dataS(d)} ${d.slice(0, 4)}`;

// Dokłada prywatne pomysły i plany do paczki „Na dworze”, raz na każde wczytanie pliku
let spMam = null;
function spScal() {
  const p = spP(); if (!teJest() || !p || spMam === p) { return; }
  spMam = p; const nowe = new Set([...p.pom, ...p.zest].map((x) => x.id));
  TEREN.POM = [...TEREN.POM.filter((x) => !nowe.has(x.id)), ...p.pom]; TEREN.ZEST = [...TEREN.ZEST.filter((x) => !nowe.has(x.id)), ...p.zest]; TEREN.PLANY = []; TEREN.KAT = { ...TEREN.KAT, trening: 'Trening' };
}
['teren', 'inspir', 'trasa', 'rozruch', 'zestaw'].forEach((k) => { const st = E[k]; E[k] = (...a) => { spScal(); return st(...a); }; });

// ----- Wielkie plany -----
const spTermin = (x) => { const n = TEREN_DNI(x.d); return `<a class="pdz" href="${esc(x.u)}" target="_blank" rel="noopener"><span><small class="m">${x.ok ? 'około ' : ''}${dataS(x.d)}, ${n === 0 ? 'dziś' : n === 1 ? 'jutro' : `za ${n} dni`}</small><b>${esc(x.t)}</b>${x.o ? `<small class="m">${esc(x.o)}</small>` : ''}</span>${i('dal', 20)}</a>`; };
const TEREN_DNI = (d) => Math.round((Date.parse(d) - Date.parse(DZIS)) / DOBA);
const spRaz = (l, f) => l.map(f).join('');
E.plany = zTeren('Wielkie plany', () => {
  spScal(); const p = spP(); if (!p) { return `<div class="s">${gora('Wielkie plany')}${spPlik('Twoje plany i starty są prywatne, dlatego nie ma ich w kodzie strony.')}</div>`; }
  const t = p.term.filter((x) => TEREN_DNI(x.d) >= 0 && TEREN_DNI(x.d) <= SP.terminDni); const wy = TEREN.POM.filter((x) => p.wyz[x.id]);
  return `<div class="s szer">${gora('Wielkie plany')}<div class="kafy k4">${kaf('idzt', 'korona', 'Korona Ultra', `${spZal().size} z ${p.kor.length} biegów`, 'gory')}${kaf('idzt', 'tri', 'Triathlony', `${p.tri.filter((x) => x.d >= DZIS).length} zawodów w 2027`, 'woda')}</div>
  ${spRaz(p.plany.filter((x) => !x.e), (x) => `<div class="ka"><h3>${esc(x.t)}<span class="m" style="font-size:15px;font-weight:500">${TEREN_DNI(x.d) > 0 ? `za ${TEREN_DNI(x.d)} dni` : ''}</span></h3><p>${esc(x.o)}</p><p class="m tep">Najlepszy czas: ${esc(x.k)}.</p>${spRaz(x.u, (u) => `<p class="tep">${esc(u)}</p>`)}</div>`)}
  <div class="ka"><h3>Najbliższe terminy zapisów</h3>${t.length ? spRaz(t, spTermin) : '<p class="m">W najbliższych miesiącach nie ma terminów.</p>'}</div>
  <div class="h h2">Wyzwania</div><div class="siat">${spRaz(wy, spKarta)}</div></div>`;
});
const spKarta = (x) => `<button class="ka tei" data-a="trasa" data-id="${x.id}">${teKszt(x)}<span><b>${esc(x.title)}</b><small class="m">${esc((spP().wyz[x.id] || {}).k || x.season)}</small><small>${esc(x.hook)}</small></span></button>`;

// Bieg z Korony jest zaliczony, gdy w Zawodach jest start o tej nazwie i na dystansie koronnym
const spZal = () => new Set(spP().kor.filter((k) => { const re = new RegExp(k.re, 'i'); return zaL().some((z) => re.test(z.n) && z.km >= k.mn); }).map((k) => k.id));
E.korona = () => {
  const p = spP(); if (!p) { return E.plany(); } const zal = spZal(); const lata = [...new Set(p.kor.map((x) => x.r))].sort();
  return `<div class="s">${gora('Korona Ultra')}<p style="margin:0 4px 16px">Korona Polskich Ultramaratonów, ${p.kor.length} biegów bez limitu lat. Liczy się tylko wskazany dystans.</p>${lata.map((r) => `<div class="h h2">Plan na ${r}</div><div class="ka">${spRaz(p.kor.filter((x) => x.r === r), (x) => `<button class="pdz" data-a="start2" data-id="kor-${x.id}"><span><b>${esc(x.n)}</b><small class="m">${prz(x.km)} km${x.up ? `, ${tysS(x.up)} m w górę` : ''}, ${esc(x.k)}</small></span>${zal.has(x.id) ? '<span class="ted ok">Zaliczony</span>' : i('dal', 20)}</button>`)}</div>`).join('')}<p class="m" style="margin:0 4px">Dane sprawdzone ${esc(p.spr.kor)}. Przed zapisem zajrzyj na stronę organizatora.</p></div>`;
};
E.tri = () => {
  const p = spP(); if (!p) { return E.plany(); } const l = p.tri.filter((x) => x.d >= DZIS).sort((a, b) => (a.d < b.d ? -1 : 1));
  return `<div class="s">${gora('Triathlony')}<div class="ka">${spRaz(l, (x) => `<button class="pdz" data-a="start2" data-id="tri-${x.id}"><span><small class="m">${spData(x.d, x.ok)}, ${x.km} km od domu</small><b>${esc(x.n)}</b><small class="m">${esc(x.dy)}</small></span>${x.p ? '<span class="ted ok">Polecany</span>' : x.zo ? '<span class="ted ok">Zapisy</span>' : i('dal', 20)}</button>`)}</div><p class="m" style="margin:0 4px">Dane sprawdzone ${esc(p.spr.tri)}, a Jura, MSE i Silesiaman 30.12.2026. Odległość w linii prostej, drogą jest dalej.</p></div>`;
};
E.start2 = (id) => {
  const p = spP(); const [co, ...r] = id.split('-'); const x = p && p[co].find((q) => q.id === r.join('-')); if (!x) { return E.plany(); }
  const rz = (co === 'kor' ? [['Termin', x.k], ['Miejsce', x.m], ['Dystans do Korony', `${prz(x.km)} km, ${x.dy}`], ['W górę', x.up && `${tysS(x.up)} m`], ['Limit czasu', x.li], ['Punkty pośrednie', x.pu.replaceAll(' · ', ', ')], ['Wpisowe', x.c]] : [['Termin', spData(x.d, x.ok)], ['Miejsce', x.m], ['Od domu', `${x.km} km w linii prostej`], ['Dystanse', x.dy], ['Wpisowe', x.c]]).filter((q) => q[1]);
  const op = [['Zapisy', x.z], ['Wymagania', x.w], ['Sprzęt obowiązkowy', x.sp], ['Jaki to start', x.o], ['Dla Ciebie', x.f]].filter((q) => q[1]);
  return `<div class="s">${gora(co === 'kor' ? 'Korona Ultra' : 'Triathlony')}<div class="h h1" style="margin:0 4px 14px;font-size:33px">${esc(x.n)}</div><div class="ka">${rz.map(([a, b]) => `<p class="tep"><small class="m" style="display:block">${a}</small><b>${esc(String(b))}</b></p>`).join('')}</div>${op.map(([a, b]) => `<div class="ka"><h3>${a}</h3><p>${esc(b)}</p></div>`).join('')}${(x.pr || []).length ? `<div class="h h2">Przygotowanie</div><ol class="kr">${x.pr.map((q, n) => `<li><span class="n">${n + 1}</span><span>${esc(q)}</span></li>`).join('')}</ol>` : ''}<div class="telks" style="margin-top:12px">${x.l.map(([t, u]) => teLink(u, t)).join('')}</div></div>`;
};

// ----- Pomysł: trening rozpisany krok po kroku i wyzwanie -----
const spStTrasa = E.trasa; E.trasa = (id) => {
  const h = spStTrasa(id); const x = teJest() && TEREN.POM.find((q) => q.id === id); if (!x || !spP()) { return h; }
  if (x.tr) { return `<div class="s">${gora('Trening')}<div class="h h1" style="margin:0 4px 8px;font-size:33px">${esc(x.title)}</div><p style="margin:0 4px 16px;font-size:18px">${esc(x.hook)}</p><div class="ka">${[['Czas', `${x.tr.min} min`], ['Gdzie', x.tr.m], ['Sprzęt', x.tr.s]].map(([a, b]) => `<div class="rg"><span>${a}</span><b class="pr">${esc(b)}</b></div>`).join('')}</div>${x.tr.b.map((b) => `<div class="ka"><h3>${esc(b.t[0] + b.t.slice(1).toLowerCase())}</h3>${b.l.map((l) => `<p class="tep">${esc(l)}</p>`).join('')}</div>`).join('')}<p style="margin:0 4px">${esc(x.opis)}</p>${x.uw.map((u) => `<p class="m tep" style="margin-left:4px">${esc(u)}</p>`).join('')}</div>`; }
  const w = spP().wyz[id]; if (!w) { return h; }
  const k = `<div class="ka"><h3>Wyzwanie</h3>${[['Kiedy', w.k], ['Dystans', w.d]].filter((q) => q[1]).map(([a, b]) => `<p class="tep"><small class="m" style="display:block">${a}</small><b>${esc(b)}</b></p>`).join('')}<p class="tep">${esc(w.o)}</p></div><div class="h h2">Jak dojść do celu</div><ol class="kr">${w.l.map((q, n) => `<li><span class="n">${n + 1}</span><span>${esc(q)}</span></li>`).join('')}</ol><div class="h h2">O trasie`;
  return (x.km ? h : h.replace(/<div class="ka" id="te-tp">[\s\S]*?(?=<div class="h h2">O trasie)/, '')).replace('<div class="h h2">O trasie', () => k);
};

// ----- Foto i sport -----
const spFotoBlad = '<p class="m">Nie udało się pobrać prognozy. Spróbuj za chwilę.</p>'; const spPok = new Set();
const spFoto1 = (x) => { const wn = `<span><small class="m">${teDzien(x.light)} ${x.part}, ${x.part === 'rano' ? 'wschód' : 'zachód'} ${teGodz(x.light)}</small><b>${esc(x.place)}</b><small class="m">${x.score >= 3 ? `${esc(x.what[0].toUpperCase() + x.what.slice(1))}, ` : ''}${teLacz(x.reasons)}.</small></span>`; return TEREN.POM.some((q) => q.id === x.ideaId) ? `<button class="pdz" data-a="trasa" data-id="${x.ideaId}">${wn}${i('dal', 20)}</button>` : `<div class="pdz">${wn}</div>`; };
async function spFoto() {
  const l = await tePam('foto', () => TEREN.loadPhotoIdeas().then((x) => (x.length ? x : null))); if (!l) { wstaw('sp-foto', spFotoBlad); return; }
  let w = TEREN.pickPhotoIdeas(l, spPok); if (!w.length) { spPok.clear(); w = TEREN.pickPhotoIdeas(l, spPok); } w = w.slice(0, SP.foto); w.forEach((x) => spPok.add(x.key)); wstaw('sp-foto', w.map(spFoto1).join(''));
}
const spStTeren = E.teren; E.teren = () => { const h = spStTeren(); if (!teJest()) { return h; } setTimeout(spFoto, 0);
  return h.replace('</div>\n  <form', () => `${kaf('idzt', 'petla', 'Nowa pętla', 'Trasa z wybranego miejsca', 'odsw')}${kaf('idzt', 'plany', 'Wielkie plany', 'Korona, triathlony, wyzwania', 'cel')}</div>\n  <form`).replace('</div></div></div>\n  <div><div class="ka"><h3>Góry, najbliższe', () => `</div></div><div class="ka"><h3>Foto i sport<button data-a="spinne">Inne</button></h3><div id="sp-foto" role="status">${teCzek('Szukam mgieł i ładnego światła')}</div></div></div>\n  <div><div class="ka"><h3>Góry, najbliższe`); };
AK.spinne = () => { spFoto(); };
// Ta sama ocena dla miejscowości wpisanej w wyszukiwarkę pogody
const SP_SZ = { duza: 'ok', mozliwa: 'swi' };
const spStPog = E.pogodam; E.pogodam = () => { const h = spStPog(); const m = te.miejsce; if (!teJest() || !m || !te.rada || typeof te.rada === 'string') { return h; }
  setTimeout(async () => { const a = await tePam(`foto-${m.lat},${m.lon}`, () => TEREN.photoForPlace(m)); if (te.miejsce !== m) { return; } wstaw('sp-fotom', a && a.sessions.length ? `<p>${esc(teOd(a.summary))}</p>${a.sessions.map((s) => `<div class="pdz"><span><small class="m">${teDzien(s.light)} ${s.part}, ${teGodz(s.window.from)}-${teGodz(s.window.to)}</small><b>${TEREN.PHOTO_CHANCE_LABELS[s.chance]}</b><small class="m">${teLacz(s.reasons)}.${s.viewpoint ? ` Punkt widokowy: ${esc(s.viewpoint.summit.name)}, ${s.viewpoint.summit.heightM} m.` : ''}</small></span></div>`).join('')}` : spFotoBlad); }, 0);
  return h.replace('<div class="telks">', (x) => `<div class="ka"><h3>Mgły i inwersja do zdjęć</h3><div id="sp-fotom" role="status">${teCzek('Sprawdzam poranki i wieczory')}</div></div>${x}`); };

// ----- Nowa pętla -----
const pe = { start: 'dom', a: 'bieg', km: SP.km.bieg[2], teren: 'pagorkowato', naw: 'mieszana', kier: '', q: '', m: null, stan: '', l: [], w: 0 };
const PE_A = { bieg: 'Bieg', trail: 'Trail', szosa: 'Szosa', gravel: 'Gravel', pieszo: 'Pieszo' };
const peChip = (k, l) => `<div class="poz chp"><div class="zn" style="flex-wrap:nowrap">${l.map(([a, n]) => `<button class="${String(pe[k]) === a ? 'akt' : ''}" data-a="peust" data-id="${k}" data-w="${a}" aria-pressed="${String(pe[k]) === a}">${n}</button>`).join('')}</div></div>`;
const peSeg = (k, l) => `<div class="seg" style="margin:0 0 6px">${l.map(([a, n]) => `<button class="${pe[k] === a ? 'akt' : ''}" data-a="peust" data-id="${k}" data-w="${a}" aria-pressed="${pe[k] === a}">${n}</button>`).join('')}</div>`;
const peStarty = () => [['dom', spP() ? 'Dom' : 'Myszków'], ['gps', 'Moje miejsce'], ...Object.entries(SP_START).map(([k, x]) => [k, x[0]]), ['inne', 'Inna miejscowość']];
// Zarys trasy w polu 100 na 60, tak jak przy inspiracjach
function peKszt(c) {
  const kx = Math.cos((c[0][1] * Math.PI) / 180); const p = c.map(([a, b]) => [a * kx, -b]); const mx = Math.min(...p.map((q) => q[0])); const my = Math.min(...p.map((q) => q[1])); const sz = Math.max(...p.map((q) => q[0])) - mx || 1e-6; const wy = Math.max(...p.map((q) => q[1])) - my || 1e-6; const s = Math.min(100 / sz, 60 / wy); const co = Math.max(1, Math.floor(p.length / 200));
  return p.filter((_, n) => n % co === 0).map(([a, b], n) => `${n ? 'L' : 'M'}${((a - mx) * s + (100 - sz * s) / 2).toFixed(1)} ${((b - my) * s + (60 - wy * s) / 2).toFixed(1)}`).join('') + 'Z';
}
const peOpis = (x) => [x.ascentM && `${Math.round(x.ascentM)} m w górę`, `ścieżki ${Math.round(x.surface.path * 100)}%`, `asfalt ${Math.round(x.surface.paved * 100)}%`, x.dangerKm >= 0.1 ? `ruchliwe drogi ${teKm(x.dangerKm)}` : 'bez ruchliwych dróg'].filter(Boolean).join(', ');
E.petla = zTeren('Nowa pętla', () => {
  const [mn, mx] = SP.km[pe.a]; const wyn = pe.stan === 'szukam' ? '<p class="m" role="status" id="pe-st" style="margin:14px 4px">Układam trasy, to potrwa do minuty</p>' : pe.stan ? `<p role="status" style="margin:14px 4px">${esc(pe.stan)}</p>` : pe.l.length ? `<div class="h h2">Wybierz trasę</div>${pe.l.map((x, n) => `<button class="ka tei" data-a="petlaw" data-id="${n}">${teKszt({ ksz: peKszt(x.coords) })}<span><b>${teKm(x.km)}</b><small>${peOpis(x)}</small></span></button>`).join('')}` : '';
  return `<div class="s">${gora('Nowa pętla')}<div class="h h2" style="margin-top:0">Start</div>${peChip('start', peStarty())}${pe.start === 'inne' ? `<form class="szuk tes" data-tef="1" style="margin-top:10px">${i('szuk')}<input id="pe-q" type="search" placeholder="Np. Szczyrk" aria-label="Miejscowość startu" value="${esc(pe.q)}" autocomplete="off"></form>` : ''}
  <div class="h h2">Rodzaj</div>${peChip('a', Object.entries(PE_A))}<div class="h h2">Długość: <span id="pe-km">${pe.km} km</span></div><input type="range" id="pe-dl" min="${mn}" max="${mx}" value="${pe.km}" aria-label="Długość w kilometrach" style="width:100%;height:44px;accent-color:var(--akc)">
  <div class="h h2">Teren</div>${peSeg('teren', [['plasko', 'Płasko'], ['pagorkowato', 'Pagórki'], ['gory', 'Dużo gór']])}${pe.a === 'bieg' ? `<div class="h h2">Nawierzchnia</div>${peSeg('naw', [['asfalt', 'Asfalt'], ['mieszana', 'Mieszana'], ['teren', 'Teren']])}` : ''}
  <div class="h h2">Kierunek</div>${peChip('kier', [['', 'Dowolny'], ['0', 'Północ'], ['90', 'Wschód'], ['180', 'Południe'], ['270', 'Zachód']])}<button class="cz kol" style="margin-top:16px" data-a="peszukaj"${pe.stan === 'szukam' ? ' disabled' : ''}>Znajdź pętlę</button>${wyn}</div>`;
});
document.addEventListener('input', (e) => { if (e.target.id === 'pe-dl') { pe.km = Number(e.target.value); $('#pe-km').textContent = `${pe.km} km`; } if (e.target.id === 'pe-q') { pe.q = e.target.value; } });
async function peStart() {
  if (pe.start === 'dom') { return (spP() || { dom: SP_MYSZKOW }).dom; } if (SP_START[pe.start]) { return SP_START[pe.start][1]; }
  if (pe.start === 'gps') { return new Promise((ok, zle) => { navigator.geolocation.getCurrentPosition((p) => ok([p.coords.longitude, p.coords.latitude]), () => zle(new Error('Brak dostępu do lokalizacji. Wybierz inny start.'))); }); }
  const l = pe.q.trim() ? await TEREN.searchPlaces(pe.q.trim()).catch(() => []) : []; if (!l.length) { throw new Error('Nie znam takiej miejscowości. Sprawdź pisownię.'); } return [l[0].lon, l[0].lat];
}
const peRys = () => { if (teEkran() === 'petla') { rysuj(true); } };
// Próbuje kolejnych kierunków, aż ma 3 trasy o długości bliskiej zadanej. Kierunek, w którym nie ma dróg, pomija.
async function peUloz(s) {
  const l = []; let blad = null; const od = pe.kier === '' ? Math.random() * 360 : Number(pe.kier); const u = { start: s, activity: pe.a, targetKm: pe.km, terrain: pe.teren, surface: pe.a === 'bieg' ? pe.naw : 'teren' };
  for (let n = 0; n < SP.prob && l.length < SP.petli; n += 1) {
    const kat = pe.kier === '' ? od + n * 137 : od + Math.ceil(n / 2) * 14 * (n % 2 ? 1 : -1);
    try { const [x] = await TEREN.generateLoops({ ...u, bearing: ((kat % 360) + 360) % 360 }, 1); if (Math.abs(x.km - u.targetKm) / u.targetKm <= SP.odchyl) { l.push(x); wstaw('pe-st', `Mam ${l.length} z ${SP.petli} tras`); } } catch (x) { blad = x; }
  }
  if (!l.length && blad) { throw blad; }
  const st = (x) => x.ascentM / x.km; return l.sort((a, b) => (Math.round(a.dangerKm) - Math.round(b.dangerKm)) || (pe.teren === 'plasko' ? st(a) - st(b) : st(b) - st(a)));
}
AK.peszukaj = async () => {
  if (pe.stan === 'szukam') { return; } pe.stan = 'szukam'; pe.l = []; peRys();
  try { const s = await peStart(); pe.l = await peUloz(s); pe.stan = pe.l.length ? '' : 'Nie znalazłem trasy. Zmień długość albo start.'; } catch (x) { pe.stan = /Brak dostępu|Nie znam|Serwer/.test(x.message) ? x.message : 'Nie udało się ułożyć trasy. Spróbuj za chwilę.'; }
  peRys(); const c = $('[data-a=petlaw]'); if (c) { c.scrollIntoView({ block: 'center' }); }
};
AK.peust = (k, b) => { const w = b.dataset.w; pe[k] = w; pe.stan = pe.stan === 'szukam' ? 'szukam' : ''; if (k === 'a') { pe.km = SP.km[w][2]; } rysuj(true); };
AK.petlaw = (n) => { pe.w = Number(n); idz('petlaw'); };
let peMapa = null;
E.petlaw = zTeren('Pętla', () => { const x = pe.l[pe.w]; if (!x) { return E.petla(); } setTimeout(peMapuj, 0); return `<div class="s">${gora('Pętla')}<div class="h h1" style="margin:0 4px 8px;font-size:33px">${teKm(x.km)}, ${esc(PE_A[pe.a].toLowerCase())}</div><p style="margin:0 4px 14px">${peOpis(x)}.</p><div id="pe-mapa" class="pemapa">${teCzek('Wczytuję mapę')}</div><button class="cz kol" data-a="pegpx">Zapisz plik GPX</button><div class="telks" style="margin-top:12px">${teLink(TEREN.startNavigationUrl(x), 'Nawiguj na start')}</div></div>`; });
async function peMapuj() {
  if (peMapa) { peMapa.remove(); peMapa = null; } try { await teMapaWez(); } catch { wstaw('pe-mapa', 'Brak internetu, mapa się nie wczytała.'); return; }
  const w = $('#pe-mapa'); const x = pe.l[pe.w]; if (!w || !x) { return; } w.innerHTML = ''; const c = x.coords.map((q) => [q[0], q[1]]); const K = TEREN.KAFLE; MAPA.setWorkerUrl(new URL(`mapa-worker.js?w=${TE_WERSJA}`, location.href).href);
  const lon = c.map((q) => q[0]); const lat = c.map((q) => q[1]); const kreska = (l) => ({ type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: l } } });
  peMapa = new MAPA.Map({ container: w, bounds: [[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], fitBoundsOptions: { padding: { top: 26, left: 26, right: 26, bottom: 60 } }, attributionControl: { compact: true }, style: { version: 8, sources: { topo: { type: 'raster', tiles: [K.TOPO_TILES], tileSize: 256, maxzoom: 17, attribution: 'OpenTopoMap (CC-BY-SA)' }, tr: kreska([c]), zl: kreska(x.dangerLines) }, layers: [{ id: 'topo', type: 'raster', source: 'topo' }, { id: 'tr', type: 'line', source: 'tr', paint: { 'line-color': '#1446c8', 'line-width': 4 } }, { id: 'zl', type: 'line', source: 'zl', paint: { 'line-color': '#d11f1f', 'line-width': 5 } }] } });
  new MAPA.Marker({ color: '#c25a00' }).setLngLat(c[0]).addTo(peMapa);
}
AK.pegpx = () => { const x = pe.l[pe.w]; if (x) { tePlik(TEREN.toGpx(x, `Pętla ${teKm(x.km)}`), `petla-${Math.round(x.km)}km.gpx`); } };

// ----- Zdjęcia z książki przy ćwiczeniach i test raz w miesiącu -----
AK.spzdj = (d, b) => { const z = spF()[d]; if (z) { arkusz(`<img src="data:image/webp;base64,${z}" alt="" style="width:100%;border-radius:14px;display:block"><p style="margin:12px 4px 0">${b.dataset.t}</p>`); } };
const spStZest = E.zestaw; E.zestaw = (id) => { const h = spStZest(id); const n = spP() && spP().noty[id]; return n && teJest() ? h.replace(/<div class="ka"><h3>Warto wiedzieć/, (x) => `<div class="ka"><h3>Dla Ciebie</h3><p>${esc(n)}</p></div>${x}`) : h; };
const spStRoz = E.rozruch; E.rozruch = () => { const h = spStRoz(); if (!teJest()) { return h; } const d = SP_ZESTAWY.indexOf(spDzis()); const z = TEREN.ZEST.filter((x) => x.g === 'dzien')[d];
  return h.replace('<div class="kafy k4">', (x) => `<button class="zm" style="margin-bottom:14px" data-a="zestaw" data-id="${z.id}"><span>Dziś: ${esc(z.t)}<small>${roZrob(z.id) ? 'zrobione' : esc(z.m)}</small></span>${i('dal', 20)}</button>${x}`).replace('<div class="h h2">Przy okazji', (x) => `${spP() ? `<div class="h h2">Siłownia pod bieganie</div><div class="kafy">${roGr('silownia')}</div>` : ''}${x}`).replace(/<\/div>$/, () => `<div class="h h2">Test raz w miesiącu</div><div class="ka">${TEREN.TESTY.map((t, n) => `<div class="ro rop"><span class="rorys">${miniOb(CW[OBR_TEST_M[n]] ? CW[OBR_TEST_M[n]].ob : OBR_TEST_M[n])}</span><div><p><b>${esc(t.n)}.</b> ${esc(t.j)} Cel: ${esc(t.c[0].toLowerCase() + t.c.slice(1))}</p>${roJak({ n: '', c: OBR_TEST_M[n] })}</div></div>`).join('')}</div></div>`); };

// ----- Co nowego -----
const SP_NOWE = [['1.01.2027', 'Obrazy w HYROX i innych treningach na czas', ['HYROX w pracy, HYROX krótko, cross i interwały w domu: animacja przy każdej stacji, także w trakcie treningu.', 'Trzy nowe ćwiczenia w bazie: przysiad z wypchnięciem hantla, bieg i airbike.']], ['1.01.2027', 'Dokładny opis każdego ćwiczenia', ['Wszystkie 199 ćwiczeń: pozycja wyjściowa, ruch krok po kroku, oddech, co masz czuć i czego unikać.', 'Rozgrzewki i lekkie ćwiczenia po złej nocy opisane tak samo, prostszymi nazwami.']], ['1.01.2027', 'Obraz przy każdym ćwiczeniu', ['29 nowych animacji: lekkie rzeczy po złej nocy, ćwiczenia z książki i test kostki.', 'Gotowe zestawy, programy po urazie i testy sprawności pokazują ruch od razu na liście.']], ['1.01.2027', 'Po złej nocy bez treningu', ['Mniej niż 5 godzin snu, słaba ocena z Garmina albo noc zarwana do rana: Trener odpuszcza trening na dziś.', 'Przycisk „Miałem złą noc” pod gotowością i 12 nowych, bardzo lekkich rzeczy na takie dni.']], ['1.01.2027', 'Gotowe zestawy ze zdjęciami', ['Lista zestawów od razu w zakładce Ćwiczenia: przed biegiem, rano, na macie, z gumą, piłką i rollerem.', 'Duże zdjęcia i opisy krok po kroku, tak jak w SportApp.']], ['31.12.2026', 'Lepsze animacje ćwiczeń', ['36 nowych ruchomych ćwiczeń: deski, brzuch, plecy, biodra, guma, beret, piłka i wałek.', 'Siad 90/90, czwórka, otwieranie kolan, noga na boku i rolowanie pośladka zrobione od nowa.']], ['31.12.2026', 'Wszystko ze SportApp w jednym miejscu', ['Wielkie plany, Korona Ultra, triathlony i wyzwania.', 'Nowa pętla: trasa z domu albo z dowolnej miejscowości, z plikiem GPX.', 'Foto i sport: mgły, inwersje i ładne światło na najbliższe dni.', 'Zdjęcia z książki przy ćwiczeniach i test sprawności raz w miesiącu.']], ['31.12.2026', 'Cała historia i raport poranny', ['Treningi od 2013 roku, zdrowie, HYROX i triathlon na jednym ekranie.', 'Raport poranny, trend z 6 tygodni i propozycja ruchu na kolejne dni.']], ['27.12.2026', 'Na dworze i codzienny ruch', ['Pogoda, góry, inwersja, kamery, inspiracje i mapa.', 'Zestawy przed i po treningu, pigułki wiedzy i kalkulatory.', 'Sen z ostatniej nocy oddzielony od średniej, dni służby prosto z grafiku.']], ['24.12.2026', 'Zawody, kokpit i ruchome ćwiczenia', ['Wyniki zawodów i kokpit na telefonie.', 'Animacje ćwiczeń, uwagi po treningu i dziennik.']], ['22.12.2026', 'Zegarek, pogoda i powiadomienia', ['Ocena treningu z zegarka i poranne powiadomienie.', 'HYROX i całe ciało na siłowni w pracy, testy formy.', 'Posiłki z wymianą i gotowaniem na zapas.']], ['20.12.2026', 'Ocena trenera po biegu', ['Każdy bieg dostaje ocenę i wskazówkę z książek.']], ['19.12.2026', 'Trener 2.0', ['Nowy wygląd, ciemny tryb, gotowość do treningu i wyzwania na bieżni.']], ['18.12.2026', 'Pierwsza wersja Trenera', ['Plan, ćwiczenia i jedzenie w jednej aplikacji.']]];
E.nowosci = () => { const k = ([d, t, l]) => `<div class="ka"><small class="m">${d}</small><h3>${esc(t)}</h3>${l.map((x) => `<p class="tep">${esc(x)}</p>`).join('')}</div>`; return `<div class="s">${gora('Co nowego')}${SP_NOWE.map(k).join('')}${spP() ? `<div class="h h2">Wcześniej, w SportApp</div>${spP().nowe.map((x) => k([x.d, x.t, x.l])).join('')}` : ''}</div>`; };

// ----- Wejścia -----
Object.assign(ZAKL, { plany: 'dzis', korona: 'dzis', tri: 'dzis', start2: 'dzis', petla: 'dzis', petlaw: 'dzis', nowosci: 'dzis' }); AK.start2 = (d) => idz('start2', d);
const spStDzis = E.dzis; E.dzis = () => spStDzis().replace(/<\/div>\s*$/, () => `<button class="zm spnow" data-a="idzt" data-id="nowosci"><span>Co nowego w aplikacji</span>${i('dal', 20)}</button></div>`);

const ZE_SZER = 720; const ZE_LISTA = [{"id":"g-przed-biegiem","s":"Przed biegiem","t":"Aktywacja przed biegiem","m":"6 min · 7 ćwiczeń · Mata, Beret","z":"wypychanie-bioder","b":[{"t":"Pośladki i biodra","c":[{"n":"Wypychanie bioder","z":"wypychanie-bioder","i":"12","j":"powtórzeń","k":["Połóż się na plecach. Kolana zgięte pod kątem prostym, stopy na ziemi.","Unieś miednicę, aż kolana, biodra i barki utworzą prostą linię. Zatrzymaj na 2 sekundy.","Dociśnij pięty do ziemi i napnij pośladki - to one pracują, nie plecy."],"x":"Nie wyginaj lędźwi w łuk na górze.","u":"Na zdjęciu wersja trudniejsza - z jedną nogą w górze. Zacznij od obu stóp na ziemi.","c":"mostek1"},{"n":"Otwieranie kolana na boku","z":"kolano-na-boku","i":"12","j":"na stronę","k":["Połóż się na boku. Nogi zgięte pod kątem 90°, stopy złączone.","Unoś górne kolano, stopy cały czas razem.","Biodra stoją w miejscu - ruch robi tylko udo."],"x":"Nie odchylaj miednicy do tyłu, gdy kolano idzie w górę.","c":"muszla"}]},{"t":"Brzuch i plecy","c":[{"n":"Deska niska","z":"deska-niska","i":"30","j":"sekund","k":["Oprzyj się na przedramionach. Łokcie pod barkami.","Ciało w jednej linii od pięt po czubek głowy.","Napnij brzuch i pośladki. Oddychaj spokojnie."],"x":"Biodra ani za nisko, ani za wysoko. Nie wyginaj lędźwi.","c":"deskan"},{"n":"Piesek","z":"piesek","i":"8","j":"na stronę","k":["Klęk podparty: dłonie pod barkami, kolana pod biodrami.","Wyprostuj prawą rękę i lewą nogę. Wytrzymaj 2 sekundy, potem zmień strony.","Plecy płaskie jak stół - jakby na lędźwiach stała szklanka wody."],"x":"Nie unoś nogi wyżej niż biodro.","c":"piesek"},{"n":"Deska wysoka - kolano do brzucha","z":"deska-kolano","i":"10","j":"na stronę","k":["Deska na prostych rękach, dłonie pod barkami.","Zegnij nogę i przyciągnij kolano do brzucha. Wróć i zmień nogę.","Spokojne tempo - to kontrola, nie sprint."],"x":"Biodra nie podskakują przy każdym ruchu.","c":"wspinacz"}]},{"t":"Stopy i balans","c":[{"n":"Jaskółka na berecie","z":"jaskolka-beret","i":"5","j":"na stronę","k":["Stań na berecie. Unieś jedną nogę w tył i jednocześnie pochyl tułów do przodu.","Tułów i noga w jednej linii, równolegle do ziemi. Dotknij dłonią stopy i wróć do pionu.","Kolano nogi podporowej lekko ugięte."],"x":"Nie skręcaj bioder - miednica cały czas równo.","c":"jaskolka-beret"},{"n":"Zegar na berecie","z":"zegar-beret","i":"5","j":"na stronę","k":["Stań jedną nogą na berecie. Ręce w bok dla balansu.","Drugą nogą zatocz półkole: od przodu, przez bok, do tyłu. I z powrotem.","Stopa w powietrzu przez cały czas."],"x":"Kolano nogi podporowej nie ucieka do środka.","c":"zegar-beret"}]}]},{"id":"g-poranny-rozruch","s":"Rano, przed śniadaniem","t":"Poranny rozruch","m":"17 min · 13 ćwiczeń · Mata","z":"wypychanie-bioder","b":[{"t":"Brzuch","c":[{"n":"Brzuszki klasyczne","z":"","i":"30","j":"powtórzeń","k":["Połóż się na plecach. Nogi ugięte, stopy na ziemi.","Unoś barki nad ziemię i wracaj.","Wydech przy unoszeniu, wdech przy opuszczaniu."],"x":"Lędźwia cały czas dociśnięte do ziemi. Nie ciągnij głowy rękami.","c":"brzuszki"},{"n":"Brzuszki skośne","z":"","i":"30","j":"powtórzeń","k":["Połóż się na plecach, zegnij nogi. Dłonie pod głową, na wysokości karku.","Unieś klatkę piersiową i skręć się do prawego kolana, potem do lewego.","Skręt robi tułów, nie łokieć."],"x":"Nie szarp karku dłońmi.","c":"brzuszki-skosne"},{"n":"Dolne mięśnie brzucha","z":"","i":"30","j":"powtórzeń","k":["Połóż się na plecach. Unieś zgięte nogi - w biodrach i kolanach kąt 90°.","Naprzemiennie opuszczaj nogi tuż nad ziemię.","Ruch powolny, bez bujania."],"x":"Jeśli lędźwia odrywają się od ziemi, opuszczaj nogi mniej nisko.","c":"dolne-brzucha"}]},{"t":"Plecy i pośladki","c":[{"n":"Unoszenie bioder","z":"wypychanie-bioder","i":"30","j":"powtórzeń","k":["Połóż się na plecach. Kolana zgięte, stopy na ziemi.","Unieś miednicę, aż kolana, biodra i barki utworzą prostą linię.","Na górze napnij pośladki."],"x":"Nie wyginaj lędźwi w łuk.","u":"Na zdjęciu wersja z jedną nogą w górze. Tu obie stopy na ziemi.","c":"mostek1"},{"n":"Grzbiety","z":"","i":"30","j":"powtórzeń","k":["Połóż się na brzuchu.","Unieś wyciągnięte ponad głowę ręce i klatkę piersiową. Wytrzymaj chwilę.","Wzrok w ziemię, szyja przedłużeniem kręgosłupa."],"x":"Nie odrzucaj głowy do tyłu.","c":"superman"},{"n":"Piesek","z":"piesek","i":"15","j":"na stronę","k":["Klęk podparty: dłonie pod barkami, kolana pod biodrami.","Wyprostuj prawą rękę i lewą nogę. Wytrzymaj chwilę, zmień strony.","Plecy płaskie jak stół."],"x":"Nie unoś nogi wyżej niż biodro.","c":"piesek"}]},{"t":"Ramiona","c":[{"n":"Pompki","z":"","i":"30","j":"powtórzeń","k":["Dłonie nieco szerzej niż barki, ciało w jednej linii.","Opuść klatkę nisko nad ziemię i wypchnij się w górę.","Brzuch i pośladki napięte przez cały czas."],"x":"Biodra nie opadają. Jeśli 30 to za dużo, podziel na 2-3 serie.","c":"pompki"}]},{"t":"Deski","c":[{"n":"Deska niska","z":"deska-niska","i":"30","j":"sekund","k":["Oprzyj się na przedramionach. Łokcie pod barkami.","Ciało w jednej linii od pięt po czubek głowy.","Napnij brzuch i pośladki."],"x":"Biodra ani za nisko, ani za wysoko.","c":"deskan"},{"n":"Deska boczna","z":"","i":"30","j":"sekund na stronę","k":["Połóż się na boku. Oprzyj się na przedramieniu, łokieć pod barkiem.","Unieś biodra - ciało w jednej linii od stóp po głowę.","Po 30 sekundach zmień stronę."],"x":"Biodra nie opadają do ziemi.","c":"deska"},{"n":"Deska wysoka","z":"","i":"30","j":"sekund","k":["Pozycja jak do pompki: ręce proste, dłonie pod barkami.","Ciało w jednej linii od pięt po głowę.","Napnij brzuch i pośladki."],"x":"Nie zapadaj się w barkach.","c":"deska-wysoka"},{"n":"Mountain climber","z":"deska-kolano","i":"15","j":"na stronę","k":["Deska wysoka, dłonie pod barkami.","Naprzemiennie przyciągaj kolana do klatki piersiowej.","Tempo równe, oddech spokojny."],"x":"Biodra nie podskakują w górę.","c":"wspinacz"}]},{"t":"Na koniec","c":[{"n":"Rozciąganie brzucha","z":"","i":"20","j":"sekund","k":["Połóż się na brzuchu. Dłonie na ziemi na wysokości barków.","Powoli unieś barki, prostując ręce.","Biodra zostają na ziemi."],"x":"Bez bólu w lędźwiach - unieś się tylko tyle, ile idzie swobodnie.","c":"sfinks"},{"n":"Rozciąganie pleców","z":"","i":"20","j":"sekund","k":["Klęk podparty. Dłonie na wysokości barków.","Obniżaj biodra w kierunku pięt.","Postaraj się całkowicie usiąść na piętach."],"x":"Dłonie zostają w miejscu - to one rozciągają plecy.","c":"dziecko"}]}]},{"id":"g-deska-i-brzuch","s":"W domu, na macie","t":"Deska i brzuch","m":"22 min · 14 ćwiczeń · 2 rundy · Mata","z":"deska-niska","b":[{"t":"Deski","c":[{"n":"Deska niska","z":"deska-niska","i":"20","j":"sekund","k":["Oprzyj się na przedramionach. Łokcie pod barkami.","Ciało w jednej linii od pięt po czubek głowy.","Napnij brzuch i pośladki."],"x":"Nie wyginaj lędźwi. Biodra ani za nisko, ani za wysoko.","c":"deskan"},{"n":"Deska boczna","z":"","i":"20","j":"sekund na stronę","k":["Połóż się na boku. Przedramię na ziemi, łokieć pod barkiem.","Unieś biodra - ciało w jednej linii.","Zmień stronę."],"x":"Biodra nie opadają.","c":"deska"},{"n":"Deska tyłem","z":"","i":"20","j":"sekund","k":["Usiądź, oprzyj dłonie za sobą, palce w stronę stóp.","Unieś biodra - ciało w jednej linii od pięt po barki.","Napnij pośladki."],"x":"Nie zapadaj się w barkach.","c":"deska-tylem"},{"n":"Deska wysoka - ręka i noga","z":"deska-reka-noga","i":"6","j":"na stronę","k":["Deska na prostych rękach.","Unieś do wyprostu prawą nogę i lewą rękę - jako przedłużenie tułowia. Po chwili zmień stronę.","Łatwiej: najpierw sama ręka, potem sama noga."],"x":"Biodra nie skręcają się w bok.","c":"deska-reka-noga"},{"n":"Deska wysoka - kolano, noga, łokieć","z":"deska-noga-gora","i":"6","j":"na stronę","k":["Z deski wysokiej przyciągnij kolano do brzucha.","Wyprostuj nogę jako przedłużenie tułowia i unieś ją jak najwyżej.","Opuść do linii tułowia, przyciągnij kolano do łokcia i odstaw nogę."],"x":"Przy unoszeniu nogi nie wyginaj lędźwi.","c":"deska-noga-gora"},{"n":"Mountain climber - kolano do boku","z":"deska-kolano-lokiec","i":"10","j":"na stronę","k":["Deska wysoka.","Prawe kolano do prawego łokcia, lewe do lewego - na przemian.","Tempo równe."],"x":"Biodra nie podskakują.","c":"deska-kolano-lokiec"},{"n":"Deska niska - bujanie","z":"","i":"12","j":"powtórzeń","k":["Deska niska.","Bujaj się do przodu i do tyłu.","Stopy i przedramiona nie odrywają się od ziemi."],"x":"Ciało cały czas w jednej linii.","c":"deska-bujanie"},{"n":"Deska niska - skręty bioder","z":"","i":"12","j":"powtórzeń","k":["Deska niska.","Skręcaj biodra raz w prawo, raz w lewo.","Barki stoją w miejscu."],"x":"Nie opuszczaj bioder do ziemi.","c":"deska-skrety"},{"n":"Z deski niskiej do wysokiej","z":"","i":"10","j":"powtórzeń","k":["Zacznij w desce niskiej.","Wejdź na proste ręce - jedna, potem druga.","Wróć na przedramiona."],"x":"Biodra nie kołyszą się na boki.","c":"deska-nisko-wysoko"}]},{"t":"Brzuch","c":[{"n":"Wioślarz","z":"wioslarz","i":"12","j":"powtórzeń","k":["Siad równoważny.","Wyprostuj obie nogi nad ziemią i jednocześnie przyciągnij ramiona do tułowia - jak przy wiosłowaniu.","Wróć do zgięcia nóg."],"x":"Czujesz lędźwia - zmniejsz zakres.","c":"wioslarz"},{"n":"Wioślarz skośny","z":"wioslarz-skosny","i":"6","j":"na stronę","k":["Siad równoważny, jak w wioślarzu.","Wyprostuj nogi i przyciągnij ramiona.","Skręcaj nogi w lewo, a tułów w prawo. I na odwrót."],"x":"Nie garb się.","c":"wioslarz-skosny"},{"n":"Brzuszki do wyprostowanych nóg","z":"brzuszki-proste","i":"12","j":"powtórzeń","k":["Połóż się na plecach. Unieś wyprostowane nogi - kąt 90° z tułowiem.","Unoś barki nad ziemię.","Dotykaj dłońmi palców u stóp."],"x":"Nogi nie opadają w stronę głowy.","c":"brzuszki-proste"},{"n":"Brzuszki skośne II","z":"","i":"10","j":"na stronę","k":["Połóż się na plecach, zegnij nogi, dłonie za głowę.","Unieś prawą nogę i jednocześnie lewą rękę z klatką.","Dotknij dłonią palców u stóp. Na przemian."],"x":"Nie szarp się - ruch płynny.","c":"brzuszki-skosne-2"},{"n":"Dolne mięśnie brzucha II","z":"","i":"10","j":"na stronę","k":["Połóż się na plecach. Unieś wyprostowane nogi.","Naprzemiennie opuszczaj nogi tuż nad ziemię.","Lędźwia dociśnięte do podłoża."],"x":"Lędźwia się odrywają - zegnij kolana albo opuszczaj nogi mniej nisko.","c":"dolne-brzucha-2"}]}]},{"id":"g-plecy-i-posladki","s":"W domu, na macie","t":"Plecy i pośladki","m":"27 min · 14 ćwiczeń · 2 rundy · Mata","z":"piesek","b":[{"t":"Plecy","c":[{"n":"Grzbiety I","z":"","i":"8","j":"na stronę","k":["Połóż się na brzuchu, ręce wyciągnięte przed siebie.","Unieś wyprostowaną lewą rękę i prawą nogę.","Opuść i zmień strony."],"x":"Unoś nisko - wystarczy kilka centymetrów.","c":"grzbiety-1"},{"n":"Grzbiety II","z":"","i":"10","j":"powtórzeń","k":["Połóż się na brzuchu. Unieś wyprostowane ręce.","Trzymając je w powietrzu, ściągnij łopatki.","Zegnij ręce w łokciach i przyciągnij je do boków."],"x":"Wzrok w ziemię, nie odrzucaj głowy.","c":"grzbiety-2"},{"n":"Grzbiety III - żabka","z":"","i":"10","j":"powtórzeń","k":["Połóż się na brzuchu.","Unieś głowę i klatkę piersiową.","Rękami wykonuj ruchy jak w pływaniu żabką."],"x":"Nie zadzieraj brody.","c":"grzbiety-3"},{"n":"Piesek","z":"piesek","i":"8","j":"na stronę","k":["Klęk podparty: dłonie pod barkami, kolana pod biodrami.","Wyprostuj prawą rękę i lewą nogę. Wytrzymaj chwilę.","Zmień strony."],"x":"Plecy płaskie, noga nie wyżej niż biodro.","c":"piesek"},{"n":"Piesek II","z":"","i":"10","j":"na stronę","k":["Klęk podparty.","Odwiedź w bok nogę zgiętą pod kątem 90° w biodrze i kolanie.","Wróć i powtórz."],"x":"Bez skręcania kręgosłupa i miednicy.","c":"piesek-2"},{"n":"Pompki z unoszeniem nogi","z":"","i":"6","j":"na stronę","k":["Pozycja do pompki.","Uginając ręce, podnieś jedną nogę. Prostując - odstaw ją.","Potem druga noga."],"x":"Biodra nie opadają.","c":"pompki-noga"}]},{"t":"Pośladki","c":[{"n":"Wypychanie bioder","z":"","i":"12","j":"powtórzeń","k":["Połóż się na plecach, nogi zgięte pod kątem prostym.","Unieś miednicę. Ruchy góra-dół albo wytrzymaj do 30 sekund.","Pięty dociśnięte do ziemi."],"x":"Nie wyginaj lędźwi w łuk.","c":"mostek1"},{"n":"Wypychanie bioder na jednej nodze","z":"wypychanie-bioder","i":"8","j":"na stronę","k":["Połóż się na plecach, zegnij nogi, unieś miednicę.","Wyprostuj jedną nogę i podnieś ją.","Opuść biodra i zmień nogę."],"x":"Miednica nie opada na stronę uniesionej nogi.","c":"noga1"},{"n":"Pięta do kolana","z":"","i":"8","j":"na stronę","k":["Połóż się na plecach, zegnij nogi i unieś biodra.","Prawą piętą dotknij lewego kolana i na odwrót.","Trudniej: ręce w górze."],"x":"Biodra nie opadają przy zmianie nogi.","c":"pieta-kolano"}]},{"t":"Biodra - na boku","c":[{"n":"Otwieranie kolana","z":"kolano-na-boku","i":"12","j":"na stronę","k":["Połóż się na boku, nogi zgięte pod kątem 90°, stopy złączone.","Unoś górne kolano.","Biodra nieruchome."],"x":"Nie odchylaj miednicy do tyłu.","c":"muszla"},{"n":"Noga nad nogą","z":"","i":"10","j":"na stronę","k":["Połóż się na boku, nogi zgięte pod kątem 90°.","Wyprostuj górną nogę i unieś ją.","Opuszczaj tuż nad ziemię przed dolną nogą."],"x":"Tułów nie kołysze się.","c":"noga-nad-noga"},{"n":"Kółka nogą","z":"","i":"10","j":"na stronę","k":["Połóż się na boku, nogi zgięte pod kątem 90°.","Wyprostuj górną nogę i unieś ją.","Kreśl kółka na zewnątrz i do wewnątrz."],"x":"Kółka małe, kontrolowane.","c":"kolka"},{"n":"Krok biegowy na boku","z":"","i":"10","j":"na stronę","k":["Połóż się na boku, nogi zgięte pod kątem 90°.","Wyprostuj górną nogę i unieś ją.","Wykonuj nią ruch jak w kroku biegowym."],"x":"Biodra nie skręcają się.","c":"krok-biegowy"},{"n":"Skręty kolan","z":"","i":"8","j":"na stronę","k":["Połóż się na plecach, zegnij nogi i połącz stopy.","Skręcaj złączone kolana raz na prawą, raz na lewą stronę.","Barki przy ziemi."],"x":"Ruch spokojny, bez szarpania.","c":"skrety-kolan"}]}]},{"id":"g-z-guma","s":"Na wyjeździe","t":"Z gumą","m":"23 min · 13 ćwiczeń · 2 rundy · Guma","z":"guma-biegacz","b":[{"t":"Ramiona, barki i plecy","c":[{"n":"Biegacz","z":"guma-biegacz","i":"30","j":"sekund","k":["Stań na środku gumy, końce w dłoniach.","Poruszaj rękami jak w czasie biegania.","Poczuj opór."],"x":"Łokcie blisko ciała, barki luźne.","c":"guma-biegacz"},{"n":"Unoszenie rąk w bok","z":"guma-rece-bok","i":"12","j":"powtórzeń","k":["Stań na środku gumy, chwyć jej końce.","Unoś ręce w bok.","Opuszczaj powoli."],"x":"Nie unoś barków do uszu.","c":"guma-rece-bok"},{"n":"Biceps","z":"","i":"12","j":"powtórzeń","k":["Stań na środku gumy, chwyć jej końce.","Zginaj ręce w łokciach.","Łokcie blisko ciała."],"x":"Nie bujaj tułowiem.","c":"guma-biceps"},{"n":"Triceps","z":"","i":"12","j":"powtórzeń","k":["Stań na środku gumy, chwyć jej końce.","Unieś ręce nad głowę i napnij gumę.","Zegnij ręce w łokciach i wyprostuj."],"x":"Łokcie wskazują w górę, nie na boki.","c":"guma-triceps"},{"n":"Wznosy w przód","z":"","i":"12","j":"powtórzeń","k":["Stań na środku gumy, chwyć jej końce.","Wznoś wyprostowane ręce do przodu.","Do wysokości barków."],"x":"Nie odchylaj się do tyłu.","c":"guma-wznosy"},{"n":"Narciarz","z":"","i":"12","j":"powtórzeń","k":["Przywiąż gumę do drabinki lub drążka ok. 2-2,5 m nad ziemią.","Chwyć końce i wykonaj ruch jak narciarz biegowy w stylu klasycznym.","Jakbyś chciał się odepchnąć - ściągnij gumę w dół."],"x":"Brzuch napięty, plecy proste.","c":"guma-narciarz"},{"n":"Kolano do łokcia z gumą","z":"guma-kolano","i":"10","j":"na stronę","k":["Zawiąż gumę na lewej stopie, koniec chwyć prawą ręką.","Stań na prawej nodze.","Przyciągnij lewe kolano do brzucha, a prawy łokieć do lewego kolana."],"x":"Trudniej: stań na berecie.","c":"guma-kolano"},{"n":"Ręce w górę i w bok","z":"guma-x","i":"12","j":"powtórzeń","k":["Stań na gumie w lekkim rozkroku.","Złap po przekątnej jej końce.","Unoś ręce w górę i w bok."],"x":"Nie wyginaj lędźwi.","c":"guma-x"}]},{"t":"Nogi","c":[{"n":"Marsz z gumą","z":"","i":"10","j":"kroków na stronę","k":["Zawiąż gumę wokół kolan.","Wykonaj krok odstawno-dostawny.","3-4 kroki w bok i z powrotem."],"x":"Kolana nie schodzą się do środka.","c":"potwor"},{"n":"Przysiady z gumą","z":"","i":"12","j":"powtórzeń","k":["Stań na gumie, trzymaj ją w wyprostowanych rękach przed sobą.","Zrób przysiad.","Trudniej: guma skrzyżowana w rękach."],"x":"Kolana nie wyprzedzają stóp.","c":"gprzys"},{"n":"Cztery strony świata","z":"","i":"10","j":"na kierunek","k":["Przywiąż gumę do nogi stołu, drugi koniec załóż na kostkę.","Przodem do stołu: noga do tyłu. Tyłem: noga do przodu.","Bokiem: noga do środka, potem na zewnątrz. Zmień nogę."],"x":"Tułów nieruchomy.","c":"guma-4-strony"},{"n":"Odwodzenie nogi na boku","z":"","i":"12","j":"na stronę","k":["Zawiąż gumę wokół nóg na wysokości kostek.","Połóż się na boku.","Odwodź górną nogę."],"x":"Stopa nie obraca się w górę.","c":"nogabok"},{"n":"Otwieranie kolan z gumą","z":"","i":"12","j":"na stronę","k":["Zawiąż gumę tuż powyżej kolan. Połóż się na boku.","Zegnij lekko kolana - stopy w linii z tułowiem.","Odwiedź kolana do góry, stopy złączone."],"x":"Miednica nieruchoma.","c":"muszla"}]}]},{"id":"g-stopy-i-kostki","s":"Przed górami","t":"Stopy i kostki","m":"9 min · 6 ćwiczeń · 2 rundy · Beret","z":"jaskolka-beret","b":[{"t":"Balans","c":[{"n":"Jaskółka","z":"jaskolka-beret","i":"5","j":"na stronę","k":["Stań na berecie. Unieś jedną nogę w tył, pochyl tułów do przodu.","Tułów i noga w jednej linii, równolegle do ziemi.","Dotknij dłonią stopy i wróć do pionu."],"x":"Miednica równo, bez skręcania.","c":"jaskolka-beret"},{"n":"Zegar","z":"zegar-beret","i":"5","j":"na stronę","k":["Stań jedną nogą na berecie.","Drugą nogą zatocz półkole od przodu do tyłu.","I z powrotem."],"x":"Kolano nogi podporowej nie ucieka do środka.","c":"zegar-beret"},{"n":"Kolano do łokcia","z":"","i":"10","j":"na stronę","k":["Stań lewą nogą na berecie.","Przyciągnij prawe kolano do lewego łokcia.","Zmień strony."],"x":"Noga podporowa lekko ugięta.","c":"kolano-lokiec-beret"}]},{"t":"Siła nóg","c":[{"n":"Wykroki","z":"","i":"8","j":"na stronę","k":["Postaw przednią stopę na berecie.","Zrób wykrok.","Raz jedna noga na berecie, raz druga."],"x":"Kolano przedniej nogi nad stopą, nie do środka.","c":"wykroki-beret"},{"n":"Przysiady","z":"","i":"12","j":"powtórzeń","k":["Stań na berecie.","Zrób przysiad.","Plecy proste."],"x":"Kolana nie wyprzedzają stóp.","c":"przysiad-beret"},{"n":"Pistolety","z":"","i":"5","j":"na stronę","k":["Stań na jednej nodze. Drugą skieruj do przodu.","Zrób przysiad na jednej nodze.","Zmień strony."],"x":"Trudne - zacznij od płytkiego przysiadu albo przytrzymaj się czegoś.","c":"pistolet"}]}]},{"id":"g-pilka-szwedzka","s":"W domu","t":"Z piłką szwedzką","m":"13 min · 9 ćwiczeń · 2 rundy · Piłka, Mata","z":"pilka-biodra","b":[{"t":"Nogi na piłce","c":[{"n":"Biodra w górę, piłka do siebie","z":"","i":"10","j":"powtórzeń","k":["Połóż się na plecach, stopy na piłce.","Unieś biodra.","Przyciągaj piłkę do siebie."],"x":"Biodra wysoko przez całe ćwiczenie.","c":"pilka-przyciaganie"},{"n":"Jedna noga na piłce","z":"pilka-biodra","i":"8","j":"na stronę","k":["Połóż się na plecach, stopy na piłce.","Unieś biodra.","Przyciągnij jedną nogę zgiętą w kolanie do brzucha. Na przemian."],"x":"Miednica nie opada na bok.","c":"pilka-biodra"},{"n":"Kolana do brzucha","z":"","i":"10","j":"powtórzeń","k":["Pozycja jak do pompek, stopy na piłce.","Przyciągaj kolana do brzucha.","Wróć do prostych nóg."],"x":"Nie zapadaj się w lędźwiach.","c":"pilka-kolana"}]},{"t":"Ramiona i brzuch","c":[{"n":"Pompki szwedzkie","z":"","i":"10","j":"powtórzeń","k":["Oprzyj ręce o kanapę albo inne podwyższenie.","Nogi oprzyj na piłce.","Uginaj ręce w łokciach."],"x":"Ciało w jednej linii.","c":"pompki-szwedzkie"},{"n":"Turlanie","z":"","i":"10","j":"powtórzeń","k":["Uklęknij przed piłką, oprzyj na niej ramiona.","Poturlaj się po piłce do przodu.","Wróć do pozycji wyjściowej."],"x":"Czujesz lędźwia - skróć zakres.","c":"pilka-turlanie"},{"n":"Przekładanie piłki","z":"","i":"10","j":"powtórzeń","k":["Połóż się na plecach, piłka w rękach za głową.","Unieś barki i nogi, przełóż piłkę do nóg, połóż się.","Znów się unieś i zabierz piłkę rękoma."],"x":"Lędźwia przy ziemi.","c":"pilka-przekladanie"},{"n":"Siad z piłką","z":"","i":"10","j":"na stronę","k":["Usiądź z piłką w rękach.","Unieś nogi nad ziemię.","Przekładaj piłkę z jednej strony bioder na drugą."],"x":"Plecy proste, nie garb się.","c":"pilka-siad"},{"n":"Deska na piłce","z":"","i":"20","j":"sekund","k":["Pozycja jak do deski niskiej.","Przedramiona oparte na piłce.","Ciało w jednej linii."],"x":"Biodra nie opadają.","c":"pilka-deska"}]},{"t":"Balans","c":[{"n":"Klęk na piłce","z":"pilka-klek","i":"20","j":"sekund","k":["Uklęknij na piłce.","Balansuj ciałem, żeby utrzymać równowagę.","Ręce w bok."],"x":"Ćwicz z dala od mebli - możesz spaść.","c":"pilka-klek"}]}]},{"id":"g-rolowanie","s":"Po biegu","t":"Rolowanie","m":"6 min · 5 ćwiczeń · Roller","z":"","b":[{"t":"Nogi","c":[{"n":"Łydki","z":"","i":"10","j":"przejazdów na stronę","k":["Usiądź, łydka na rollerze, ręce podparte z tyłu.","Unieś biodra i powoli tocz się od kostki do kolana.","Druga noga na pierwszej - mocniejszy nacisk."],"x":"Ruch bardzo wolny. W napiętym miejscu zatrzymaj się chwilę.","c":"rollydka"},{"n":"Przód uda","z":"","i":"10","j":"przejazdów na stronę","k":["Połóż się przodem, uda na rollerze, oparcie na przedramionach.","Tocz się od biodra do kolana.","Mięśnie luźne."],"x":"Nie roluj samego kolana.","c":"roludo"},{"n":"Tył uda","z":"","i":"10","j":"przejazdów na stronę","k":["Usiądź, tył uda na rollerze, ręce z tyłu.","Unieś biodra i tocz się od pośladka do kolana.","Druga noga może leżeć na pierwszej."],"x":"Ruch wolny, bez podskakiwania.","c":"rol-tyl-uda"},{"n":"Bok uda","z":"","i":"10","j":"przejazdów na stronę","k":["Połóż się na boku, bok uda na rollerze.","Oprzyj się na przedramieniu, górna noga przed dolną.","Tocz się od biodra do kolana."],"x":"Boli mocno - przenieś więcej ciężaru na górną nogę.","c":"rol-bok-uda"},{"n":"Pośladki","z":"","i":"10","j":"przejazdów na stronę","k":["Usiądź na rollerze, jedna kostka na kolanie drugiej nogi.","Przechyl się na stronę nogi założonej.","Tocz się powoli po pośladku."],"x":"Ręce podparte z tyłu, plecy proste.","c":"rolpos"}]}]}];

// ----- Gotowe zestawy 1:1 ze SportApp: lista i ekran zestawu z dużymi zdjęciami -----
// Teksty ZE_LISTA są w zestawy-dane.js. Zdjęcia z książki są prywatne: plik -> ustawienie 'sportfoto' w bazie.
const ZE = { powiekszenie: 5, podwojneMs: 300 };
const zeSrc = (z) => `data:image/webp;base64,${spF()[z]}`; const zeMa = (z) => !!(z && spF()[z]);
const zeRoller = '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="3" y="8" width="18" height="8" rx="4"/><path d="M8 8v8M16 8v8"/></svg>';
const zePlik = () => (spF()._w === ZE_SZER ? '' : `<div class="ka"><h3>Wczytaj zdjęcia</h3><p style="margin-bottom:14px">Otwórz Trenera na komputerze i wybierz plik „Trener - zdjęcia ćwiczeń.json” z folderu trener-personalny. Telefon pobierze je sam.</p><label class="cz kol" style="cursor:pointer">Wybierz plik<input type="file" accept=".json,application/json" data-zeplik hidden></label></div>`);
const zeWiersz = (z) => `<button class="zew" data-a="zestaw" data-id="${z.id}"><span class="zeo">${zeMa(z.z) ? `<img src="${zeSrc(z.z)}" alt="" decoding="async">` : zeRoller}</span><span class="zet"><small class="zes">${esc(z.s)}</small><b>${esc(z.t)}</b><small>${esc(z.m)}</small></span>${i('dal', 20)}</button>`;
const zeLista = () => `${zePlik()}<div class="zel">${ZE_LISTA.map(zeWiersz).join('')}</div>`;
const zeStBaza = E.baza; E.baza = () => zeStBaza().replace('<label class="szuk">', (x) => `<div class="h h2">Gotowe zestawy</div>${zeLista()}<div class="h h2">Wszystkie ćwiczenia</div>${x}`);

const zeCw = (c) => `<div class="zec">${zeMa(c.z) ? `<button class="zef" data-a="zefoto" data-id="${c.z}" aria-label="Powiększ zdjęcie: ${esc(c.n)}"><img src="${zeSrc(c.z)}" alt="" decoding="async"></button>` : ''}${c.c && CW[c.c] ? ruchL(CW[c.c].ob, `data-a="cwicz" data-id="${c.c}" aria-label="Pokaż ruch: ${esc(c.n)}"`) : ''}<div class="zen"><b>${esc(c.n)}</b><span><b>${esc(c.i)}</b> ${esc(c.j)}</span></div><ul>${c.k.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p><b class="zeu">Uważaj:</b> ${esc(c.x)}</p>${c.u ? `<p class="m zeuw">${esc(c.u)}</p>` : ''}${roJak({ n: '', c: c.c })}</div>`;
const zeStZestaw = E.zestaw; E.zestaw = (id) => {
  const z = ZE_LISTA.find((x) => x.id === id); if (!z) { return zeStZestaw(id); }
  return `<div class="s">${gora('Ćwiczenia')}<div class="h h1" style="margin:0 4px 4px;font-size:33px">${esc(z.t)}</div><p class="m" style="margin:0 4px 14px">${esc(z.m)}</p>${z.z ? zePlik() : ''}${z.b.map((b) => `<div class="h h2 zeb">${esc(b.t)}</div>${b.c.map(zeCw).join('')}`).join('')}<button class="cz ${roZrob(id) ? '' : 'kol'}" data-a="rozrob" data-id="${id}">${roZrob(id) ? 'Zrobione, cofnij' : 'Zrobione'}</button></div>`;
};

document.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-zeplik]') || !e.target.files[0]) { return; }
  try {
    const p = JSON.parse(await e.target.files[0].text()); if (!p.zdjecia || p.zdjecia._w !== ZE_SZER) { throw new Error('zły plik'); }
    zapUst('sportfoto', p.zdjecia); rysuj(true); komunikat('Zdjęcia wczytane');
  } catch (x) { console.warn(x); komunikat('Nie udało się wczytać zdjęć z tego pliku'); }
});

// Zdjęcie na cały ekran: dwa palce przybliżają, jeden przesuwa, podwójne dotknięcie wraca do całości
AK.zefoto = (id) => {
  const t = document.createElement('div'); t.className = 'zep'; t.innerHTML = `<img src="${zeSrc(id)}" alt="" draggable="false"><button type="button" aria-label="Zamknij">×</button>`; document.body.append(t);
  const o = t.firstChild; let sk = 1; let x = 0; let y = 0; let odl = 0; let sk0 = 1; let cx = 0; let cy = 0; let ost = 0;
  const ust2 = () => { o.style.transform = `translate(${x}px, ${y}px) scale(${sk})`; }; const ile = (l) => Math.hypot(l[0].clientX - l[1].clientX, l[0].clientY - l[1].clientY); const chwyt = (p) => { cx = p.clientX - x; cy = p.clientY - y; };
  const klaw = (e) => { if (e.key === 'Escape') { zamknij(); } }; const zamknij = () => { t.remove(); document.removeEventListener('keydown', klaw); };
  document.addEventListener('keydown', klaw); t.lastChild.addEventListener('click', zamknij);
  t.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { odl = ile(e.touches); sk0 = sk; return; } chwyt(e.touches[0]); if (Date.now() - ost < ZE.podwojneMs) { sk = 1; x = 0; y = 0; ust2(); } ost = Date.now(); }, { passive: true });
  t.addEventListener('touchmove', (e) => { e.preventDefault(); if (e.touches.length === 2) { sk = Math.min(ZE.powiekszenie, Math.max(1, (sk0 * ile(e.touches)) / odl)); ust2(); return; } if (sk === 1) { return; } x = e.touches[0].clientX - cx; y = e.touches[0].clientY - cy; ust2(); }, { passive: false });
  t.addEventListener('touchend', (e) => { if (e.touches.length === 1) { chwyt(e.touches[0]); } });
};

// ===== Obraz przy każdym ćwiczeniu: animacja wszędzie tam, gdzie dotąd był sam tekst =====
// Na listach rusza się tylko to, co widać na ekranie (ruchy.js, data-lista). RUCHY mają też ruchy spoza bazy ćwiczeń (l-..., kostka-sciana).
const ruchL = (ob, ak = '') => (RUCHY[ob] ? `<${ak ? `button ${ak}` : 'div'} class="ruchl"><canvas width="480" height="360" data-ob="${ob}" data-lista="1"></canvas></${ak ? 'button' : 'div'}>` : '');
const ruchD = (ob) => `<div class="rys"><button class="anim" data-a="ruch" style="height:250px" aria-label="Ruch w ćwiczeniu, dotknij, żeby zatrzymać"><canvas width="480" height="360" data-ob="${ob}" data-trzymaj="0"></canvas><i></i></button>${kadryCw(ob)}</div>`;
const miniOb = (ob) => (RUCHY[ob] ? `<span class="ob dwa"><span style="background-image:url(foto/m-${ob}.webp?w=${RUCHY[ob][3]})"></span></span>` : '');

// Ćwiczenia bez własnego rysunku w pigułkach „Przy okazji” i w „Przed startem”
const OBR_RO = { 'Wykrok przy blacie': 'wykrokk', Rozciąganie: 'lydkas' };
const obRo = (m) => (m.z || m.c || m.f || !OBR_RO[m.n] ? m : { ...m, c: OBR_RO[m.n] });
// Testy sprawności: klucz testu -> ruch
const OBR_TEST = { kostka: 'kostka-sciana', przysiad: 'glebokip', noga: 'rowno', lydka: 'lydka1', deska: 'deska', zwis: 'zwis' };
const OBR_TEST_M = ['glebokip', 'kostka-sciana', 'wykrokk', 'ksiazka', 'deska'];
const obTest = (x) => ruchL(CW[x] ? CW[x].ob : x);
const obStTesty = E.testy; E.testy = () => { let n = 0; return obStTesty().replace(/<div class="ka"><h3>.*?<\/h3>/g, (x) => `${x}${obTest(OBR_TEST[TESTY[n++].k])}`); };

// Szczegółowe kroki do rozgrzewek i rozluźniania spoza bazy ćwiczeń: nazwa -> kroki
const RO_JAK = {
  'Marsz i wolny trucht': ['Zacznij od 1-2 minut zwykłego marszu, ręce luźno.', 'Przejdź w bardzo wolny trucht, prawie w tempie marszu.', 'Stawiaj krótkie kroki, stopa ląduje pod ciałem.', 'Oddychaj tak, żeby dało się mówić całymi zdaniami. Jeśli nie możesz, zwolnij.'],
  'Krążenia bioder, kolan i stóp': ['Stań na szerokość bioder, ręce połóż na biodrach. Zrób biodrami 10 wolnych kół w jedną i 10 w drugą stronę.', 'Złącz kolana, lekko je ugnij i połóż na nich dłonie. Zrób po 10 małych kółek w obie strony.', 'Oprzyj palce jednej stopy o ziemię i krąż piętą, 10 razy w każdą stronę.', 'Zmień stopę. Ruch ma być płynny i bez bólu.'],
  'Wymachy nogą w bok': ['Stań przodem do płotu lub drzewa i oprzyj o nie obie dłonie.', 'Przenieś ciężar na jedną nogę, kolano lekko ugnij.', 'Drugą, luźną nogę przesuń w bok, potem przed nogą, na której stoisz.', 'Machaj jak wahadłem, coraz szerzej. Biodra i barki patrzą do przodu.', 'Po 10 wymachach zmień nogę.'],
  'Zbieranie grzybów': ['Zrób krótki krok i postaw prostą nogę na pięcie, palce w górę.', 'Tylną nogę ugnij i cofnij biodra.', 'Pochyl się z prostymi plecami i przesuń dłonie nisko obok stopy, jakbyś podnosił coś z ziemi.', 'Wyprostuj się, zrób krok i powtórz drugą nogą.', 'Masz czuć lekkie ciągnięcie z tyłu uda nogi, która jest z przodu.'],
  'Wykrok z ręką w górze': ['Zrób długi krok do przodu, tylna noga stoi na palcach.', 'Zejdź nisko, przednie kolano jest nad stopą.', 'Ściśnij pośladek tylnej nogi i unieś wysoko rękę po tej samej stronie.', 'Zatrzymaj na 2 sekundy, poczujesz przód biodra.', 'Wstań i zrób to samo na drugą stronę.'],
  'Przysiad i wspięcie na palce': ['Stań na szerokość bioder, ręce przed sobą.', 'Cofnij biodra i zrób płytki przysiad, mniej więcej do połowy.', 'Wstań i płynnie wejdź wysoko na palce.', 'Opuść pięty i od razu zacznij następny przysiad.', 'Kolana idą nad palce stóp, plecy są proste.'],
  'Krążenia i wymachy ramion w truchcie': ['Truchtaj bardzo wolno i prosto.', 'Zrób prostymi rękami 10 szerokich kół do przodu, potem 10 do tyłu.', 'Na koniec rozkładaj ręce na boki i krzyżuj je przed klatką, 10 razy.', 'Jeśli tracisz rytm, zrób to samo w marszu.'],
  'Cwał bokiem': ['Stań bokiem do kierunku ruchu, kolana lekko ugięte.', 'Odsuń prowadzącą nogę w bok.', 'Odbij się lekko i dostaw drugą nogę w powietrzu.', 'Ląduj miękko na przodzie stóp. Stopy się nie krzyżują.', 'Po 10 krokach wróć tą samą drogą, prowadzi druga noga.'],
  'Skip C': ['Stań prosto, pochyl się minimalnie do przodu, ręce ugięte jak w biegu.', 'Uda trzymaj prawie pionowo, kolana patrzą w dół.', 'Na zmianę podbijaj pięty do pośladków.', 'Ląduj lekko na śródstopiu i przesuwaj się do przodu małymi krokami.', 'Ręce pracują w rytmie nóg. Po 20 krokach przejdź do marszu.'],
  Przebieżki: ['Wybierz prosty, równy odcinek 80-100 metrów.', 'Przez pierwsze 20-30 metrów stopniowo przyspieszaj.', 'Środek biegnij żywo, około 80-90% swojej szybkości. Barki i twarz są luźne.', 'Na końcu zwalniaj stopniowo, bez gwałtownego hamowania.', 'Wróć marszem lub truchtem i zacznij następną, gdy oddech się uspokoi.'],
  'Wolny trucht i marsz': ['Ostatnie 2-3 minuty biegu przebiegnij wyraźnie wolniej.', 'Przejdź do marszu, ręce opuść luźno.', 'Idź przynajmniej 2-3 minuty, aż oddech się uspokoi.', 'Dopiero potem zacznij się rozciągać.'],
  'Głębokie oddechy': ['Stań swobodnie albo idź bardzo wolno. Opuść barki.', 'Wdech nosem przez około 4 sekundy, brzuch się wysuwa.', 'Wydech ustami przez około 6 sekund, jak przez słomkę.', 'Zrób 5 takich oddechów. Przy zawrotach głowy oddychaj zwyczajnie.'],
  'Szyja, barki i tułów': ['Stań prosto. Przechyl ucho w stronę barku i trzymaj 15 sekund, potem w drugą stronę.', 'Zrób barkami 10 wolnych kół do tyłu.', 'Unieś prawą rękę nad głowę i przechyl tułów w lewo. Trzymaj 15 sekund.', 'Zmień stronę. Nie pochylaj się przy tym do przodu.'],
  'Opad tułowia przy barierce': ['Stań przed barierką na wysokości bioder i połóż na niej dłonie.', 'Cofaj się małymi krokami, aż ręce będą proste.', 'Cofnij biodra i opuść klatkę, aż plecy będą prawie poziome. Kolana lekko ugnij.', 'Głowa jest między ramionami. Trzymaj 30 sekund i oddychaj.', 'Wróć, podchodząc do barierki.'],
  'Nogi na ścianę': ['Usiądź bokiem tuż przy ścianie.', 'Połóż się na plecach i przenieś nogi na ścianę.', 'Kolana mogą być lekko ugięte, dół pleców leży na podłodze.', 'Wdech nosem 4 sekundy, wydech 6 sekund. Leż tak 2 minuty.', 'Zejdź przez bok i chwilę posiedź, zanim wstaniesz.'],
  'Koci grzbiet na stojąco': ['Stań na szerokość bioder, ugnij kolana i oprzyj dłonie tuż nad nimi.', 'Z wydechem zaokrąglij plecy, brodę zbliż do klatki.', 'Z wdechem wyprostuj plecy i wysuń klatkę lekko do przodu.', 'Powtórz 8 razy, powoli. Zakres ma być wygodny.'],
  'Krążenia ramion': ['Stań prosto, ręce opuść.', 'Zrób prostymi rękami 10 szerokich kół do przodu i 10 do tyłu.', 'Rozłóż ręce na boki i ściągnij łopatki na 2 sekundy. Powtórz 5 razy.', 'Nie wyginaj dołu pleców, gdy ręce są w górze.'],
  'Pierwsze minuty lekko': ['Ustaw lekkie przełożenie, na którym nogi kręcą się swobodnie.', 'Kręć 85-95 obrotów na minutę. Tyle pokaże zegarek lub licznik.', 'Dłonie i barki trzymaj luźno, łokcie lekko ugięte.', 'Tętno do 145. Po 10-15 minutach możesz przyspieszyć.'],
  'Ostatnie minuty lekko': ['Zrzuć przełożenie na lekkie i kręć szybko, bez nacisku.', 'Kilka razy stań na pedałach w bezpiecznym miejscu i wysuń biodra do przodu.', 'Zrób parę głębokich oddechów i opuść barki.', 'Zejdź z roweru, gdy oddech jest spokojny.'],
  Trucht: ['Zacznij od 2-3 minut marszu w kurtce.', 'Truchtaj bardzo wolno, tak żeby swobodnie rozmawiać.', 'W ostatnich minutach możesz lekko przyspieszyć.', 'Zakończ marszem i od razu przejdź do rozciągania, żeby nie zmarznąć.'],
  Rozciąganie: ['Szyja: przechyl głowę na boki. Barki: zrób 10 wolnych kół.', 'Biodro: zrób długi wykrok i przesuń biodra do przodu.', 'Przód uda: przyciągnij piętę do pośladka, trzymając się barierki.', 'Tył uda: postaw piętę przed sobą i pochyl się z prostymi plecami.', 'Łydka: oprzyj dłonie o ścianę lub płot i dociśnij tylną piętę.', 'Każdą pozycję trzymaj lekko, około 15 sekund na stronę. Nic nie może boleć.'],
  'Odcinki 100 m': ['Odmierz około 100 metrów, to mniej więcej 30 sekund biegu w tempie startu.', 'Dwa pierwsze przebiegnij w tempie, którym chcesz pobiec zawody.', 'Następne mogą być trochę szybsze, ale bez sprintu.', 'Po każdym wróć truchtem i uspokój oddech.', 'Skończ kilka minut przed startem.'],
  'Spokój i picie': ['Wypij małymi łykami 0,2-0,3 l wody lub napoju, który znasz z treningów.', 'Zostań w kurtce do 8-10 minut przed startem.', 'Sprawdź sznurowadła, numer i zegarek.', 'Zrób 5 spokojnych oddechów, wydech dłuższy niż wdech.'],
  'Łydka na schodku': ['Stań na schodku przednią częścią stóp i przytrzymaj się poręczy.', 'Jedną piętę opuść powoli poniżej krawędzi, kolano proste. Trzymaj 30 sekund.', 'Lekko ugnij to kolano, pięta zostaje nisko. Trzymaj kolejne 30 sekund.', 'Zmień nogę. Masz czuć łydkę, a nie ból w pięcie.'],
  'Oddech 4-6 na plecach': ['Połóż się na plecach, ugnij kolana albo oprzyj nogi o ścianę.', 'Jedną dłoń połóż na brzuchu, drugą na klatce.', 'Wdech nosem przez 4 sekundy, unosi się dłoń na brzuchu.', 'Wydech przez 6 sekund, brzuch powoli opada.', 'Powtarzaj przez 2 minuty, to około 12 oddechów.'],
};
const roJak = (m) => (RO_JAK[m.n] ? `<details class="rojak"><summary>Jak zrobić krok po kroku</summary><ol class="kr">${RO_JAK[m.n].map((x, n) => `<li><span class="n">${n + 1}</span><span>${esc(x)}</span></li>`).join('')}</ol></details>` : m.c && CW[m.c] ? `<button class="rojak" data-a="cwicz" data-id="${m.c}">Jak zrobić krok po kroku</button>` : '');
// Kroki widoczne od razu, bez klikania (zestawy przed i po treningu)
const roKroki = (m) => { const k = RO_JAK[m.n] || (m.c && CW[m.c] ? CW[m.c].jak : null); return k ? `<ol class="kr rokr">${k.map((x, n) => `<li><span class="n">${n + 1}</span><span>${esc(x)}</span></li>`).join('')}</ol>` : ''; };
// Co masz czuć przy dobrze zrobionym ćwiczeniu
const czuc = (c) => (c.cz ? `<div class="ka" style="margin-top:16px"><h3>Co masz czuć</h3><p>${c.cz}</p></div>` : '');

// ----- Treningi zapisane jako etapy na czas (HYROX, cross w domu, bieg, airbike): obraz przy każdym etapie -----
// trening -> [początek nazwy etapu, ćwiczenia z bazy]
const ROZGRZ_ET = ['Rozgrzewka', ['bieg', 'wymachy']]; const ROZC_ET = ['Schłodzenie', ['wykrokk', 'przoduda']];
const ET_CW = {
  hyrox: [ROZGRZ_ET, ['Bieg', ['bieg']], ['Stacja 1', ['brprosto']], ['Stacja 2', ['przysiad']], ['Stacja 3', ['wioslo']], ['Stacja 4', ['padnij']], ['Stacja 5', ['airbike']], ['Stacja 6', ['farmer']], ['Stacja 7', ['wykrokh']], ['Stacja 8', ['thruster']], ['Schłodzenie', ['lydkas', 'przoduda']]],
  hyroxkr: [['Rozgrzewka', ['bieg']], ['Runda', ['bieg', 'brprosto', 'thruster', 'farmer']]],
  domcross: [['Rozgrzewka', ['wymachy']], ['Runda', T.domcross.cwl], ROZC_ET],
  dommocny: [['Rozgrzewka', ['wymachy']], ['Blok 1', T.dommocny.cwl], ['Blok 3', T.dommocny.cwl], ROZC_ET],
};
// Jeden ruch przez cały trening: obraz raz, nad przebiegiem
const ET_RUCH = { umiark: 'bieg', teren: 'bieg', bieg: 'bieg', przysp: 'bieg', podbiegi: 'bieg', fartlek: 'bieg', ciagly: 'bieg', airbike: 'airbike', hiitair: 'airbike' };
const bazT = (id) => (T[id] && T[id].baz) || id;
const etCw = (id, e) => ((ET_CW[bazT(id)] || []).find(([p]) => e[0].startsWith(p)) || [0, []])[1].filter((c) => CW[c] && RUCHY[CW[c].ob]);
const etKarta = (c) => `<div class="etk">${ruchL(CW[c].ob, `data-a="cwicz" data-id="${c}" aria-label="Pokaż ruch: ${esc(CW[c].nazwa)}"`)}<button class="rojak" data-a="cwicz" data-id="${c}"><b>${esc(CW[c].nazwa)}</b>Jak zrobić krok po kroku</button></div>`;
const ET_WIERSZ = /<div class="rz lew" style="min-height:64px">.*?<\/span><\/div>/gs;
const etStTr = E.trening; E.trening = (id) => {
  const h = etStTr(id); const t = T[id]; if (!t || t.cw || !t.et) { return h; }
  const r = ET_RUCH[bazT(id)]; if (r) { return h.replace('<div class="h h2">Przebieg</div>', (x) => `${x}${etKarta(r)}`); }
  // To samo ćwiczenie pokazujemy raz, przy pierwszym etapie; ćwiczenia z cwl mają już własną listę pod spodem
  const juz = new Set(t.cwl || []); const l = t.etl || t.et; let n = 0;
  return h.replace(ET_WIERSZ, (x) => { const c = etCw(id, l[n++]).filter((y) => !juz.has(y)); c.forEach((y) => juz.add(y)); return c.length ? `${x}<div class="ety ${c.length > 1 ? 'dwie' : ''}">${c.map(etKarta).join('')}</div>` : x; });
};

// Plan dnia: małe obrazki pod etapem
const etStRoz = rozpiska; rozpiska = function (id) {
  const h = etStRoz(id); const t = T[id]; if (t.cw || !t.et) { return h; } const l = t.etl || t.et; let n = 0; const ruch = ET_RUCH[bazT(id)]; const naj = l.reduce((a, e, k) => (e[1] > l[a][1] ? k : a), 0);
  return h.replace(/<\/span><b>/g, (x) => { const k = n++; const c = ruch ? (k === naj ? [ruch] : []) : etCw(id, l[k]); return c.length ? `<span class="etm">${c.map((y) => `<button data-a="cwicz" data-id="${y}" aria-label="${esc(CW[y].nazwa)}">${miniOb(CW[y].ob)}</button>`).join('')}</span>${x}` : x; });
};

// Ekran w trakcie treningu: ruch między zegarem a dolnym panelem
const etStEtap = E.etap; E.etap = () => {
  const h = etStEtap(); const t = T[sesja.id]; if (!t || t.wyz || !t.et[sesja.nr]) { return h; }
  const r = ET_RUCH[bazT(sesja.id)]; const c = r ? [r] : etCw(sesja.id, t.et[sesja.nr]); if (!c.length) { return h; }
  return h.replace(/<div class="num czas" style="position:absolute;top:\d+px;left:0;right:0;text-align:center;font-size:\d+px">/g, '<div class="num czas czobr">').replace(/<div style="position:absolute;left:16px;right:16px;bottom:30px/, (x) => `<div class="etr n${c.length}">${c.map((y) => `<div><canvas width="480" height="360" data-ob="${CW[y].ob}" data-lista="1"></canvas>${c.length > 1 ? `<small>${esc(CW[y].nazwa)}</small>` : ''}</div>`).join('')}</div>${x}`);
};

// ===== Zasady treningu według Foundational Fitness Protocol (A. Huberman), dopasowane do służb co 3 dni =====

// ----- Miesiąc cięższy i lżejszy: parzyste miesiące ciężej, nieparzyste lżej -----
const GLOWNE = { przysiad: '', wioslo: '', wycishl: '', mostek: '', wykrok: ' na nogę', podciag: '', wycisk: '' };
const FAZY = {
  ciezka: { n: 'cięższy', pow: 6, zakres: '4-8', przerwa: 120, min: 75, opis: 'Miesiąc cięższy: w głównych ćwiczeniach 3 serie po 6 i 2 minuty przerwy, w pozostałych 90 sekund. Kończ serię, gdy zostają Ci 2 powtórzenia w zapasie.', mysl: 'Myśl o przesunięciu ciężaru. Chwyć mocno, napnij brzuch i dopiero rusz.' },
  lzejsza: { n: 'lżejszy', pow: 10, zakres: '8-15', przerwa: 90, min: 65, opis: 'Miesiąc lżejszy: w głównych ćwiczeniach 3 serie po 10 i 90 sekund przerwy. Kończ serię, gdy zostają Ci 2 powtórzenia w zapasie.', mysl: 'Myśl o mięśniu, który pracuje, i opuszczaj ciężar powoli.' },
};
const PRZERWA_INNE = 90; const PRZERWA_KROTKA = 60; const KROTKO_PO = ['pogo', 'pallof', 'szyja', 'piszczel'];
const fazaM = (iso) => (Number(iso.slice(5, 7)) % 2 ? 'lzejsza' : 'ciezka');
const fazaT = () => FAZY[fazaM(DZIS)];
const fazaOpis = () => `${fazaT().opis} ${fazaT().mysl}`;
function przerwaPo(c) { if (KROTKO_PO.includes(c) || (sesja && sesja.id === 'rece')) { return PRZERWA_KROTKA; } return c in GLOWNE ? fazaT().przerwa : PRZERWA_INNE; }

Object.entries(GLOWNE).forEach(([c, kon]) => { CW[c].dawka = `3 serie po ${fazaT().pow}${kon}`; });
Object.assign(CW.lydki, { dawka: '2 serie po 12-15' }); Object.assign(CW.lydkis, { dawka: '2 serie po 12-15' }); Object.assign(CW.brtri, { dawka: '2 serie po 12' }); Object.assign(CW.farmer, { dawka: '3 serie po 40 sekund' });
['silaA', 'silaB'].forEach((id) => { T[id].min = fazaT().min; });

// Przy zmianie miesiąca zmienia się liczba powtórzeń, więc proponowany ciężar też. Przykład: 50 kg po 10 razy, potem 55 kg po 6 razy
const KG_W_GORE = 1.1; const KG_W_DOL = 0.9;
const prStKg = wczytajKg; wczytajKg = function () {
  prStKg(); const l = Magazyn.lista('ciezar'); const f = fazaM(DZIS);
  Object.keys(GLOWNE).forEach((c) => { const o = l.find((x) => x.dane.cw === c); if (o && KG[c] && fazaM(o.data) !== f) { KG[c] = Math.round((KG[c] * (f === 'ciezka' ? KG_W_GORE : KG_W_DOL)) / 2.5) * 2.5; } });
};
wczytajKg();

// ----- Wolny oddech na koniec każdego treningu -----
const ODDECH_S = 240; const WDECH_S = 4; const WYDECH_S = 6;
let oddech = null;
const oddKarta = () => `<div class="ka odd"><h3>4 minuty wolnego oddechu</h3><p>Zrób to teraz, na siedząco albo na leżąco. Wdech nosem przez 4 sekundy, wydech przez 6.</p><button class="cz" data-a="oddech"><b id="oddt">Zaczynam</b></button></div>`;
AK.oddech = () => {
  if (oddech) { clearInterval(oddech); oddech = null; $('#oddt').textContent = 'Zaczynam'; return; }
  const od = Date.now();
  const krok = () => {
    const s = Math.floor((Date.now() - od) / 1000); const e = $('#oddt');
    if (!e || s >= ODDECH_S) { clearInterval(oddech); oddech = null; if (e) { e.textContent = 'Zrobione'; } return; }
    e.textContent = `${s % (WDECH_S + WYDECH_S) < WDECH_S ? 'Wdech' : 'Wydech'}, zostało ${naMin(ODDECH_S - s)}`;
  };
  oddech = setInterval(krok, 250); krok();
};
const prStKon = E.koniec; E.koniec = () => { clearInterval(oddech); oddech = null; const h = prStKon(); return T[sesja.id].r === 'mob' ? h : h.replace('<div class="ka">', (x) => `${oddKarta()}${x}`); };

// ----- Tydzień: minuty spokojnej wytrzymałości, żwawe cardio i HIIT, liczone z tętna -----
const SPOK_CEL = 180; const SPOK_OD = 0.6; const SPOK_DO = 0.76; const ZWAWO_DO = 0.9; const HIIT_MAKS = 0.92; const ZWAWO_MIN = 25;
const WYDOLN = ['bieg', 'rower', 'gory', 'woda', 'serce'];
function tydzCardio(dni) {
  const mx = DANE.TETNO.maksymalne; const g = dni.flatMap((x) => GDN[x] || []).filter((x) => WYDOLN.includes(x.ik));
  const hiit = g.filter((x) => /HIIT/.test(x.n) || x.hm >= mx * HIIT_MAKS);
  const zwawo = g.filter((x) => !hiit.includes(x) && (/35 minut żwawo/.test(x.n) || (x.min >= ZWAWO_MIN && x.hr > mx * SPOK_DO && x.hr <= mx * ZWAWO_DO)));
  // Bez tętna (na przykład jazda ze Zwifta) liczy się trening opisany jako spokojny
  const spok = g.filter((x) => !hiit.includes(x) && !zwawo.includes(x) && (x.hr ? x.hr >= mx * SPOK_OD && x.hr <= mx * SPOK_DO : ['baza', 'dlugi'].includes(x.rola)));
  return { spok: spok.reduce((s, x) => s + x.min, 0), zwawo: zwawo.length, hiit: hiit.length };
}
const prStCele = cele; cele = function () {
  const p = ponD(DZIS); const t = tydzCardio([...Array(7)].map((_, n) => dd(p, n)));
  const c = (n, a, b, u) => `<div class="cel"><span>${n}</span><div class="dl">${a} z ${b}</div><div class="pa"><i class="${u >= 1 ? 'g' : ''}" style="width:${Math.min(100, u * 100)}%"></i></div></div>`;
  return prStCele().replace('<div class="cel"><span>Długi spokojny trening', (x) => `${c('Spokojna wytrzymałość', hm(t.spok), hm(SPOK_CEL), t.spok / SPOK_CEL)}${c('Żwawe 35 minut', Math.min(1, t.zwawo), 1, t.zwawo)}${c('HIIT', Math.min(1, t.hiit), 1, t.hiit)}${x}`);
};

// ----- Powrót po chorobie albo po tygodniu bez ruchu -----
const PRZERWA_DNI = 7; const CHOROBA_OKNO = 7;
function powrotKarta() {
  const choroba = Object.entries(bezDni()).some(([iso, w]) => iso < DZIS && iso >= dd(DZIS, -CHOROBA_OKNO) && /chor|infek|przezięb/i.test(w || ''));
  const ost = Object.keys(GDN).filter((x) => x < DZIS).sort().at(-1); const pusto = ost && ost <= dd(DZIS, -PRZERWA_DNI - 1);
  if (!choroba && !pusto) { return ''; }
  return `<div class="ka uwg"><h3>Spokojny powrót</h3><p>${choroba ? 'Trenuj dopiero wtedy, gdy objawy całkiem miną.' : 'Masz za sobą ponad tydzień bez treningu.'} Zacznij od połowy serii i krótszych biegów, bez HIIT. Do pełnych treningów wróć w ciągu tygodnia albo dwóch.</p></div>`;
}
const prStDzis = E.dzis; E.dzis = () => { const k = powrotKarta(); return k ? prStDzis().replace('<div class="ka najb">', (x) => `${k}${x}`) : prStDzis(); };

// ----- Ekran „Zasady treningu Hubermana” -----
const YT26 = 'https://youtu.be/LGcT228mV1Y'; const YT22 = 'https://youtu.be/q1Ss8sTbFBY';
const zr26 = (m, s) => `<a href="${YT26}?t=${m * 60 + s}" target="_blank" rel="noopener">2026, ${m}:${String(s).padStart(2, '0')}</a>`;
const zr22 = (g, m, s) => `<a href="${YT22}?t=${g * 3600 + m * 60 + s}" target="_blank" rel="noopener">2022, ${g ? `${g}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}</a>`;
const PR_TYDZ = [
  ['2 razy', 'Siła A i Siła B', 'Na służbie, całe ciało, 10 minut rozgrzewki i 50-60 minut pracy. Potem 25 minut spokojnego airbike, jeśli służba pozwala.'],
  ['1 raz', 'Długi spokojny wysiłek', '75-85 minut: las, bieg, trenażer albo góry. Możesz rozmawiać pełnymi zdaniami, oddychasz nosem, gdy się da.'],
  ['1 raz', 'Żwawe 35 minut', 'Jedno równe tempo, około 75-80% tego, na co Cię stać. Mówisz tylko krótkimi zdaniami.'],
  ['1 raz', 'HIIT', '8 rund: 20 sekund bardzo mocno, 10 sekund lekko. Najlepiej airbike albo trenażer.'],
  ['1 raz', 'Ręce, łydki i szyja', '30 minut w domu, po żwawym cardio.'],
  ['1 raz', 'Regeneracja', 'Spacer i mobilność, bez siły i bez mocnego cardio.'],
  ['Razem', 'Co najmniej 3 godziny spokojnej wytrzymałości', 'Liczę je z tętna w Fundamentach tygodnia.'],
];
// Całość opracowania Foundational Fitness Protocol. Wiersz: [nagłówek, treść, źródło]; treść jako lista punktów, gdy jest tablicą
const PR_CEL = [
  ['Dla kogo', 'To podstawowy tydzień dla każdego, kto chce być ogólnie sprawny. Nie jest tylko dla kulturystów, biegaczy ani kolarzy.', () => zr26(0, 44)],
  ['Co rozwija jednocześnie', ['siłę', 'masę mięśniową', 'wytrzymałość tlenową', 'serce i krążenie', 'zdolność do bardzo mocnego wysiłku', 'sprawność całego układu ruchu', 'stabilność i pracę mięśni na co dzień']],
  ['Główna myśl', 'Każdy trening ma jeden cel, a wszystkie uzupełniają się w ciągu tygodnia.', () => zr26(1, 30)],
  ['Co można zmieniać', 'Kolejność dni, ćwiczenia, ciężar i ilość pracy. Zależy to od poziomu, sprzętu i celu. Sam mówi, żeby traktować protokół jako punkt wyjścia, a nie świętość.', () => zr22(1, 54, 30)],
];
const PR_DNI = [
  ['Niedziela', 'Długi spokojny wysiłek, strefa 2', [
    ['Cel', 'Baza tlenowa i zdolność do długiego wysiłku.'],
    ['Czas', '60-75 minut. Na początek ponad 30 minut i stopniowo dłużej. W całym tygodniu 180-200 minut.'],
    ['Co robić', 'Bieg, rower, wiosła, pływanie, wędrówka, marsz, marsz z obciążonym plecakiem.'],
    ['Intensywność', 'Oddychasz szybciej niż w spoczynku, ale możesz rozmawiać i nie masz zadyszki. Jeśli się da, oddychaj nosem.'],
    ['Jak zwiększać', 'Dłużej, szybciej, pod górę albo z cięższym plecakiem.'],
  ], () => zr26(2, 8)],
  ['Poniedziałek', 'Nogi', [
    ['Cel', 'Siła i masa mięśni nóg.'],
    ['Czas', '10 minut rozgrzewki i 50-60 minut pracy, razem najwyżej około 75 minut.'],
    ['Przód uda', 'Prostowanie nóg na maszynie (leg extension) i przysiad na maszynie (hack squat).'],
    ['Tył uda', 'Uginanie nóg na maszynie (leg curl) i unoszenie tułowia siłą tyłu ud (glute ham raise).'],
    ['Łydki', 'Wspięcia na palce na stojąco i na siedząco.'],
    ['Serie', 'Według miesiąca A albo B. Opis jest w następnym rozdziale.'],
    ['Uwaga', 'To jego ćwiczenia, a nie obowiązkowa lista. Wybierz takie, które robisz poprawnie, w pełnym zakresie i z kontrolą.'],
  ], () => zr26(5, 53)],
  ['Wtorek', 'Regeneracja, sauna i zimno', [
    ['Cel', 'Szybszy powrót do sił po nogach i praca naczyń krwionośnych.'],
    ['Jak on to robi', '20 minut sauny, potem 5 minut zimnej wody, 3-5 rund. Woda ma 7-10 stopni. Sam mówi, że to dużo.'],
    ['Bez sauny', 'W podróży bierze na zmianę gorącą kąpiel i zimny prysznic.'],
    ['Zasady', 'Zaczynaj stopniowo i obserwuj organizm. Woda ma być tak zimna, że chcesz wyjść, ale nadal bezpieczna. Sauna i zimno nie zastępują snu ani odpoczynku.'],
    ['Po treningu siłowym', 'Nie wchodź od razu do lodowatej wody, bo może osłabić efekty siły, masy i wytrzymałości.'],
  ], () => zr26(11, 17)],
  ['Środa', 'Klatka, plecy, barki i szyja', [
    ['Cel', 'Silna góra ciała i stabilność. Ruchy pchania i przyciągania są na zmianę.'],
    ['Czas', '10 minut rozgrzewki i 50-60 minut pracy.'],
    ['Klatka', 'Wyciskanie na skośnej ławce (incline press) i krzyżowanie linek wyciągu (cable crossover).'],
    ['Plecy', 'Podciąganie nachwytem albo podchwytem oraz wiosłowanie na siedząco albo z hantlem.'],
    ['Barki', 'Wyciskanie nad głowę, unoszenie hantli bokiem i odwodzenie ramion w opadzie na tył barków.'],
    ['Szyja', 'Ruch w przód, w tył i na boki z bardzo lekkim ciężarem. Używa talerza owiniętego w ręcznik. Liczby serii i powtórzeń nie podaje.'],
    ['Po co szyja', 'Stabilizuje górę kręgosłupa i pomaga trzymać głowę prosto przy telefonie i komputerze. Mostków na szyi nie poleca.'],
  ], () => zr26(15, 24)],
  ['Czwartek', 'Żwawe cardio', [
    ['Cel', 'Wydolność serca i krążenia.'],
    ['Czas', '30-35 minut pracy, do tego rozgrzewka i schłodzenie.'],
    ['Co robić', 'Bieg, rower, wiosła, skakanka, schody, pajacyki.'],
    ['Intensywność', '75-80% tego, na co Cię stać. To odczucie, a nie procent tętna maksymalnego. Tętna nie podaje.'],
    ['Zasady', 'Równe tempo, wyraźnie mocniej niż w strefie 2, ale bez sprintu.'],
  ], () => zr26(19, 37)],
  ['Piątek', 'HIIT, czyli interwały', [
    ['Cel', 'Wydolność przy bardzo mocnym wysiłku. Raz w tygodniu tętno ma dojść blisko maksimum. W PDF liczy je wzorem 220 minus wiek.'],
    ['Przebieg', '20-30 sekund na całość, 10 sekund odpoczynku, 8-12 rund. W PDF i w opracowaniu jest 20-60 sekund.'],
    ['Sprzęt', 'Assault bike albo airdyne, rower stacjonarny, wiosła, narty na ergometrze (SkiErg), sprinty.'],
    ['Sprint', 'W biegu nie na 100%, tylko około 95%, bo łatwo o uraz.'],
    ['Zasady', 'Dobra rozgrzewka i ruch, który robisz poprawnie także zmęczony. Nie zaczynaj od maksimum, tolerancję buduj stopniowo.'],
  ], () => zr26(23, 20)],
  ['Sobota', 'Ręce, łydki i szyja', [
    ['Cel', 'Ramiona i łydki, a przy okazji drugi w tygodniu bodziec dla klatki, pleców i barków.'],
    ['Czas', '10 minut rozgrzewki i 50-60 minut pracy, najwyżej około 75.'],
    ['Biceps', 'Uginanie hantli na skośnej ławce, zwykłe uginanie hantli i 2-3 serie podciągania podchwytem.'],
    ['Triceps', 'Prostowanie ramion nad głową albo w tył w opadzie, potem pompki na poręczach (dipy).'],
    ['Łydki', 'Wspięcia na stojąco i na siedząco oraz unoszenie palców stóp na mięsień piszczelowy.'],
    ['Szyja', 'Drugi raz w tygodniu, lekko i z kontrolą.'],
  ], () => zr26(27, 9)],
];
const PR_MIES = [
  ['Miesiąc A: więcej siły', ['4-8 powtórzeń', '3-4 serie na ćwiczenie, dla tułowia nawet 5', '2-4 minuty przerwy', 'większy ciężar'], () => zr26(9, 23)],
  ['Miesiąc B: więcej powtórzeń', ['8-15 powtórzeń', '2-3 serie na ćwiczenie', 'około 90 sekund przerwy', 'ciężar umiarkowany'], () => zr22(0, 46, 30)],
  ['Kolejność', 'Miesiąc A, potem B, znowu A i znowu B. Dotyczy nóg, tułowia i rąk. Po ponad 4 tygodniach samych ciężkich serii przestaje robić postępy.', () => zr22(0, 47, 30)],
  ['Dwa ćwiczenia na każdą partię', 'Jedno mocno napina mięsień skrócony, na przykład wspięcia na siedząco. Drugie obciąża go w rozciągnięciu, na przykład wspięcia na stojąco. Najwyżej trzy.', () => zr22(0, 43, 0)],
  ['Nie każda seria do upadku', 'U niego do upadku idzie około 30% serii. Pozostałe też są ciężkie.', () => zr22(1, 41, 30)],
  ['Każda partia dwa razy w tygodniu', 'Raz bezpośrednio i raz przy okazji innego treningu, na przykład nogi w poniedziałek i w piątek na airbike.', () => zr22(0, 41, 30)],
];
const PR_17 = ['Każdy trening ma określony cel.', 'Łącz siłę z wytrzymałością.', 'Nie pomijaj żadnej dużej partii mięśni.', 'Rozwijaj siłę i masę mięśniową.', 'Regularnie rób spokojne treningi w strefie 2.', 'Korzystaj z różnych intensywności cardio.', 'Ćwicz też łydki, ramiona i szyję.', 'Wybieraj ćwiczenia, które robisz poprawnie.', 'Ruszaj się w pełnym zakresie i z kontrolą.', 'Co miesiąc zmieniaj liczbę powtórzeń i ciężar.', 'Odpoczywaj między ciężkimi treningami.', 'HIIT rób dopiero po przygotowaniu.', 'Nie wchodź do lodowatej wody zaraz po sile.', 'Nie trzymaj się sztywno dni tygodnia.', 'Opuszczony trening przesuń, nie nadrabiaj wszystkiego na siłę.', 'Skracaj zbędne przerwy i odłóż telefon.', 'Po treningu oddychaj spokojnie przez 3-5 minut.'];
const PR_ROZG = [
  ['Ile trwa', 'Przed siłą około 10 minut. Przed cardio mówi tylko o krótkiej rozgrzewce.', () => zr22(0, 39, 0)],
  ['Serie rozgrzewkowe', 'Nie mówi, ile ich robić ani z jakim ciężarem.'],
  ['Rozciąganie', 'Nie robi go w rozgrzewce. Rozciąga się wieczorem albo w ciągu dnia przy biurku.', () => zr22(1, 44, 0)],
  ['Sprawdź ustawienie sprzętu', 'Za wysokie siodełko na rowerze może skończyć się bólem pleców albo rwą kulszową.', () => zr22(1, 36, 30)],
];
const PR_GLOWA = [
  ['Myśl o mięśniu, który pracuje', 'Jeśli umiesz mocno napiąć mięsień bez ciężaru, łatwiej go wzmocnisz i rozbudujesz.', () => zr22(1, 33, 0)],
  ['Siła czy masa', 'Skupienie na przesunięciu ciężaru bardziej rozwija siłę. Skupienie na mięśniu bardziej rozwija masę.', () => zr22(1, 35, 30)],
  ['Mocny chwyt', 'Ściśnij ciężar i napnij brzuch. Ściskaj też hantel w ręce, która akurat nie pracuje. Jesteś wtedy silniejszy.', () => zr22(1, 46, 0)],
  ['Między seriami odwrotnie', 'Całkiem się rozluźnij, szczególnie dłonie i brzuch.', () => zr22(1, 46, 30)],
  ['Skąd to się bierze', 'Mięśniami steruje układ nerwowy, a dłonie zajmują w mózgu bardzo dużo miejsca. Zaciśnięta pięść pomaga wydobyć siłę.', () => zr22(1, 46, 0)],
];
const PR_ODD = [
  ['W długim wysiłku', 'Spokojnie i nosem, gdy się da.', () => zr26(2, 8)],
  ['Przy dużym ciężarze', 'Nabierz powietrza i napnij brzuch przed ruchem.', () => zr22(1, 47, 30)],
  ['Podwójny wdech między seriami', 'Głęboki wdech nosem, od razu drugi krótki wdech nosem i długi wydech ustami do końca. Po angielsku physiological sigh. To najszybszy znany mu sposób na uspokojenie.', () => zr22(1, 34, 0)],
  ['Po każdym treningu', '3-5 minut celowo wolnego oddechu. Możesz to zrobić pod prysznicem albo w aucie. Organizm szybciej przechodzi w odpoczynek.', () => zr22(1, 52, 30)],
];
const PR_SEN = [
  ['Po bardzo złej nocy', 'Opuść trening i przesuń cały plan o dzień. Trening po takiej nocy u niego często kończy się chorobą.', () => zr22(1, 37, 30)],
  ['Po trochę gorszej nocy', 'Zrób NSDR i dopiero wtedy zdecyduj, czy trenujesz.', () => zr22(1, 38, 30)],
  ['Co to jest NSDR', 'Odpoczynek bez snu: leżysz i słuchasz nagrania, które prowadzi przez rozluźnianie ciała. 10 minut, a po kiepskiej nocy najlepiej 30 albo 60. Jeśli zaśniesz, też dobrze.', () => zr22(1, 39, 0)],
  ['Po bardzo stresującym dniu', 'Ta sama zasada co po złej nocy.', () => zr22(1, 38, 0)],
  ['Kiedy trenować lżej', 'Gdy czujesz, że może zaczyna się infekcja. Szczegóły są w części o chorobie.'],
];
const PR_CHOR = [
  ['Lekki katar', 'Skończ około 15 minut wcześniej i zrób mniej serii, prawie żadnej do upadku. Wytrzymałość o 10-20% lżej. W artykule radzi zmniejszyć trening co najmniej o połowę.', () => zr22(1, 50, 0)],
  ['Przeziębienie albo grypa', 'Żadnego treningu do pełnego wyzdrowienia.', () => zr22(1, 51, 0)],
  ['Zasada „powyżej szyi można”', 'Nie zna danych, które by ją potwierdzały.', () => zr22(1, 49, 30)],
  ['Powrót po każdej przerwie', 'Przez 1-2 tygodnie dochodź do pełnego czasu i intensywności. W artykule pisze o 3-7 dniach.', () => zr22(1, 51, 30)],
];
const PR_JEDZ = [
  ['Na czczo czy po jedzeniu', 'Jak Ci lepiej. On woli na czczo, ale mówi też, że lepiej trenować po jedzeniu niż wcale.', () => zr22(1, 42, 30)],
  ['Posiłek przed treningiem', 'Jeśli jesz, odczekaj godzinę albo półtorej.', () => zr22(1, 42, 0)],
  ['Wieczorem przed nogami', 'Ryż, makaron albo inne węglowodany, żeby mięśnie miały paliwo na rano.', () => zr22(1, 41, 0)],
  ['Po sile', 'Węglowodany i białko, jako posiłek albo napój białkowy.', () => zr22(1, 41, 30)],
];
const PR_MOB = [
  ['Jak się rozciągać', 'Zatrzymaj pozycję na 30-60 sekund, zrób długi wydech i rozluźnij brzuch. Rozciągaj się na około 60% możliwości albo słabiej. Powtórz.', () => zr22(1, 43, 0)],
  ['Jak często', '2-3 razy w tygodniu na różne partie, najlepiej krótko i codziennie. Jemu wychodzi około 3 razy.', () => zr22(1, 44, 30)],
  ['Co rozciągać', 'Przód i tył ud, najszerszy grzbietu, barki i plecy.', () => zr22(1, 44, 30)],
  ['Zwis na drążku', 'Minuta albo dłużej to jeden ze sprawdzianów zdrowia, o których mówi Peter Attia. Ściśnij drążek mocno, wtedy zawiśniesz dłużej.', () => zr22(1, 48, 0)],
  ['Co jeszcze sprawdzać', 'W tym odcinku podaje tylko zwis.'],
];
const PR_KOLEJ = [
  ['Dni można przesuwać', 'Cały plan przesuwa się o dzień w przód albo w tył. Liczą się odstępy.', () => zr26(31, 6)],
  ['Nogi i HIIT', 'Zostaw między nimi 2-3 dni.', () => zr26(32, 0)],
  ['Dwa treningi jednego dnia', 'Tylko czasem, żeby wrócić do planu.', () => zr22(1, 38, 0)],
  ['Gdy zależy Ci na jednym celu', 'Możesz dodać ćwiczeń albo minut tam, gdzie chcesz postępu, i ująć w innym miejscu.', () => zr26(34, 20)],
];
const PR_BEZP = ['To ogólny wzór, a nie zalecenie lekarskie.', 'Ilość treningu zwiększaj stopniowo.', 'Nie zaczynaj od HIIT na całość.', 'Nie lekceważ bólu ani objawów przeciążenia.', 'Zostaw odstęp między ciężkimi treningami.', 'Dopasuj wysiłek do snu i samopoczucia.', 'Nie rób niebezpiecznych ćwiczeń szyi.', 'Nie zaczynaj od skrajnego gorąca ani zimna.', 'Nie kumuluj opuszczonych treningów.'];
const PR_CZ26 = [[0, 44, 'Czym jest ten protokół'], [2, 8, 'Długi trening w strefie 2'], [3, 42, 'Jak zacząć i zwiększać wytrzymałość'], [5, 53, 'Nogi'], [8, 25, 'Regeneracja mięśni i częstotliwość'], [9, 23, 'Serie, powtórzenia, przerwy, miesiące'], [11, 17, 'Sauna, zimno i regeneracja'], [15, 24, 'Tułów'], [17, 28, 'Szyja'], [19, 37, 'Żwawe cardio'], [23, 20, 'HIIT'], [25, 11, 'Sprinty i tętno maksymalne'], [27, 9, 'Ręce, łydki i szyja'], [30, 33, 'Podsumowanie'], [31, 6, 'Przesuwanie treningów'], [32, 51, 'Oddech i regeneracja'], [34, 20, 'Dopasowanie do siebie']];
const PR_CZ22 = [[0, 18, 53, 'Podstawowe zasady'], [0, 23, 37, 'Długi trening wytrzymałościowy'], [0, 34, 38, 'Nogi'], [0, 38, 9, 'Zasady treningu siłowego'], [0, 49, 57, 'Ciepło, zimno i regeneracja'], [0, 59, 22, 'Tułów i szyja'], [1, 8, 40, 'Żwawe cardio'], [1, 15, 28, 'HIIT'], [1, 22, 56, 'Ręce, szyja i łydki'], [1, 27, 30, 'Przesuwanie treningów'], [1, 31, 49, 'Skupienie na mięśniu i oddech'], [1, 35, 57, 'Bezpieczeństwo w cardio'], [1, 37, 18, 'Stres i sen'], [1, 40, 4, 'Na czczo czy po posiłku'], [1, 42, 43, 'Rozciąganie'], [1, 47, 56, 'Zwis na drążku'], [1, 49, 2, 'Choroba i powrót po przerwie'], [1, 52, 19, 'Spokojny oddech']];
const PR_INACZEJ = [
  ['Całe ciało zamiast dni na partie', 'Siła wypada na służbach, czyli co 3 dni. Przy treningu całego ciała każda partia pracuje 2 razy w tygodniu, tak jak w protokole.'],
  ['Bez sauny', 'Nie planuję jej. Zostaje dzień regeneracji.'],
  ['HIIT bywa dzień przed siłą', 'W protokole po HIIT są 3 dni do nóg. Przy służbach co 3 dni to się nie mieści, dlatego pilnuję 2 dni odstępu od nóg przed HIIT.'],
  ['Szyja bez talerza', 'On używa talerza owiniętego w ręcznik. Tutaj naciskasz na własną dłoń.'],
  ['Dodatki zostają przy 10-15 powtórzeniach', 'Także w cięższym miesiącu, żeby oszczędzać łokcie i dół pleców.'],
  ['Suplementy', 'W artykule poleca kreatynę 5 g dziennie, białko serwatkowe 40 g po treningu, Alpha-GPC i L-tyrozynę. Sam pisze, że nie są konieczne, a podcast ma sponsorów z tej branży. Nie wpisuję ich do planu.'],
];
const PR_BAD = [
  ['Miesiące ciężej i lżej', 'Przy tej samej ilości pracy trochę pomagają w sile, a na wzrost mięśni nie wpływają.', 'https://pubmed.ncbi.nlm.nih.gov/35044672/'],
  ['Zimna woda po sile', 'Może osłabiać wzrost mięśni, ale badania są średniej jakości.', 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11235606/'],
  ['Spokojna wytrzymałość', 'Jest zdrowa, ale nie ma dowodów, że to najlepsza intensywność. Mocniejsze treningi też są potrzebne, dlatego plan ma wszystkie trzy.', 'https://pubmed.ncbi.nlm.nih.gov/40560504/'],
  ['Hormony po treningu nóg', 'Mówi, że wzmacniają całe ciało. W badaniu na młodych mężczyznach ich wzrost po treningu nie dał więcej mięśni ani siły. Nogi i tak warto ćwiczyć.', 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC2885075/'],
];
const prLi = (l) => `<ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const prW = (l) => l.map(([a, b, z]) => `<div class="prw"><b>${a}</b>${Array.isArray(b) ? prLi(b) : `<p>${b}</p>`}${z ? `<small>${z()}</small>` : ''}</div>`).join('');
const prCz = (l) => l.map(([z, n]) => `<div class="prc">${z}<span>${n}</span></div>`).join('');
const prDzien = ([d, n, w, z]) => `<div class="prw prd"><small>${d}</small><b>${n}</b><dl>${w.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl><small>${z()}</small></div>`;

// Rozdziały rozwijane; otwarte zostają otwarte po odświeżeniu ekranu
const prOtw = new Set();
const prR = (id, n, o, tr) => `<details class="ka prr" data-pr="${id}" ${prOtw.has(id) ? 'open' : ''}><summary><span><b>${n}</b><small>${o}</small></span>${i('dal', 20)}</summary>${tr}</details>`;
document.addEventListener('toggle', (e) => { const id = e.target.dataset && e.target.dataset.pr; if (id) { prOtw[e.target.open ? 'add' : 'delete'](id); } }, true);

E.zasady = () => `<div class="s prz">${gora('Zasady treningu Hubermana')}<p style="margin:0 4px 14px">Cały Foundational Fitness Protocol Andrew Hubermana. Dotknij tematu, żeby go otworzyć. Daty i minuty pod tekstem otwierają odcinek w tym miejscu.</p>
  ${prR('cel', 'Cel programu', 'dla kogo jest i co rozwija', prW(PR_CEL))}
  ${prR('dni', 'Tydzień Hubermana', '7 dni: cel, czas, ćwiczenia, intensywność', PR_DNI.map(prDzien).join(''))}
  ${prR('mies', 'Serie, powtórzenia i przerwy', 'miesiąc A, miesiąc B i dobór ćwiczeń', prW(PR_MIES))}
  ${prR('17', '17 najważniejszych zasad', 'cały protokół w skrócie', `<ol>${PR_17.map((x) => `<li>${x}</li>`).join('')}</ol>`)}
  ${prR('kolej', 'Kolejność i odstępy', 'przesuwanie dni, nogi i HIIT', prW(PR_KOLEJ))}
  ${prR('rozg', 'Rozgrzewka', 'ile trwa i co pominąć', prW(PR_ROZG))}
  ${prR('glowa', 'Skupienie na mięśniu', 'chwyt, napięcie i rozluźnienie', prW(PR_GLOWA))}
  ${prR('odd', 'Oddech', 'w wysiłku, między seriami i po treningu', prW(PR_ODD))}
  ${prR('sen', 'Sen, stres i odpoczynek', 'zła noc i odpoczynek bez snu', prW(PR_SEN))}
  ${prR('chor', 'Choroba i powrót po przerwie', 'kiedy trenować, a kiedy nie', prW(PR_CHOR))}
  ${prR('jedz', 'Jedzenie', 'na czczo, przed treningiem i po nim', prW(PR_JEDZ))}
  ${prR('mob', 'Rozciąganie i zwis na drążku', 'jak długo i jak często', prW(PR_MOB))}
  ${prR('bezp', 'Bezpieczeństwo', 'o czym pamiętać', `${prLi(PR_BEZP)}<p class="prn">Lista z opracowania protokołu. Nie wszystko to słowa Hubermana.</p>`)}
  <div class="h h2">Twój plan według tych zasad</div>
  <div class="ka"><h3>Ten miesiąc jest ${fazaT().n}</h3><p>${fazaOpis()}</p></div>
  ${prR('twoj', 'Twój tydzień', 'dopasowany do służb co 3 dni', PR_TYDZ.map(([a, b, c]) => `<div class="prw"><small>${a}</small><b>${b}</b><p>${c}</p></div>`).join(''))}
  ${prR('inne', 'Co jest inaczej niż u Hubermana', 'i dlaczego', prW(PR_INACZEJ))}
  <div class="h h2">Sprawdź sam</div>
  ${prR('cz26', 'Odcinek z 31.12.2026', '36 minut, spis tematów', prCz(PR_CZ26.map(([m, s, n]) => [zr26(m, s), n])))}
  ${prR('cz22', 'Pełny odcinek z 2022 r.', 'prawie 2 godziny, spis tematów', prCz(PR_CZ22.map(([g, m, s, n]) => [zr22(g, m, s), n])))}
  ${prR('bad', 'Co na to badania', 'gdzie ma rację, a gdzie przesadza', PR_BAD.map(([a, b, u]) => `<div class="prw"><b>${a}</b><p>${b}</p><small><a href="${u}" target="_blank" rel="noopener">badanie</a></small></div>`).join(''))}
  ${prR('zr', 'Źródła', 'strony odcinków, artykuł i PDF', PR_ZRO.map(([n, u]) => `<div class="prw"><a href="${u}" target="_blank" rel="noopener">${n}</a></div>`).join(''))}</div>`;
const PR_HL = 'https://www.hubermanlab.com/';
const PR_ZRO = [['Odcinek z 31.12.2026 na YouTube', YT26], ['Ten odcinek na stronie Hubermana', `${PR_HL}episode/essentials-fitness-toolkit-for-improved-physical-health`], ['Pełny odcinek z 2022 r. na YouTube', YT22], ['Pełny odcinek na stronie Hubermana', `${PR_HL}episode/fitness-toolkit-protocol-and-tools-to-optimize-physical-health`], ['Artykuł z protokołem', `${PR_HL}newsletter/foundational-fitness-protocol`], ['Tabela w PDF', `${PR_HL}wp-content/uploads/2022/11/Neural_Network_Newsletter_Foundational_Fitness_Protocol.pdf`]];
ZAKL.zasady = 'plan';
const zasWiersz = () => `<button class="zm" data-a="idzt" data-id="zasady"><span>Zasady treningu Hubermana<small>cały protokół i Twój miesiąc ${fazaT().n}</small></span>${i('dal', 20)}</button>`;
const prStPlan = E.plan; E.plan = () => prStPlan().replace('<div class="wybd">', (x) => `${zasWiersz()}${x}`);
const prStWie = E.wiedza; E.wiedza = (...a) => prStWie(...a).replace('<div class="h h2">Działy', (x) => `${zasWiersz()}${x}`);
SP_NOWE.unshift(['1.01.2027', 'Nowy układ treningów', ['Od 2 stycznia w każdym tygodniu: 2 razy siła, długi spokojny wysiłek, żwawe 35 minut, HIIT, ręce z łydkami i szyją oraz dzień regeneracji.', 'Jeden miesiąc ciężej, następny lżej. Trener sam zmienia powtórzenia, przerwy i ciężary.', 'Zegar wolnego oddechu na koniec treningu. Wszystkie zasady są w zakładce Plan.']]);

skala(); rysuj();
