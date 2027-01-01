// Warstwa danych: najpierw zapis w telefonie, potem wysyłka do bazy. Bez internetu nic nie ginie.
const Magazyn = (() => {
  const ADRES = 'https://dlqhdraqqgbzyzbgmjbg.supabase.co';
  const KLUCZ = 'sb_publishable_8DCytm2QEotFhviBO4ljnw_AT4MAahy'; // publiczny z założenia, danych pilnuje logowanie
  const PROBA = new URLSearchParams(location.search).has('proba');
  const STRONA = 500;
  const W_WPISACH = 1;
  // Link z maila „ustaw nowe hasło” niesie w adresie type=recovery; zapamiętujemy to, zanim klient wyczyści adres
  const ODZYSK = /type=recovery/.test(location.hash);
  const POWROT = location.origin + location.pathname;
  const klient = PROBA ? null : supabase.createClient(ADRES, KLUCZ);
  let kto = PROBA ? 'proba' : null;
  let wpisy = {};
  let kolejka = {};
  let trwaWysylka = false;
  let wTrakcie = null; // zmiany zrobione podczas pobierania, żeby ich nie nadpisać
  let naStan = () => {};

  const pelny = (rodzaj, id) => `${rodzaj}|${id}`;
  const miejsce = (co) => `trener-${co}-${kto}`;
  const PAMIEC_KTO = 'trener-kto';
  // Porównanie bez względu na kolejność pól, bo baza układa je po swojemu
  const ulozone = (x) => (Array.isArray(x) ? x.map(ulozone) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ulozone(x[k])])) : x);
  const odcisk = (w) => (w ? JSON.stringify(ulozone([w.dane, !!w.usuniety])) : '');
  const czytaj = (co) => JSON.parse(localStorage.getItem(miejsce(co)) || '{}');

  function zapiszLokalnie() {
    localStorage.setItem(miejsce('wpisy'), JSON.stringify(wpisy));
    // Wpis czekający na wysłanie jest już w 'wpisy', więc kolejka pamięta tylko jego klucz (zdjęcia nie zajmują miejsca dwa razy)
    localStorage.setItem(miejsce('kolejka'), JSON.stringify(Object.fromEntries(Object.entries(kolejka).map(([k, w]) => [k, wpisy[k] === w ? W_WPISACH : w]))));
  }

  function otworz(id) {
    kto = id;
    if (!PROBA) { localStorage.setItem(PAMIEC_KTO, id); }
    wpisy = czytaj('wpisy');
    kolejka = Object.fromEntries(Object.entries(czytaj('kolejka')).map(([k, w]) => [k, w === W_WPISACH ? wpisy[k] : w]).filter(([, w]) => w));
  }

  // Otwiera dane zapamiętane w telefonie bez czekania na internet. Sesję sprawdza potem start().
  function szybko() {
    const id = PROBA ? 'proba' : localStorage.getItem(PAMIEC_KTO);
    if (!id) { return false; }
    otworz(id);
    return true;
  }

  async function start() {
    if (PROBA) { otworz('proba'); return true; }
    const { data, error } = await klient.auth.getSession();
    // Brak internetu to nie wylogowanie: zostają dane z telefonu
    if (!data.session) { return error && error.name === 'AuthRetryableFetchError' ? szybko() : false; }
    otworz(data.session.user.id);
    return true;
  }

  async function zaloguj(email, haslo) {
    const { data, error } = await klient.auth.signInWithPassword({ email, password: haslo });
    if (error) { throw error; }
    otworz(data.user.id);
  }

  async function przypomnij(email) {
    const { error } = await klient.auth.resetPasswordForEmail(email, { redirectTo: POWROT });
    if (error) { throw error; }
  }

  async function noweHaslo(haslo) {
    const { error } = await klient.auth.updateUser({ password: haslo });
    if (error) { throw error; }
  }

  async function wyloguj() {
    await wyslij();
    if (Object.keys(kolejka).length) { throw new Error('Nie wszystko zostało wysłane. Połącz się z internetem i spróbuj ponownie.'); }
    localStorage.removeItem(miejsce('wpisy'));
    localStorage.removeItem(miejsce('kolejka'));
    localStorage.removeItem(PAMIEC_KTO);
    if (klient) { await klient.auth.signOut(); }
  }

  // Pobiera całość stronami i dokłada to, co jeszcze czeka na wysłanie. Zwraca true, gdy w bazie było coś nowego.
  async function pobierz() {
    if (PROBA) { return false; }
    wTrakcie = { ...kolejka };
    await wyslij();
    const nowe = {};
    for (let od = 0; ; od += STRONA) {
      const { data, error } = await klient.from('wpisy').select('rodzaj,id,data,dane,usuniety')
        .order('rodzaj').order('id').range(od, od + STRONA - 1);
      if (error) { throw error; }
      data.forEach((w) => { nowe[pelny(w.rodzaj, w.id)] = w; });
      if (data.length < STRONA) { break; }
    }
    const stare = wpisy;
    wpisy = { ...nowe, ...wTrakcie, ...kolejka };
    wTrakcie = null;
    zapiszLokalnie();
    return Object.keys({ ...stare, ...wpisy }).some((k) => odcisk(stare[k]) !== odcisk(wpisy[k]));
  }

  function zapiszWiele(lista) {
    lista.forEach(({ rodzaj, id, data, dane, usuniety = false }) => {
      const w = { rodzaj, id, data, dane, usuniety };
      wpisy[pelny(rodzaj, id)] = w;
      if (!PROBA) { kolejka[pelny(rodzaj, id)] = w; }
      if (wTrakcie) { wTrakcie[pelny(rodzaj, id)] = w; }
    });
    zapiszLokalnie();
    wyslij();
  }

  async function wyslij() {
    if (PROBA || trwaWysylka) { return; }
    trwaWysylka = true;
    try {
      while (Object.keys(kolejka).length) {
        const paczka = Object.entries(kolejka).slice(0, 200);
        const { error } = await klient.from('wpisy')
          .upsert(paczka.map(([, w]) => ({ ...w, zmieniono: new Date().toISOString() })), { onConflict: 'user_id,rodzaj,id' });
        if (error) { throw error; }
        // Usuwam z kolejki tylko to, czego w międzyczasie nie zmieniono
        paczka.forEach(([k, w]) => { if (kolejka[k] === w) { delete kolejka[k]; } });
        zapiszLokalnie();
      }
    } catch (e) {
      console.warn('Zapis czeka na internet', e.message);
    } finally {
      trwaWysylka = false;
      naStan(Object.keys(kolejka).length);
    }
  }

  const lista = (rodzaj) => Object.values(wpisy).filter((w) => w.rodzaj === rodzaj && !w.usuniety)
    .sort((a, b) => (a.data + a.id < b.data + b.id ? 1 : -1));
  const daj = (rodzaj, id) => { const w = wpisy[pelny(rodzaj, id)]; return w && !w.usuniety ? w.dane : null; };
  const zapisz = (rodzaj, id, data, dane) => zapiszWiele([{ rodzaj, id, data, dane }]);
  const usun = (w) => zapiszWiele([{ ...w, usuniety: true }]);
  const wszystko = () => Object.values(wpisy);

  async function funkcja(nazwa, dane) {
    if (PROBA) { throw new Error('W trybie próbnym nie ma połączenia z zegarkiem.'); }
    const { data, error } = await klient.functions.invoke(nazwa, { body: dane });
    if (!error) { return data; }
    const tresc = error.context && error.context.json ? await error.context.json().catch(() => null) : null;
    throw new Error((tresc && tresc.blad) || 'Nie udało się połączyć z zegarkiem.');
  }

  window.addEventListener('online', wyslij);
  return { PROBA, ODZYSK, szybko, start, zaloguj, przypomnij, noweHaslo, wyloguj, pobierz, lista, daj, zapisz, zapiszWiele, usun, wszystko, funkcja, ustawStan: (f) => { naStan = f; } };
})();
