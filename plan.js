// Reguły trenera: katalog treningów i wybór trzech propozycji na dany dzień. Bez AI i bez kosztów.
const DOBA = 86400000;
const CYKL_SLUZBY = 3;
const dzienISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const naDate = (iso) => new Date(`${iso}T12:00:00`);
const przesun = (iso, ile) => { const d = naDate(iso); d.setDate(d.getDate() + ile); return dzienISO(d); };
const roznica = (a, b) => Math.round((naDate(a) - naDate(b)) / DOBA);

const ROLE = { sila: 'Siła', dlugi: 'Dłuższy wysiłek', baza: 'Spokojna baza', akcent: 'Mocny trening', mob: 'Mobilność' };
const CEL_7_DNI = { sila: 2, dlugi: 1, baza: 2, akcent: 1, mob: 3 };
const CIEZKIE = ['sila', 'dlugi', 'akcent'];

// gdzie: praca, dom, wszedzie, dwor (na dworze), poza (zajęcia, basen)
const TRENINGI = [
  { id: 'silaA', nazwa: 'Siła A', rola: 'sila', min: 60, gdzie: 'praca', cw: ['przysiad', 'pompki', 'wioslo', 'mostek', 'lydkis', 'pallof'], dodatki: ['nadglowe', 'twarz', 'mlotek'] },
  { id: 'silaB', nazwa: 'Siła B', rola: 'sila', min: 60, gdzie: 'praca', cw: ['wykrok', 'wycisk', 'podciag', 'sklon', 'lydki', 'deska'], dodatki: ['nadglowe', 'twarz', 'mlotek'] },
  { id: 'siladom', nazwa: 'Siła w domu', rola: 'sila', min: 40, gdzie: 'dom', cw: ['goblet', 'stopien', 'wioslok', 'mostek1', 'walizka', 'pompki'], dodatki: ['nadglowe'] },
  { id: 'siladom20', nazwa: 'Krótka siła w domu', rola: 'sila', min: 20, gdzie: 'dom', cw: ['goblet', 'stopien', 'wioslok', 'mostek1'], serie: 2 },
  { id: 'silakrotka', nazwa: 'Krótka siła w pracy', rola: 'sila', min: 25, gdzie: 'praca', cw: ['przysiad', 'pompki', 'wioslo'], serie: 2 },
  { id: 'teren', nazwa: 'Teren spokojnie', rola: 'dlugi', min: 75, gdzie: 'dwor', kroki: ['Las, pole albo Jura. Tempo rozmowy, tętno ok. 120-140.', 'Pod górę spokojnie przechodź do marszu.', 'Na zbiegach krótki i szybki krok, stopa ląduje pod ciałem.', 'Weź picie i 2-3 daktyle albo banana na każdą godzinę.'] },
  { id: 'gory', nazwa: 'Góry', rola: 'dlugi', min: 150, gdzie: 'dwor', kroki: ['Szlak, który znasz, ok. 5 km w jedną stronę.', 'Podejście z kijkami, równo i bez zadyszki.', 'Zejście spokojnie, krótkim krokiem.', 'Na godzinę: 500 ml izotoniku i banan albo 3 daktyle.', 'Zimą sprawdź warunki, weź raczki, czołówkę i naładowany telefon.'] },
  { id: 'trendlugi', nazwa: 'Trenażer spokojnie', rola: 'dlugi', min: 70, gdzie: 'dom', kroki: ['10 minut bardzo lekko.', '50 minut spokojnie, 85-95 obrotów na minutę. Możesz mówić pełnymi zdaniami.', '10 minut lekko.', 'Włącz wiatrak. Wypij 500-750 ml.'] },
  { id: 'bieg', nazwa: 'Bieg spokojny', rola: 'baza', min: 45, gdzie: 'dwor', kroki: ['5 minut marszu i wolnego truchtu.', '35 minut w tempie rozmowy, tętno ok. 120-140.', '5 minut bardzo wolno.'] },
  { id: 'biegzywo', nazwa: 'Bieg z przyspieszeniami', rola: 'baza', min: 50, gdzie: 'dwor', kroki: ['35 minut spokojnie.', '6 razy: 20 sekund żywo, 60 sekund truchtu. Luźny, szybki krok, nie sprint.', 'Reszta czasu bardzo wolno.'], zegar: [...Array(6)].flatMap((_, i) => [[`Żywo ${i + 1} z 6`, 20], ['Trucht', 60]]) },
  { id: 'bieg25', nazwa: 'Krótki trucht', rola: 'baza', min: 25, gdzie: 'dwor', kroki: ['25 minut bardzo spokojnie. Też się liczy.'] },
  { id: 'marsz', nazwa: 'Marsz pod górę na bieżni', rola: 'baza', min: 40, gdzie: 'wszedzie', kroki: ['5 minut płasko.', '30 minut z nachyleniem 8-12, prędkość 4-6 km/h. Nie trzymaj się poręczy.', '5 minut płasko.'] },
  { id: 'bieznia', nazwa: 'Spokojny bieg na bieżni', rola: 'baza', min: 30, gdzie: 'wszedzie', kroki: ['Ustaw nachylenie 1-2.', '5 minut marszu, 20 minut spokojnego biegu, 5 minut marszu.'] },
  { id: 'airbike', nazwa: 'Airbike spokojnie', rola: 'baza', min: 40, gdzie: 'praca', kroki: ['5 minut lekko.', '30 minut równo, możesz rozmawiać.', '5 minut lekko.'] },
  { id: 'trenlekko', nazwa: 'Trenażer lekko', rola: 'baza', min: 35, gdzie: 'dom', kroki: ['35 minut lekko, 85-95 obrotów na minutę.', 'Nogi mają się rozkręcić, nie zmęczyć.'] },
  { id: 'trenkrotko', nazwa: 'Trenażer bardzo lekko', rola: 'baza', min: 20, gdzie: 'dom', kroki: ['20 minut bardzo lekko, na rozruszanie nóg.'] },
  { id: 'basen', nazwa: 'Basen', rola: 'baza', min: 40, gdzie: 'poza', kroki: ['200 m spokojnie.', '8 razy 25 m z myślą o długim, spokojnym ruchu. Odpoczynek 20 sekund.', 'Reszta dowolnie i spokojnie.'] },
  { id: 'hiit', nazwa: 'HIIT grupowy', rola: 'akcent', min: 75, gdzie: 'poza', kroki: ['Jedyny mocny trening tygodnia.', '2 godziny przed zjedz 2 kromki chleba z miodem i banana.', 'Następny dzień spokojnie.'] },
  { id: 'trenmocno', nazwa: 'Trenażer mocniej 4 x 3 min', rola: 'akcent', min: 49, gdzie: 'dom', kroki: ['15 minut spokojnie.', '4 razy: 3 minuty mocno, 3 minuty lekko. Mocno to 8 na 10: powiesz kilka słów, ale nie całe zdanie.', '10 minut lekko.'], zegar: [['Rozgrzewka', 900], ...[...Array(4)].flatMap((_, i) => [[`Mocno ${i + 1} z 4`, 180], ['Lekko', 180]]), ['Schłodzenie', 600]] },
  { id: 'spacer', nazwa: 'Spacer', rola: 'mob', min: 45, gdzie: 'dwor', kroki: ['45 minut spokojnym krokiem. Dobry na dzień po mocnym treningu.'] },
  { id: 'gumy', nazwa: 'Gumy i mobilność', rola: 'mob', min: 20, gdzie: 'wszedzie', kroki: ['Guma nad kolanami: 15 kroków w bok w każdą stronę, 2 razy.', 'Rozciąganie gumy przed klatką: 2 serie po 15.', 'Potem zestaw poniżej.'], mob: true },
  { id: 'mob10', nazwa: 'Mobilność', rola: 'mob', min: 10, gdzie: 'wszedzie', kroki: [], mob: true },
];
const trening = (id) => TRENINGI.find((t) => t.id === id) || wzTrening(id);

const BOL = { plecy: 'Plecy', lokiec: 'Łokieć', nogi: 'Kolano lub noga' };
const CW_LOKIEC = ['pompki', 'wioslo', 'wycisk', 'podciag', 'deska', 'wioslok', 'nadglowe', 'twarz', 'mlotek', 'walizka'];
const POWODY = { ochota: 'Nie mam ochoty', zmeczenie: 'Jestem zmęczony', bol: 'Coś boli', czas: 'Brak czasu', wyjazd: 'Wyjazd' };

// Służba wynika z jednej daty i cyklu. Pojedynczy dzień można zmienić ręcznie.
function czySluzba(iso, kotwica, stan) {
  if (stan && typeof stan.sluzba === 'boolean') { return stan.sluzba; }
  if (!kotwica) { return false; }
  return ((roznica(iso, kotwica) % CYKL_SLUZBY) + CYKL_SLUZBY) % CYKL_SLUZBY === 0;
}

// Zwraca powód odrzucenia albo null
function przeszkoda(t, c) {
  if (t.gdzie === 'praca' && !c.sluzba) { return 'sprzęt w pracy'; }
  if (c.sluzba && ['dom', 'dwor', 'poza'].includes(t.gdzie)) { return 'służba'; }
  if (t.min > c.czas) { return 'za mało czasu'; }
  if (c.smog && t.gdzie === 'dwor') { return 'smog'; }
  if (c.wycinka && (CIEZKIE.includes(t.rola))) { return 'wycinka'; }
  if (c.bol === 'plecy' && CIEZKIE.includes(t.rola)) { return 'plecy'; }
  if (c.bol === 'nogi' && (CIEZKIE.includes(t.rola) || ['bieg', 'biegzywo', 'bieg25', 'bieznia', 'marsz', 'spacer'].includes(t.id))) { return 'noga'; }
  if (c.bol === 'lokiec' && ['hiit', 'basen', 'airbike'].includes(t.id)) { return 'łokieć'; }
  if (c.sily === 'slabo' && (CIEZKIE.includes(t.rola) || t.min > 45)) { return 'słabszy dzień'; }
  if (c.sily === 'srednio' && (t.rola === 'akcent' || t.id === 'gory')) { return 'średnie siły'; }
  if (t.rola === 'akcent' && (c.ile.akcent >= CEL_7_DNI.akcent || c.wczorajCiezko)) { return 'mocny trening już był'; }
  if (t.rola === 'sila' && c.wczoraj.includes('sila')) { return 'siła była dziś lub wczoraj'; }
  if (t.id === 'gory' && c.wczorajCiezko) { return 'za wcześnie po ciężkim treningu'; }
  if (c.przerwa > 14 && (t.rola === 'akcent' || t.min > 75)) { return 'łagodny powrót'; }
  return null;
}

function punkty(t, c) {
  let p = 10;
  const brak = CEL_7_DNI[t.rola] - (c.ile[t.rola] || 0);
  if (t.rola === 'sila') { p += brak > 0 ? 30 + brak * 12 : -20; }
  if (t.rola === 'dlugi') { p += brak > 0 ? 42 : -15; if (c.wczorajCiezko) { p -= 25; } }
  if (t.rola === 'akcent') { p += brak > 0 ? 30 : -50; }
  if (t.rola === 'baza') { p += brak > 0 ? 22 : 4; if (c.wczorajCiezko) { p += 8; } }
  if (t.rola === 'mob') { p += c.wczorajCiezko ? 22 : 2; if (t.id === 'spacer' && c.wczorajCiezko) { p += 8; } }
  if (t.gdzie === 'praca') { p += 6; }
  if (t.gdzie === 'dwor') { p += 5; }
  if (['silakrotka', 'siladom20', 'bieg25', 'trenkrotko', 'mob10'].includes(t.id) && c.czas > 30) { p -= 14; }
  if (t.id === 'gory') { p -= 8; }
  if (t.gdzie === 'poza') { p -= 10; }
  if (t.id === c.ostatniaSila) { p -= 10; }
  if (c.ostatnie.includes(t.id)) { p -= 12; }
  if (c.odlozone.includes(t.id)) { p += 18; }
  if (c.przerwa > 14) { p -= t.min / 10; }
  return p;
}

// historia: [{data, typ, rola, trudnosc}], najnowsze gdziekolwiek
function kontekst(iso, historia, stan, sluzba, odlozone, wycinkaWczoraj) {
  const ile = { sila: 0, dlugi: 0, baza: 0, akcent: 0, mob: 0 };
  const wczoraj = []; const ostatnie = [];
  let wczorajCiezko = false; let przerwa = 999; let sila = null;
  historia.forEach((h) => {
    const r = roznica(iso, h.data);
    if (r < 0) { return; }
    przerwa = Math.min(przerwa, r);
    if (r <= 6) { ile[h.rola] += 1; }
    if (r <= 2) { ostatnie.push(h.typ); }
    if (r <= 1) { wczoraj.push(h.rola); if (CIEZKIE.includes(h.rola) || h.trudnosc >= 8) { wczorajCiezko = true; } }
    if (['silaA', 'silaB'].includes(h.typ) && (!sila || h.data > sila.data)) { sila = h; }
  });
  return { sluzba, czas: stan.czas || (sluzba ? 60 : 90), sily: stan.sily || 'dobrze', smog: !!stan.smog, bol: stan.bol || null,
    wycinka: !!stan.wycinka || wycinkaWczoraj, ile, wczoraj, wczorajCiezko, ostatnie, ostatniaSila: sila && sila.typ, przerwa: przerwa === 999 ? 0 : przerwa, odlozone };
}

function propozycje(c, pomin = []) {
  const pasuje = TRENINGI.filter((t) => !przeszkoda(t, c) && !pomin.includes(t.id))
    .map((t) => ({ t, p: punkty(t, c) })).sort((a, b) => b.p - a.p).map((x) => x.t);
  const polecany = pasuje[0];
  if (!polecany) { return []; }
  const zamiennik = pasuje.find((t) => t.id !== polecany.id && t.rola !== polecany.rola && t.min > 20) || pasuje.find((t) => t.id !== polecany.id);
  const krotko = pasuje.find((t) => t.min <= 25 && t !== polecany && t !== zamiennik);
  return [polecany, zamiennik, krotko].filter(Boolean);
}

function dlaczego(t, c) {
  if (c.odlozone.includes(t.id)) { return 'Odłożony wcześniej, dziś znowu pasuje.'; }
  if (c.wycinka) { return 'Po wycince oszczędzamy plecy i ręce.'; }
  if (c.bol) { return 'Dobrany tak, żeby nie obciążać bolącego miejsca.'; }
  if (c.sily === 'slabo') { return 'Słabszy dzień, więc lekko.'; }
  if (c.przerwa > 14) { return 'Spokojny powrót po przerwie.'; }
  if (t.rola === 'sila') { return `Siły w ostatnich dniach: ${c.ile.sila} z ${CEL_7_DNI.sila}.`; }
  if (t.rola === 'dlugi') { return c.ile.dlugi ? 'Masz dziś na to czas.' : 'W tym tygodniu nie było jeszcze dłuższego wysiłku.'; }
  if (t.rola === 'akcent') { return 'Jesteś wypoczęty, dobry dzień na mocniejszy trening.'; }
  if (c.wczorajCiezko) { return 'Lżej po ciężkim treningu.'; }
  return 'Spokojny ruch buduje bazę.';
}

// ---------- Garmin ----------
const BIEGI = ['Bieg na bieżni', 'Bieganie', 'Bieganie Ultra', 'Bieg lekkoatletyczny', 'Bieg w pomieszczeniu'];
function wierszeCSV(tekst) {
  const w = []; let pole = ''; let rzad = []; let wCudz = false;
  const t = tekst.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i += 1) {
    const z = t[i];
    if (wCudz) { if (z === '"') { if (t[i + 1] === '"') { pole += '"'; i += 1; } else { wCudz = false; } } else { pole += z; } continue; }
    if (z === '"') { wCudz = true; } else if (z === ',') { rzad.push(pole); pole = ''; } else if (z === '\n') { rzad.push(pole.replace(/\r$/, '')); w.push(rzad); rzad = []; pole = ''; } else { pole += z; }
  }
  if (pole || rzad.length) { rzad.push(pole); w.push(rzad); }
  return w;
}
const liczba = (x) => { const n = parseFloat(String(x || '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const minuty = (x) => { const c = String(x || '').split(',')[0].split(':').map(Number); return c.some(Number.isNaN) ? 0 : Math.round(c.reduce((s, v) => s * 60 + v, 0) / 60); };

function zGarmina(tekst) {
  const [nagl, ...r] = wierszeCSV(tekst);
  const k = (n) => nagl.indexOf(n);
  if (k('Typ aktywności') < 0 || k('Data') < 0 || k('Czas') < 0) { throw new Error('To nie jest lista aktywności z Garmina.'); }
  return r.filter((w) => /^\d{4}-\d\d-\d\d/.test(w[k('Data')] || '')).map((w) => {
    const typ = w[k('Typ aktywności')]; const min = minuty(w[k('Czas')]);
    let km = liczba(w[k('Dystans')]);
    if (/ływanie/.test(typ) || (km > 300 && typ !== 'Kolarstwo')) { km /= 1000; }
    const te = liczba(w[k('Aerobowy TE')]);
    let rola = 'baza';
    if (typ === 'Trening siłowy') { rola = 'sila'; } else if (typ === 'Joga' || typ === 'Chodzenie') { rola = 'mob'; } else if (typ === 'HIIT' || (typ === 'Kardio' && te >= 2.5)) { rola = min >= 15 ? 'akcent' : 'baza'; } else if (typ === 'Kardio' && te < 1) { rola = 'mob'; } else if (min >= 70 && (BIEGI.includes(typ) || ['Kolarstwo', 'Piesze wędrówki'].includes(typ))) { rola = 'dlugi'; }
    const d = w[k('Data')];
    return { id: `g-${d.replace(/\D/g, '')}`, data: d.slice(0, 10), dane: { typ: 'garmin', nazwa: typ, tytul: w[k('Tytuł')] || '', rola, min, km: Math.round(km * 100) / 100, tetno: liczba(w[k('Średnie tętno')]) || null, wznios: liczba(w[k('Całkowity wznios')]) || null } };
  });
}
