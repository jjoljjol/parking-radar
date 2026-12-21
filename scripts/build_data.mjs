#!/usr/bin/env node
// CSV/JSON 원본을 주차레이더 정적 JSON으로 변환한다.
// 사용: node scripts/build_data.mjs --input fixtures/sample_parking.csv --output data/parking_kr.json [--sample]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { normalizeParking } from '../src/parking.js';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((v) => v.trim() !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    header.forEach((h, i) => { obj[h] = (r[i] ?? '').trim(); });
    return obj;
  });
}

// data.go.kr 응답(JSON)에서 item 배열 추출. 응답 형태 변동에 방어적으로 대응.
export function extractApiItems(payload) {
  if (Array.isArray(payload)) return payload;
  const root = payload?.response ?? payload;
  const body = root?.body ?? root;
  const items = body?.items ?? root?.items;
  if (!items) return [];
  if (Array.isArray(items)) return items;
  if (Array.isArray(items.item)) return items.item;
  if (items.item) return [items.item];
  return [];
}

export function extractTotalCount(payload) {
  const root = payload?.response ?? payload;
  const body = root?.body ?? root;
  return Number(body?.totalCount ?? 0) || 0;
}

function buildMeta({ isSample, referenceDate, count }) {
  const generatedAt = new Date().toISOString();
  return {
    app: 'AIorSI Radar - 주차레이더',
    source: '공공데이터포털 전국주차장정보표준데이터 (데이터 번호 15012896, 행정안전부·국토교통부)',
    sourceUrl: 'https://www.data.go.kr/data/15012896/standard.do',
    license: '저작자표시 (공공데이터 이용허락범위)',
    referenceDate: referenceDate || new Date().toISOString().slice(0, 10),
    generatedAt,
    isSample: Boolean(isSample),
    count,
    notice: isSample
      ? '이 파일은 개발·테스트용 샘플 데이터입니다. 실제 주차장 정보가 아닙니다.'
      : '실제 운영시간·만차 여부와 다를 수 있습니다. 방문 전 지자체 안내를 확인하세요.'
  };
}

// 정적 JSON을 가볍게 유지한다: 빈 값·false는 생략하고 좌표는 소수 6자리로 반올림.
export function compactParking(item) {
  const out = {};
  for (const [key, value] of Object.entries(item)) {
    if (key === 'chargeRaw') {
      if (value && value !== item.chargeType) out.chargeRaw = value;
      continue;
    }
    if (key === 'lat' || key === 'lng') {
      if (value !== null && value !== undefined) out[key] = Math.round(value * 1e6) / 1e6;
      continue;
    }
    if (value === '' || value === null || value === undefined || value === false) continue;
    out[key] = value;
  }
  return out;
}

// meta는 보기 좋게, items는 한 줄에 한 곳씩 저장해 diff를 읽기 쉽게 한다.
export function formatDataset(dataset) {
  const meta = JSON.stringify(dataset.meta, null, 2);
  const rows = dataset.items.map((item) => `    ${JSON.stringify(item)}`).join(',\n');
  return `{\n  "meta": ${meta.replace(/\n/g, '\n  ')},\n  "items": [\n${rows}\n  ]\n}\n`;
}

export function buildDataset(rawItems, { isSample = false, referenceDate = '' } = {}) {
  const items = rawItems.map((raw, i) => normalizeParking(raw, i));
  const dates = items.map((it) => it.referenceDate).filter(Boolean).sort();
  return {
    meta: buildMeta({ isSample, referenceDate: referenceDate || dates.at(-1) || '', count: items.length }),
    items: items.map(compactParking)
  };
}

async function main() {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const input = get('--input');
  const output = get('--output');
  const isSample = args.includes('--sample');
  if (!input || !output) {
    console.error('사용: node scripts/build_data.mjs --input <csv|json> --output <json> [--sample]');
    process.exit(1);
  }
  const text = await readFile(input, 'utf8');
  let rawItems;
  if (input.toLowerCase().endsWith('.csv')) {
    rawItems = parseCsv(text);
  } else {
    const parsed = JSON.parse(text);
    rawItems = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : extractApiItems(parsed);
  }
  const dataset = buildDataset(rawItems, { isSample });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, formatDataset(dataset), 'utf8');
  const withCoords = dataset.items.filter((i) => i.hasCoords).length;
  console.log(`생성 완료: ${output} (전체 ${dataset.items.length}곳, 좌표 있음 ${withCoords}곳, 샘플=${dataset.meta.isSample})`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
