// Henter været ved Hamnøy i Lofoten fra Meteorologisk institutt (api.met.no) og nordlysindeksen fra NOAA,
// og skriver vaer.json. Kjøres av GitHub Actions, aldri i nettleseren til besøkende.
import { readFileSync, writeFileSync } from 'node:fs';

const LAT = 67.95, LON = 13.09; // fotopunktet ved E10, Hamnøy
const UA = 'focelix.no-vaer/1.0 (https://focelix.no; github.com/Vozix-norway/focelix-website)';

const res = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${LAT}&lon=${LON}`, { headers: { 'User-Agent': UA } });
if (!res.ok) { console.log('MET svarte', res.status, '- beholder forrige vaer.json'); process.exit(0); }
const data = await res.json();
const now = Date.now();
const ts = data.properties.timeseries.find(t => Date.parse(t.time) + 36e5 > now) || data.properties.timeseries[0];
const inst = ts.data.instant.details;
const n1 = ts.data.next_1_hours || ts.data.next_6_hours;
const symbol = n1?.summary?.symbol_code || 'cloudy';
const mm = n1?.details?.precipitation_amount ?? 0;
const temp = inst.air_temperature;
const vind = inst.wind_speed ?? 0;
const skydekke = Math.round(inst.cloud_area_fraction ?? 60);
const vindretning = Math.round(inst.wind_from_direction ?? 270);

const kode = symbol.replace(/_(day|night|polartwilight)$/, '');
const lys = symbol.endsWith('_night') ? 'natt' : symbol.endsWith('_polartwilight') ? 'skumring' : 'dag';

let nedbor = null;
if (/snow/.test(kode)) nedbor = 'sno';
else if (/sleet/.test(kode)) nedbor = temp <= 0.5 ? 'sno' : 'regn';
else if (/rain/.test(kode)) nedbor = 'regn';

let vaer;
if (/thunder/.test(kode) || vind >= 14) vaer = 'storm';
else if (nedbor) vaer = nedbor;
else if (skydekke < 20 || /clearsky/.test(kode)) vaer = 'klart';
else if (skydekke < 70 || /fair|partlycloudy/.test(kode)) vaer = 'lettskyet';
else vaer = 'overskyet';

// Nordlysaktivitet (Kp-indeks) fra NOAA SWPC. Brukes bare når det er mørkt og klart.
let kp = null;
try {
  const r = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', { headers: { 'User-Agent': UA } });
  const rows = await r.json();
  const lastRow = rows[rows.length - 1];
  const v = Array.isArray(lastRow) ? lastRow[1] : (lastRow.Kp ?? lastRow.kp_index ?? lastRow.kp);
  kp = Math.round(parseFloat(v) * 10) / 10;
  if (!isFinite(kp)) kp = null;
} catch (e) { console.log('Fant ikke Kp-indeks:', e.message); }

const mnd = new Date().getUTCMonth() + 1;
let sesong = (mnd >= 11 || mnd <= 4) ? 'vinter' : 'sommer';
if ((mnd === 5 || mnd === 10) && temp < 2) sesong = 'vinter';
if (nedbor === 'sno') sesong = 'vinter';

const styrke = nedbor ? Math.round(Math.min(1, Math.max(0.15, mm / 3)) * 100) / 100 : 0;

const ut = {
  sesong, vaer, nedbor, styrke,
  vind: Math.round(vind), vindretning, skydekke, temp: Math.round(temp), kp, lys,
  take: kode === 'fog' || undefined,
  symbol, kilde: 'MET Norway (api.met.no), CC BY 4.0; Kp: NOAA SWPC',
};

// Skriv bare når noe synlig er endret, eller når fila er over 3 timer gammel.
let gammel = null;
try { gammel = JSON.parse(readFileSync('vaer.json', 'utf8')); } catch {}
const { oppdatert: _o, ...g } = gammel || {};
const likt = !!gammel && JSON.stringify(g) === JSON.stringify(ut);
const fersk = gammel && now - Date.parse(gammel.oppdatert) < 3 * 36e5;
if (likt && fersk) { console.log('Ingen endring:', vaer, temp); process.exit(0); }
writeFileSync('vaer.json', JSON.stringify({ oppdatert: new Date(now).toISOString(), ...ut }) + '\n');
console.log('Skrev vaer.json:', sesong, vaer, nedbor, temp, 'C', vind, 'm/s', lys);
