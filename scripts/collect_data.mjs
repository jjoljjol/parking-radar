#!/usr/bin/env node
// 공공데이터포털 「전국주차장정보표준데이터」(15012896) 전량 수집.
// API 키는 환경변수 DATA_GO_KR_SERVICE_KEY 에서만 읽는다. 클라이언트에 절대 넣지 않는다.
// 사용: DATA_GO_KR_SERVICE_KEY=... node scripts/collect_data.mjs --out data/parking_kr.json
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildDataset, extractApiItems, extractTotalCount, formatDataset } from './build_data.mjs';

const ENDPOINT = 'https://api.data.go.kr/openapi/tn_pubr_prkplce_info_api';
const NUM_OF_ROWS = 1000;
const MAX_PAGES = 100;

function decodeKey(key) {
  // 이미 인코딩된 키가 들어와도 이중 인코딩되지 않게 한다.
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

async function fetchPage(serviceKey, pageNo) {
  const params = new URLSearchParams({
    serviceKey,
    type: 'json',
    pageNo: String(pageNo),
    numOfRows: String(NUM_OF_ROWS)
  });
  const url = `${ENDPOINT}?${params.toString()}`;
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`JSON 파싱 실패: ${text.slice(0, 200)}`);
      }
      const header = json?.response?.header;
      if (header && header.resultCode && header.resultCode !== '00') {
        throw new Error(`API 오류 ${header.resultCode}: ${header.resultMsg ?? ''}`);
      }
      return json;
    } catch (err) {
      lastError = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastError;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const output = outIdx >= 0 ? args[outIdx + 1] : 'data/parking_kr.json';
  const rawKey = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!rawKey || !rawKey.trim()) {
    console.error('DATA_GO_KR_SERVICE_KEY 환경변수가 없습니다. GitHub Repository Secret에 등록하세요.');
    process.exit(1);
  }
  const serviceKey = decodeKey(rawKey.trim());
  const rawItems = [];
  let totalCount = 0;
  let referenceDate = '';

  for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
    const json = await fetchPage(serviceKey, pageNo);
    const items = extractApiItems(json);
    if (pageNo === 1) {
      totalCount = extractTotalCount(json);
      console.log(`전체 ${totalCount}곳, 페이지당 ${NUM_OF_ROWS}건`);
    }
    if (!items.length) break;
    for (const item of items) {
      rawItems.push(item);
      if (!referenceDate && item.referenceDate) referenceDate = String(item.referenceDate).trim();
    }
    console.log(`page ${pageNo}: +${items.length} (누적 ${rawItems.length})`);
    if (totalCount && rawItems.length >= totalCount) break;
    if (items.length < NUM_OF_ROWS) break;
    await new Promise((r) => setTimeout(r, 150));
  }

  if (!rawItems.length) {
    console.error('수집된 항목이 0건입니다. 활용신청 승인 여부와 키를 확인하세요.');
    process.exit(1);
  }
  // 기준일은 가장 최근 referenceDate 사용.
  const latestDate = rawItems
    .map((r) => String(r.referenceDate ?? '').trim())
    .filter(Boolean)
    .sort()
    .at(-1);

  const dataset = buildDataset(rawItems, { isSample: false, referenceDate: latestDate || referenceDate });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, formatDataset(dataset), 'utf8');
  const withCoords = dataset.items.filter((i) => i.hasCoords).length;
  console.log(`저장 완료: ${output} (전체 ${dataset.items.length}곳, 좌표 있음 ${withCoords}곳, 기준일 ${dataset.meta.referenceDate})`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
