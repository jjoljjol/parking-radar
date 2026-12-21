// 주차레이더 공통 순수 로직 (브라우저·Node 테스트·수집 스크립트 공용)
// 원본 필드명 오타를 그대로 지원한다:
//   weekdayOperColseHhmm, satOperOperOpenHhmm, holidayCloseOpenHhmm

export const RADIUS_OPTIONS = [500, 1000, 2000, 5000];
export const TIME_OPTIONS = [30, 60, 120, 180];
export const FEE_UNKNOWN_TEXT = '요금 미표기';

export const FILTERS = [
  { id: 'all', label: '전체' },
  { id: 'free', label: '무료' },
  { id: 'paid', label: '유료' },
  { id: 'mixed', label: '혼합' },
  { id: 'public', label: '공영' },
  { id: 'disabled', label: '장애인구역' },
  { id: 'holiday', label: '공휴일운영' }
];

export const CHARGE_TYPES = ['무료', '유료', '혼합'];

function str(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export function toNumber(v) {
  const s = str(v).replace(/,/g, '').replace(/원$/, '').trim();
  if (!s || s === '-' || s === 'null' || s === 'undefined') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function toPositiveInt(v) {
  const n = toNumber(v);
  if (n === null || n <= 0) return null;
  return Math.round(n);
}

// 요금 정본: parkingchrgeInfo. 모르는 값은 보수적으로 '유료'.
export function classifyChargeType(v) {
  const s = str(v);
  if (s === '무료') return '무료';
  if (s === '혼합') return '혼합';
  return '유료';
}

function firstNonEmpty(raw, keys) {
  for (const k of keys) {
    const v = str(raw[k]);
    if (v) return v;
  }
  return '';
}

// 공공데이터포털 원본 레코드(필드명 그대로) -> 앱 내부 아이템
export function normalizeParking(raw, index = 0) {
  const chargeRaw = firstNonEmpty(raw, ['parkingchrgeInfo', 'parkingChargeInfo', 'parkingchrgeinfo']);
  const chargeType = classifyChargeType(chargeRaw);
  const lat = toNumber(raw.latitude ?? raw.lat);
  const lng = toNumber(raw.longitude ?? raw.lng ?? raw.lon);
  const hasCoords = lat !== null && lng !== null && lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;
  const spaces = toPositiveInt(raw.prkcmprt);
  const weekdayOpen = firstNonEmpty(raw, ['weekdayOperOpenHhmm']);
  const weekdayClose = firstNonEmpty(raw, ['weekdayOperColseHhmm', 'weekdayOperCloseHhmm']);
  const satOpen = firstNonEmpty(raw, ['satOperOperOpenHhmm', 'satOperOpenHhmm']);
  const satClose = firstNonEmpty(raw, ['satOperCloseHhmm', 'satOperOperCloseHhmm']);
  const holidayOpen = firstNonEmpty(raw, ['holidayOperOpenHhmm', 'holidayOpenHhmm']);
  const holidayClose = firstNonEmpty(raw, ['holidayCloseOpenHhmm', 'holidayOperCloseHhmm']);
  const holidaySe = firstNonEmpty(raw, ['holidayOperSe', 'holidaySe']);
  const prkplceSe = firstNonEmpty(raw, ['prkplceSe']);
  const spcmnt = firstNonEmpty(raw, ['spcmnt']);
  const name = firstNonEmpty(raw, ['prkplceNm', 'name']) || '이름 없는 주차장';
  const no = firstNonEmpty(raw, ['prkplceNo', 'id']) || `row-${index}`;

  return {
    id: String(no),
    name,
    prkplceSe,
    isPublic: /공공|공영|지자체/.test(prkplceSe),
    prkplceType: firstNonEmpty(raw, ['prkplceType']),
    address: firstNonEmpty(raw, ['rdnmadr', 'lnmadr', 'address']) || firstNonEmpty(raw, ['lnmadr']),
    lat: hasCoords ? lat : null,
    lng: hasCoords ? lng : null,
    hasCoords,
    spaces,
    chargeType,
    chargeRaw,
    basicTime: toPositiveInt(raw.basicTime),
    basicCharge: toNumber(raw.basicCharge),
    addUnitTime: toPositiveInt(raw.addUnitTime),
    addUnitCharge: toNumber(raw.addUnitCharge),
    dayTicket: toNumber(raw.dayCmmtkt),
    monthTicket: toNumber(raw.monthCmmtkt),
    spcmnt,
    isDisabledZone: /장애인/.test(spcmnt),
    weekdayOpen,
    weekdayClose,
    satOpen,
    satClose,
    holidayOpen,
    holidayClose,
    holidaySe,
    operatesHoliday: detectHolidayOperation({ holidaySe, holidayOpen, holidayClose }),
    phone: firstNonEmpty(raw, ['phoneNumber']),
    department: firstNonEmpty(raw, ['deptNm', 'institutionNm']),
    referenceDate: firstNonEmpty(raw, ['referenceDate'])
  };
}

export function detectHolidayOperation({ holidaySe, holidayOpen, holidayClose }) {
  const se = str(holidaySe);
  if (/미운영|휴무|불가|없음/.test(se)) return false;
  if (/운영/.test(se)) return true;
  const open = str(holidayOpen);
  const close = str(holidayClose);
  if (/휴무|미운영|불가/.test(open) || /휴무|미운영|불가/.test(close)) return false;
  if (open || close) return true;
  return false;
}

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(meters) {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '거리 미상';
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

export function formatWon(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return FEE_UNKNOWN_TEXT;
  return `${Math.round(amount).toLocaleString('ko-KR')}원`;
}

export function formatTimeLabel(minutes) {
  if (minutes < 60) return `${minutes}분`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

// 예상 요금 계산: basicTime/basicCharge/addUnitTime/addUnitCharge
// 누락·0원은 보수적으로 "요금 미표기"(status: 'unknown').
export function estimateFee(item, minutes) {
  const result = (status, amount) => ({
    status,
    amount,
    text: status === 'free' ? '무료' : status === 'unknown' ? FEE_UNKNOWN_TEXT : formatWon(amount)
  });

  if (!item) return result('unknown', null);
  if (item.chargeType === '무료') return result('free', 0);

  const basicTime = toNumber(item.basicTime);
  const basicCharge = toNumber(item.basicCharge);
  if (
    basicTime === null || basicTime <= 0 ||
    basicCharge === null || basicCharge <= 0 ||
    minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0
  ) {
    return result('unknown', null);
  }
  if (minutes <= basicTime) return result('estimated', basicCharge);

  const addUnitTime = toNumber(item.addUnitTime);
  const addUnitCharge = toNumber(item.addUnitCharge);
  if (addUnitTime === null || addUnitTime <= 0 || addUnitCharge === null || addUnitCharge <= 0) {
    return result('unknown', null);
  }
  const extraUnits = Math.ceil((minutes - basicTime) / addUnitTime);
  return result('estimated', basicCharge + extraUnits * addUnitCharge);
}

export function operatingHoursText(item) {
  const range = (open, close) => {
    if (!open && !close) return '';
    return `${open || '?'}~${close || '?'}`;
  };
  const weekday = range(item.weekdayOpen, item.weekdayClose);
  const sat = range(item.satOpen, item.satClose);
  const holiday = range(item.holidayOpen, item.holidayClose);
  return {
    weekday: weekday || '정보 없음',
    sat: sat || '정보 없음',
    holiday: holiday || (item.operatesHoliday ? '운영' : '정보 없음')
  };
}

export function matchesFilter(item, filterId) {
  switch (filterId) {
    case 'free': return item.chargeType === '무료';
    case 'paid': return item.chargeType === '유료';
    case 'mixed': return item.chargeType === '혼합';
    case 'public': return item.isPublic;
    case 'disabled': return item.isDisabledZone;
    case 'holiday': return item.operatesHoliday;
    default: return true;
  }
}

function matchesQuery(item, query) {
  const q = str(query).toLowerCase();
  if (!q) return true;
  return [item.name, item.address, item.prkplceSe, item.prkplceType]
    .join(' ')
    .toLowerCase()
    .includes(q);
}

// 반경·필터·검색 적용 + Haversine 거리순 정렬.
// 좌표 없는 주차장은 지도에서 제외되지만 목록에는 남긴다(거리 미상, 맨 뒤).
export function queryParking(items, { center, radiusM = 1000, filter = 'all', query = '' } = {}) {
  const withDistance = [];
  const withoutCoords = [];
  for (const item of items) {
    if (!matchesFilter(item, filter) || !matchesQuery(item, query)) continue;
    if (!item.hasCoords || !center) {
      withoutCoords.push({ ...item, distance: null });
      continue;
    }
    const distance = haversineMeters(center.lat, center.lng, item.lat, item.lng);
    if (radiusM === null || radiusM === undefined || distance <= radiusM) {
      withDistance.push({ ...item, distance });
    }
  }
  withDistance.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name, 'ko'));
  withoutCoords.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return { nearby: withDistance, noCoords: withoutCoords };
}

export function directionsLinks(item) {
  const name = encodeURIComponent(item.name);
  const lat = item.lat;
  const lng = item.lng;
  return [
    {
      id: 'kakao',
      label: '카카오맵',
      href: `https://map.kakao.com/link/to/${name},${lat},${lng}`
    },
    {
      id: 'naver',
      label: '네이버지도',
      href: `https://map.naver.com/p/directions/-/${lng},${lat},${name}/-/${lng},${lat},${name}/-/transit`
    },
    {
      id: 'google',
      label: 'Google Maps',
      href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&destination_place_id=`
    }
  ];
}

export const DEFAULT_CENTER = { lat: 37.5665, lng: 126.978, label: '서울시청' };
