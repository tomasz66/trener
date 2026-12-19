// Zamienia odpowiedź z Intervals na wpisy aplikacji. Bez zapisu i bez ekranów.
const Intervals = (() => {
  const TYPY = { Run: 'Bieganie', TrailRun: 'Bieganie Ultra', VirtualRun: 'Bieg na bieżni', WeightTraining: 'Trening siłowy', HighIntensityIntervalTraining: 'HIIT', Crossfit: 'HIIT', Ride: 'Kolarstwo', VirtualRide: 'Kolarstwo', MountainBikeRide: 'Kolarstwo', GravelRide: 'Kolarstwo', Swim: 'Pływanie na basenie', OpenWaterSwim: 'Pływanie open water', Hike: 'Piesze wędrówki', Walk: 'Chodzenie', Yoga: 'Joga', Workout: 'Kardio', Elliptical: 'Orbitrek' };
  const DLUGI_OD = 70; const TEN_SAM_TRENING = 120000; // ms
  const czas = (id) => { const m = id && id.match(/^g-(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/); return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : null; };

  function rola(nazwa, min) {
    if (nazwa === 'Trening siłowy') { return 'sila'; }
    if (['Joga', 'Chodzenie'].includes(nazwa)) { return 'mob'; }
    if (nazwa === 'HIIT') { return min >= 15 ? 'akcent' : 'baza'; }
    return min >= DLUGI_OD && /^(Bieg|Kolarstwo|Piesze)/.test(nazwa) ? 'dlugi' : 'baza';
  }
  // Pomija treningi znane z pliku Garmina, nawet gdy godzina startu różni się o kilka sekund
  function treningi(lista, znaneId) {
    const znane = [...znaneId].map(czas).filter(Boolean);
    return lista.map((t) => {
      const id = `g-${t.start.slice(0, 19).replace(/\D/g, '')}`; const nazwa = TYPY[t.typ] || t.nazwa || 'Trening';
      const min = Math.round(((t.metry ? t.ruch : 0) || t.calosc || t.ruch || 0) / 60);
      return { id, data: t.start.slice(0, 10), dane: { typ: 'garmin', nazwa, tytul: t.nazwa || '', rola: rola(nazwa, min), min, sek: Math.round((t.metry ? t.ruch : 0) || t.calosc || t.ruch || 0), maks: Math.round(t.maks || 0) || null, km: Math.round((t.metry || 0) / 10) / 100, tetno: Math.round(t.tetno || 0) || null, wznios: Math.round(t.wznios || 0) || null } };
    }).filter((t) => t.dane.min > 0 && !znane.some((z) => Math.abs(z - czas(t.id)) <= TEN_SAM_TRENING));
  }
  const noce = (lista) => lista.filter((n) => n.hrv || n.sen || n.tetno).map((n) => ({ data: n.data, noc: { hrv: n.hrv ? Math.round(n.hrv) : null, sen: n.sen, ocena: n.ocena, tetno: n.tetno } }));
  return { treningi, noce };
})();
