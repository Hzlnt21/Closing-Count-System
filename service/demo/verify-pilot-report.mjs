import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { businessDate, validateBusinessSettings } from '../src/business-date.mjs';
import { businessDateInput, uuid } from '../src/catalog.mjs';

class CheckError extends Error {}

function check(condition, message) {
  if (!condition) throw new CheckError(message);
}

function originFor(value) {
  let url;
  try { url = new URL(value); } catch { throw new CheckError('Alamat layanan tidak valid.'); }
  const localHttp = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  check((url.protocol === 'https:' || localHttp) && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash, 'Masukkan origin HTTPS atau HTTP loopback tanpa path.');
  return url.origin;
}

function counts(rows, idField, quantityField, limit, allowZero = false) {
  check(Array.isArray(rows) && rows.length <= limit, 'Daftar hasil closing tidak valid.');
  const seen = new Map();
  const maximum = quantityField === 'quantity' ? 9999 : Number.MAX_SAFE_INTEGER;
  for (const row of rows) {
    const id = uuid(row?.[idField]);
    const value = row[quantityField];
    check(Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1) && value <= maximum && !seen.has(id),
      'Jumlah harus bilangan bulat dan ID tidak boleh berulang.');
    seen.set(id, value);
  }
  return seen;
}

function matches(actual, expected) {
  const positive = [...actual].filter(([, value]) => value !== 0);
  return positive.length === expected.size && positive.every(([id, value]) => expected.get(id) === value);
}

export async function verifyPilotReport(input) {
  const origin = originFor(input.origin);
  check(typeof input.accessToken === 'string' && /^[a-f0-9]{64}$/.test(input.accessToken), 'Token sesi penyelia diperlukan.');
  const outletId = uuid(input.outletId);
  const closingId = uuid(input.closingId);
  const targetDate = businessDateInput(input.businessDate);
  const { timezone, cutoffMinutes, reports } = input;
  validateBusinessSettings(timezone, cutoffMinutes);
  const closingBusinessSettings = input.closingBusinessSettings === undefined ? { timezone, cutoffMinutes } : input.closingBusinessSettings;
  try {
    validateBusinessSettings(closingBusinessSettings?.timezone, closingBusinessSettings?.cutoffMinutes);
  } catch {
    throw new CheckError('Zona waktu dan jam pergantian hari closing harus lengkap dan valid.');
  }
  check(Array.isArray(reports) && reports.length >= 1 && reports.length <= 10, 'Masukkan antara satu dan sepuluh generasi laporan.');
  const generations = new Set();
  const expected = reports.map(row => {
    const { generation, closingRevision } = row;
    check(Number.isSafeInteger(generation) && generation > 0 && !generations.has(generation) &&
      Number.isSafeInteger(closingRevision) && closingRevision > 0, 'Generasi dan revisi laporan tidak valid.');
    generations.add(generation);
    return { generation, closingRevision, menus: counts(row.menus, 'menuId', 'quantity', 500),
      ingredients: counts(row.ingredients, 'ingredientId', 'total', 1000) };
  });

  async function get(path, purpose) {
    const response = await fetch(origin + '/api/v1' + path, { method: 'GET', redirect: 'error',
      headers: { Authorization: `Bearer ${input.accessToken}` }, signal: AbortSignal.timeout(10_000) });
    check(response.ok, `${purpose} gagal (HTTP ${response.status}).`);
    return (await response.json()).data;
  }

  const outletPath = `/outlets/${outletId}`;
  const outlet = await get(outletPath, 'Pemeriksaan outlet');
  check(outlet?.id === outletId && ['SUPERVISOR', 'ADMIN'].includes(outlet.role), 'Sesi bukan penyelia atau admin outlet yang dipilih.');
  const date = await get(outletPath + '/business-date', 'Pemeriksaan tanggal bisnis');
  const now = new Date(date?.serverTime);
  check(outlet.timezone === timezone && outlet.cutoffMinutes === cutoffMinutes && date?.timezone === timezone &&
    date.cutoffMinutes === cutoffMinutes && Number.isFinite(now.getTime()) &&
    date.businessDate === businessDate(now, timezone, cutoffMinutes), 'Zona waktu, jam pergantian hari, atau tanggal bisnis berbeda.');

  const verified = [];
  for (const reference of expected) {
    const report = await get(`/closings/${closingId}/reports/${reference.generation}`, 'Pembacaan laporan terkunci');
    const label = `Generasi ${reference.generation}`;
    const closing = report?.closing;
    check(report?.format === 'closing-count-report' && report.schemaVersion === 1 && report.closingId === closingId &&
      report.outletId === outletId && report.generation === reference.generation && report.closingRevision === reference.closingRevision &&
      closing?.id === closingId && closing.outletId === outletId && closing.state === 'LOCKED' && closing.businessDate === targetDate &&
      closing.generation === reference.generation && closing.closingRevision === reference.closingRevision,
    `${label} tidak cocok dengan closing, tanggal bisnis, atau revisi yang dipilih.`);
    check(closing.timezone === closingBusinessSettings.timezone && closing.cutoffMinutes === closingBusinessSettings.cutoffMinutes,
      `${label} memakai zona waktu atau jam pergantian hari closing yang berbeda dari catatan.`);
    check(matches(counts(closing.entries, 'menuId', 'quantity', 500, true), reference.menus), `${label} memiliki jumlah porsi yang berbeda.`);
    check(matches(counts(closing.ingredientTotals, 'id', 'total', 1000), reference.ingredients), `${label} memiliki pemakaian bahan yang berbeda.`);
    verified.push({ generation: reference.generation, closingRevision: reference.closingRevision,
      portions: [...reference.menus.values()].reduce((total, count) => total + count, 0) });
  }
  return { status: 'PILOT_REPORTS_MATCH', businessDate: targetDate, currentBusinessDate: date.businessDate,
    closingBusinessSettings: { timezone: closingBusinessSettings.timezone, cutoffMinutes: closingBusinessSettings.cutoffMinutes }, reports: verified };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    check(process.argv.length === 2, 'Masukkan JSON privat melalui stdin.');
    const input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
    console.log(JSON.stringify(await verifyPilotReport(input), null, 2));
  } catch (error) {
    console.error(error instanceof CheckError ? error.message : 'Pemeriksaan gagal. Periksa input dan koneksi lokal.');
    process.exitCode = 1;
  }
}
