import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  classifyChargeType,
  normalizeParking,
  estimateFee,
  haversineMeters,
  queryParking,
  operatingHoursText,
  directionsLinks,
  formatDistance,
  formatWon,
  FEE_UNKNOWN_TEXT
} from '../src/parking.js';
import { parseCsv, buildDataset, extractApiItems } from '../scripts/build_data.mjs';

const BASE = {
  prkplceNo: 'T1',
  prkplceNm: '테스트 주차장',
  prkplceSe: '공공',
  prkplceType: '노외',
  rdnmadr: '서울특별시 중구 테스트로 1',
  prkcmprt: '50',
  latitude: '37.5665',
  longitude: '126.9780',
  parkingchrgeInfo: '유료',
  basicTime: '30',
  basicCharge: '1500',
  addUnitTime: '10',
  addUnitCharge: '500',
  dayCmmtkt: '15000',
  spcmnt: ''
};

test('요금 구분: 무료/유료/혼합, 모르는 값은 보수적으로 유료', () => {
  assert.equal(classifyChargeType('무료'), '무료');
  assert.equal(classifyChargeType(' 유료 '), '유료');
  assert.equal(classifyChargeType('혼합'), '혼합');
  assert.equal(classifyChargeType('부분유료'), '유료');
  assert.equal(classifyChargeType(''), '유료');
  assert.equal(classifyChargeType(undefined), '유료');
  assert.equal(classifyChargeType('무료(주말)'), '유료');
});

test('예상 요금: 기본시간 이내는 기본요금, 초과분은 추가단위 올림 계산', () => {
  const item = normalizeParking(BASE);
  assert.equal(estimateFee(item, 30).amount, 1500);
  assert.equal(estimateFee(item, 30).text, '1,500원');
  assert.equal(estimateFee(item, 60).amount, 3000); // 1500 + ceil(30/10)*500
  assert.equal(estimateFee(item, 120).amount, 6000);
  assert.equal(estimateFee(item, 180).amount, 9000);
  assert.equal(estimateFee(item, 40).amount, 2000); // ceil(10/10)
  assert.equal(estimateFee(item, 31).amount, 2000); // 올림
});

test('예상 요금: 무료는 0원, 누락·0원은 요금 미표기', () => {
  const free = normalizeParking({ ...BASE, parkingchrgeInfo: '무료', basicCharge: '' });
  assert.equal(estimateFee(free, 60).status, 'free');
  assert.equal(estimateFee(free, 60).text, '무료');

  const zero = normalizeParking({ ...BASE, basicCharge: '0' });
  assert.equal(estimateFee(zero, 60).status, 'unknown');
  assert.equal(estimateFee(zero, 60).text, FEE_UNKNOWN_TEXT);

  const noBasic = normalizeParking({ ...BASE, basicTime: '', basicCharge: '' });
  assert.equal(estimateFee(noBasic, 60).text, FEE_UNKNOWN_TEXT);

  const noAdd = normalizeParking({ ...BASE, addUnitTime: '', addUnitCharge: '' });
  assert.equal(estimateFee(noAdd, 30).amount, 1500);
  assert.equal(estimateFee(noAdd, 60).text, FEE_UNKNOWN_TEXT);

  const zeroAdd = normalizeParking({ ...BASE, addUnitCharge: '0' });
  assert.equal(estimateFee(zeroAdd, 60).text, FEE_UNKNOWN_TEXT);
});

test('원본 오타 필드명 파싱: weekdayOperColseHhmm, satOperOperOpenHhmm, holidayCloseOpenHhmm', () => {
  const item = normalizeParking({
    ...BASE,
    weekdayOperOpenHhmm: '09:00',
    weekdayOperColseHhmm: '22:00',
    satOperOperOpenHhmm: '10:00',
    satOperCloseHhmm: '18:00',
    holidayOperOpenHhmm: '10:00',
    holidayCloseOpenHhmm: '20:00'
  });
  assert.equal(item.weekdayClose, '22:00');
  assert.equal(item.satOpen, '10:00');
  assert.equal(item.satClose, '18:00');
  assert.equal(item.holidayOpen, '10:00');
  assert.equal(item.holidayClose, '20:00');
  assert.equal(item.operatesHoliday, true);
  const hours = operatingHoursText(item);
  assert.equal(hours.weekday, '09:00~22:00');
  assert.equal(hours.sat, '10:00~18:00');
  assert.equal(hours.holiday, '10:00~20:00');
});

test('공휴일 운영 판정: 시간이 없으면 미운영', () => {
  const item = normalizeParking({
    ...BASE,
    holidayOperOpenHhmm: '',
    holidayCloseOpenHhmm: '',
    parkingchrgeInfo: '무료'
  });
  assert.equal(item.operatesHoliday, false);
  const closed = normalizeParking({ ...BASE, holidayOperOpenHhmm: '휴무', holidayCloseOpenHhmm: '' });
  assert.equal(closed.operatesHoliday, false);
});

test('좌표 파싱: 없는 주차장은 hasCoords=false, lat/lng=null', () => {
  const noCoord = normalizeParking({ ...BASE, latitude: '', longitude: '' });
  assert.equal(noCoord.hasCoords, false);
  assert.equal(noCoord.lat, null);
  assert.equal(noCoord.lng, null);
  const bad = normalizeParking({ ...BASE, latitude: '0', longitude: '0' });
  assert.equal(bad.hasCoords, false);
});

test('Haversine 거리: 서울시청-강남역 약 8.8km', () => {
  const d = haversineMeters(37.5665, 126.978, 37.4979, 127.0276);
  assert.ok(d > 8700 && d < 8900, `distance=${d}`);
  assert.equal(haversineMeters(37.5, 127, 37.5, 127), 0);
  assert.equal(formatDistance(450), '450m');
  assert.equal(formatDistance(1234), '1.2km');
  assert.equal(formatWon(1500), '1,500원');
});

test('거리순 정렬·반경 필터·요금 필터·좌표 없는 항목 목록 유지', () => {
  const items = [
    { ...BASE, prkplceNo: 'A', prkplceNm: '먼 유료', latitude: '37.5000', longitude: '127.0000', parkingchrgeInfo: '유료' },
    { ...BASE, prkplceNo: 'B', prkplceNm: '가까운 무료', latitude: '37.5670', longitude: '126.9785', parkingchrgeInfo: '무료' },
    { ...BASE, prkplceNo: 'C', prkplceNm: '중간 혼합', latitude: '37.5600', longitude: '126.9800', parkingchrgeInfo: '혼합', spcmnt: '장애인 전용구역 1면' },
    { ...BASE, prkplceNo: 'D', prkplceNm: '좌표 없음 무료', latitude: '', longitude: '', parkingchrgeInfo: '무료' }
  ].map((r, i) => normalizeParking(r, i));
  const center = { lat: 37.5665, lng: 126.978 };

  const all = queryParking(items, { center, radiusM: 1000, filter: 'all' });
  assert.deepEqual(all.nearby.map((i) => i.id), ['B', 'C']);
  assert.deepEqual(all.noCoords.map((i) => i.id), ['D']);
  assert.ok(all.nearby[0].distance < all.nearby[1].distance);

  const wide = queryParking(items, { center, radiusM: 10000, filter: 'all' });
  assert.deepEqual(wide.nearby.map((i) => i.id), ['B', 'C', 'A']);

  assert.deepEqual(queryParking(items, { center, radiusM: 10000, filter: 'free' }).nearby.map((i) => i.id), ['B']);
  assert.deepEqual(queryParking(items, { center, radiusM: 10000, filter: 'paid' }).nearby.map((i) => i.id), ['A']);
  assert.deepEqual(queryParking(items, { center, radiusM: 10000, filter: 'mixed' }).nearby.map((i) => i.id), ['C']);
  assert.deepEqual(queryParking(items, { center, radiusM: 10000, filter: 'public' }).nearby.map((i) => i.id), ['B', 'C', 'A']);
  assert.deepEqual(queryParking(items, { center, radiusM: 10000, filter: 'disabled' }).nearby.map((i) => i.id), ['C']);

  const searched = queryParking(items, { center, radiusM: 10000, filter: 'all', query: '가까운' });
  assert.deepEqual(searched.nearby.map((i) => i.id), ['B']);
  assert.equal(searched.noCoords.length, 0);
});

test('길찾기 링크: 카카오·네이버·구글', () => {
  const item = normalizeParking({ ...BASE, prkplceNm: '테스트 주차장' });
  const links = directionsLinks(item);
  assert.equal(links.length, 3);
  assert.match(links[0].href, /map\.kakao\.com\/link\/to\//);
  assert.match(links[1].href, /map\.naver\.com\//);
  assert.match(links[2].href, /google\.com\/maps\/dir\//);
  assert.ok(links.every((l) => l.href.includes('37.5665')));
});

test('CSV 파서: BOM·따옴표·쉼표 포함 필드 처리', () => {
  const csv = '\uFEFFprkplceNm,parkingchrgeInfo,spcmnt\r\n"쉼표, 주차장",무료,"장애인 1면, 경차 할인"\r\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].prkplceNm, '쉼표, 주차장');
  assert.equal(rows[0].spcmnt, '장애인 1면, 경차 할인');
});

test('샘플 CSV fixture: 49곳, 요금 유형 모두 포함, 좌표 없는 항목 3곳 이상', async () => {
  const csv = await readFile(new URL('../fixtures/sample_parking.csv', import.meta.url), 'utf8');
  const rows = parseCsv(csv);
  assert.equal(rows.length, 49);
  rows.forEach((r, i) => assert.equal(r.referenceDate, '2026-11-30', `row ${i + 1} referenceDate`));
  const ds = buildDataset(rows, { isSample: true });
  assert.equal(ds.meta.isSample, true);
  assert.equal(ds.meta.count, 49);
  assert.equal(ds.items.filter((i) => !i.hasCoords).length, 3);
  const types = new Set(ds.items.map((i) => i.chargeType));
  assert.deepEqual([...types].sort(), ['무료', '유료', '혼합']);
  assert.ok(ds.items.some((i) => i.operatesHoliday));
  assert.ok(ds.items.some((i) => i.isDisabledZone));
  assert.ok(ds.items.some((i) => i.chargeRaw === '부분유료' && i.chargeType === '유료'));
  assert.ok(ds.items.some((i) => estimateFee(i, 60).status === 'unknown'));
});

test('JSON fixtures: data.go.kr 응답 형태(body.items.item) 파싱', async () => {
  const raw = JSON.parse(await readFile(new URL('../fixtures/sample_parking.json', import.meta.url), 'utf8'));
  const items = extractApiItems(raw);
  assert.equal(items.length, 2);
  const ds = buildDataset(items, { isSample: true });
  assert.equal(ds.items[1].basicCharge, 1500);
  assert.equal(ds.items[1].dayTicket, 12000);
  assert.equal(ds.items[1].isDisabledZone, true);
  const est = estimateFee(ds.items[1], 120);
  assert.equal(est.amount, 6000);
});
