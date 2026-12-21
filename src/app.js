import {
  RADIUS_OPTIONS,
  TIME_OPTIONS,
  FILTERS,
  DEFAULT_CENTER,
  classifyChargeType,
  estimateFee,
  formatDistance,
  formatWon,
  formatTimeLabel,
  queryParking,
  operatingHoursText,
  directionsLinks
} from './parking.js';

const DATA_URL = 'data/parking_kr.json';

const state = {
  meta: null,
  items: [],
  center: { ...DEFAULT_CENTER },
  centerLabel: DEFAULT_CENTER.label,
  centerSource: 'default',
  radiusM: 1000,
  filter: 'all',
  minutes: 60,
  query: '',
  selectedId: null,
  sheetOpen: false
};

const $ = (id) => document.getElementById(id);
const els = {
  map: $('map'),
  list: $('list'),
  summary: $('sheet-summary'),
  centerInfo: $('sheet-center'),
  toggle: $('sheet-toggle'),
  sheet: $('sheet'),
  radiusChips: $('radius-chips'),
  filterChips: $('filter-chips'),
  timeChips: $('time-chips'),
  searchInput: $('search-input'),
  searchBtn: $('search-btn'),
  geoBtn: $('geo-btn'),
  status: $('status-msg'),
  sampleBanner: $('sample-banner'),
  footerDate: $('footer-date'),
  footerSource: $('footer-source'),
  infoBtn: $('info-btn'),
  footerInfoBtn: $('footer-info-btn'),
  modal: $('info-modal'),
  modalDate: $('modal-date'),
  modalSample: $('modal-sample'),
  modalClose: $('modal-close')
};

let map = null;
let markerLayer = null;
let radiusCircle = null;
let suppressMove = false;
let markers = new Map();

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setStatus(message) {
  els.status.textContent = message || '';
}

function chargeClass(type) {
  return type === '무료' ? 'free' : type === '혼합' ? 'mixed' : 'paid';
}

function searchLinks(item) {
  const q = encodeURIComponent(`${item.name} 주차장`);
  return [
    { id: 'kakao', label: '카카오맵', href: `https://map.kakao.com/?q=${q}` },
    { id: 'naver', label: '네이버지도', href: `https://map.naver.com/p/search/${q}` },
    { id: 'google', label: 'Google Maps', href: `https://www.google.com/maps/search/?api=1&query=${q}` }
  ];
}

function buildChips() {
  els.radiusChips.innerHTML =
    '<span class="chip-label">반경</span>' +
    RADIUS_OPTIONS.map(
      (r) => `<button type="button" class="chip" data-radius="${r}" aria-pressed="${r === state.radiusM}">${
        r < 1000 ? `${r}m` : `${r / 1000}km`
      }</button>`
    ).join('');

  els.filterChips.innerHTML = FILTERS.map((f) => {
    const dot = f.id === 'free' || f.id === 'paid' || f.id === 'mixed'
      ? `<span class="dot dot-${f.id}" aria-hidden="true"></span>`
      : '';
    return `<button type="button" class="chip" data-filter="${f.id}" aria-pressed="${f.id === state.filter}">${dot}${f.label}</button>`;
  }).join('');

  els.timeChips.innerHTML =
    '<span class="chip-label">예상 요금</span>' +
    TIME_OPTIONS.map(
      (m) => `<button type="button" class="chip" data-time="${m}" aria-pressed="${m === state.minutes}">${formatTimeLabel(m)}</button>`
    ).join('');
}

function updateChipStates() {
  document.querySelectorAll('[data-radius]').forEach((b) => {
    b.setAttribute('aria-pressed', String(Number(b.dataset.radius) === state.radiusM));
  });
  document.querySelectorAll('[data-filter]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.filter === state.filter));
  });
  document.querySelectorAll('[data-time]').forEach((b) => {
    b.setAttribute('aria-pressed', String(Number(b.dataset.time) === state.minutes));
  });
}

function initMap() {
  if (!window.L) {
    els.map.innerHTML = '<div class="empty"><strong>지도를 불러오지 못했습니다.</strong>목록과 예상 요금은 그대로 사용할 수 있습니다.</div>';
    return;
  }
  const L = window.L;
  map = L.map('map', { zoomControl: true, attributionControl: true }).setView([state.center.lat, state.center.lng], 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
  }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  radiusCircle = L.circle([state.center.lat, state.center.lng], {
    radius: state.radiusM,
    color: '#0f766e',
    weight: 1.5,
    fillColor: '#14b8a6',
    fillOpacity: 0.08,
    interactive: false
  }).addTo(map);
  map.on('moveend', () => {
    if (suppressMove) return;
    const c = map.getCenter();
    state.center = { lat: c.lat, lng: c.lng };
    state.centerLabel = '지도 중심';
    state.centerSource = 'map';
    render();
  });
}

function moveMapTo(lat, lng, zoom) {
  state.center = { lat, lng };
  if (!map) return;
  suppressMove = true;
  map.setView([lat, lng], zoom ?? map.getZoom(), { animate: false });
  suppressMove = false;
}

function markerIcon(item) {
  const cls = chargeClass(item.chargeType);
  const count = item.spaces ? `<div class="pin-count">${escapeHtml(item.spaces)}면</div>` : '';
  const selected = item.id === state.selectedId ? ' selected' : '';
  return window.L.divIcon({
    className: '',
    html: `<div class="marker-wrap${selected}"><div class="pin pin-${cls}"><span>P</span></div>${count}</div>`,
    iconSize: [44, 46],
    iconAnchor: [22, 42]
  });
}

function renderMarkers(nearby) {
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();
  markers = new Map();
  for (const item of nearby) {
    const marker = window.L.marker([item.lat, item.lng], { icon: markerIcon(item), title: item.name, keyboard: true });
    marker.on('click', () => selectItem(item.id, { pan: false, scroll: true }));
    marker.addTo(markerLayer);
    markers.set(item.id, marker);
  }
  if (radiusCircle) {
    radiusCircle.setLatLng([state.center.lat, state.center.lng]);
    radiusCircle.setRadius(state.radiusM);
  }
}

function feeHTML(item) {
  const est = estimateFee(item, state.minutes);
  const estCls = est.status === 'unknown' ? ' class="fee-unknown"' : '';
  const parts = [
    `<span>${formatTimeLabel(state.minutes)} 예상 <strong${estCls}>${escapeHtml(est.text)}</strong></span>`
  ];
  if (item.dayTicket !== null && item.dayTicket > 0) {
    parts.push(`<span>1일 ${escapeHtml(formatWon(item.dayTicket))}</span>`);
  }
  if (item.monthTicket !== null && item.monthTicket > 0) {
    parts.push(`<span>월 ${escapeHtml(formatWon(item.monthTicket))}</span>`);
  }
  return parts.join('');
}

function cardHTML(item) {
  const hours = operatingHoursText(item);
  const selected = item.id === state.selectedId ? ' selected' : '';
  const links = item.hasCoords ? directionsLinks(item) : searchLinks(item);
  const dist = item.hasCoords ? formatDistance(item.distance) : '좌표 없음';
  const meta = [];
  if (item.spaces) meta.push(`<span class="badge badge-sub">구획 ${escapeHtml(item.spaces)}면</span>`);
  if (item.prkplceSe) meta.push(`<span class="badge badge-sub">${escapeHtml(item.prkplceSe)}${item.prkplceType ? ` · ${escapeHtml(item.prkplceType)}` : ''}</span>`);
  if (item.isDisabledZone) meta.push('<span class="badge badge-sub">장애인구역</span>');
  if (item.operatesHoliday) meta.push('<span class="badge badge-sub">공휴일 운영</span>');
  if (!item.hasCoords) meta.push('<span class="badge badge-nocoord">지도 미표시</span>');

  const fee = item.chargeType === '무료'
    ? `<span>${formatTimeLabel(state.minutes)} 예상 <strong>무료</strong></span>`
    : feeHTML(item);
  const holidayText = item.holidayOpen || item.holidayClose
    ? hours.holiday
    : (item.operatesHoliday ? '운영' : '정보 없음');

  return `
    <article class="card charge-${escapeHtml(item.chargeType)}${selected}" data-id="${escapeHtml(item.id)}" tabindex="0">
      <div class="card-top">
        <span class="badge badge-${escapeHtml(item.chargeType)}">${escapeHtml(item.chargeType)}</span>
        <h3 class="card-title">${escapeHtml(item.name)}</h3>
        <span class="card-dist">${escapeHtml(dist)}</span>
      </div>
      <p class="card-addr">${escapeHtml(item.address || '주소 정보 없음')}</p>
      <div class="card-meta">${meta.join('')}</div>
      <p class="card-fee">${fee}</p>
      <p class="card-hours">평일 ${escapeHtml(hours.weekday)} · 토 ${escapeHtml(hours.sat)} · 공휴일 ${escapeHtml(holidayText)}</p>
      ${item.spcmnt ? `<p class="card-note">특기: ${escapeHtml(item.spcmnt)}</p>` : ''}
      <div class="card-actions">
        ${links.map((l) => `<a class="nav-link ${l.id}" href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} 길찾기</a>`).join('')}
      </div>
    </article>`;
}

function renderList(nearby, noCoords) {
  const total = nearby.length + noCoords.length;
  els.summary.innerHTML = `주변 ${nearby.length}곳<small>${noCoords.length ? ` · 좌표 없음 ${noCoords.length}곳` : ''}</small>`;
  els.centerInfo.textContent = `기준: ${state.centerLabel} (${state.center.lat.toFixed(4)}, ${state.center.lng.toFixed(4)}) · 반경 ${state.radiusM < 1000 ? `${state.radiusM}m` : `${state.radiusM / 1000}km`}`;

  if (!total) {
    els.list.innerHTML = `<div class="empty"><strong>조건에 맞는 주차장이 없습니다.</strong>반경을 넓히거나 필터를 바꿔 보세요. 구·동 이름으로 검색할 수도 있습니다.</div>`;
    return;
  }
  const noCoordNote = noCoords.length
    ? `<div class="empty">${nearby.length ? '아래 주차장은 좌표가 없어 지도에 표시되지 않습니다.' : '좌표가 있는 주차장이 없어 목록만 표시합니다.'}</div>`
    : '';
  els.list.innerHTML = nearby.map(cardHTML).join('') + noCoordNote + noCoords.map(cardHTML).join('');
}

function render() {
  const result = queryParking(state.items, {
    center: state.center,
    radiusM: state.radiusM,
    filter: state.filter,
    query: state.query
  });
  state.result = result;
  renderList(result.nearby, result.noCoords);
  renderMarkers(result.nearby);
}

function selectItem(id, { pan = true, scroll = false } = {}) {
  const item = state.items.find((it) => it.id === id);
  if (!item) return;
  state.selectedId = id;
  if (state.result) {
    renderList(state.result.nearby, state.result.noCoords);
    renderMarkers(state.result.nearby);
  }
  if (pan && item.hasCoords) {
    state.center = { lat: item.lat, lng: item.lng };
    state.centerLabel = item.name;
    state.centerSource = 'item';
    moveMapTo(item.lat, item.lng, Math.max(map?.getZoom() ?? 15, 16));
    render();
  }
  if (scroll) {
    const card = els.list.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function setSheet(open) {
  state.sheetOpen = open;
  els.sheet.classList.toggle('open', open);
  els.toggle.setAttribute('aria-expanded', String(open));
  els.toggle.textContent = open ? '목록 접기' : '목록 펼치기';
  setTimeout(() => map?.invalidateSize(), 240);
}

function recenterFromSearch() {
  const q = els.searchInput.value.trim();
  state.query = q;
  if (!q) {
    render();
    return;
  }
  const lower = q.toLowerCase();
  const first = state.items.find(
    (it) => it.hasCoords && `${it.name} ${it.address}`.toLowerCase().includes(lower)
  );
  if (first) {
    state.center = { lat: first.lat, lng: first.lng };
    state.centerLabel = `검색: ${q}`;
    state.centerSource = 'search';
    moveMapTo(first.lat, first.lng, 15);
    setStatus(`'${q}' 검색 결과 위치를 기준으로 조회합니다.`);
  } else {
    setStatus(`'${q}'에 해당하는 위치를 찾지 못했습니다. 지도를 움직여 기준 위치를 정하거나 다른 검색어를 입력하세요.`);
  }
  render();
}

function locateMe() {
  if (!navigator.geolocation) {
    state.centerLabel = `${DEFAULT_CENTER.label} (기본)`;
    state.centerSource = 'default';
    moveMapTo(DEFAULT_CENTER.lat, DEFAULT_CENTER.lng, 14);
    render();
    setStatus('이 브라우저는 위치 기능을 지원하지 않습니다. 구·동을 검색하거나 지도를 움직여 조회하세요.');
    return;
  }
  els.geoBtn.disabled = true;
  els.geoBtn.textContent = '위치 찾는 중…';
  const done = () => {
    els.geoBtn.disabled = false;
    els.geoBtn.textContent = '내 위치';
  };
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      done();
      const { latitude, longitude } = pos.coords;
      state.center = { lat: latitude, lng: longitude };
      state.centerLabel = '내 위치';
      state.centerSource = 'gps';
      moveMapTo(latitude, longitude, 16);
      setStatus('');
      render();
    },
    (err) => {
      done();
      if (state.centerSource === 'default') {
        state.centerLabel = `${DEFAULT_CENTER.label} (기본)`;
        moveMapTo(DEFAULT_CENTER.lat, DEFAULT_CENTER.lng, 14);
        render();
      }
      const reason = err?.code === 1 ? '위치 권한이 거부되었습니다.' : '위치를 확인할 수 없습니다.';
      setStatus(`${reason} ${state.centerLabel} 기준으로 조회합니다. 구·동을 검색하거나 지도를 움직여 기준 위치를 바꿀 수 있습니다.`);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

function openInfo() {
  if (typeof els.modal.showModal === 'function') els.modal.showModal();
  else els.modal.setAttribute('open', '');
}

function closeInfo() {
  if (typeof els.modal.close === 'function') els.modal.close();
  else els.modal.removeAttribute('open');
}

function bindEvents() {
  els.radiusChips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-radius]');
    if (!btn) return;
    state.radiusM = Number(btn.dataset.radius);
    updateChipStates();
    render();
  });
  els.filterChips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    state.filter = btn.dataset.filter;
    updateChipStates();
    render();
  });
  els.timeChips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-time]');
    if (!btn) return;
    state.minutes = Number(btn.dataset.time);
    updateChipStates();
    render();
  });
  els.searchBtn.addEventListener('click', recenterFromSearch);
  els.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      recenterFromSearch();
    }
  });
  let searchTimer = null;
  els.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = els.searchInput.value.trim();
      render();
    }, 150);
  });
  els.geoBtn.addEventListener('click', locateMe);
  els.toggle.addEventListener('click', () => setSheet(!state.sheetOpen));
  els.infoBtn.addEventListener('click', openInfo);
  els.footerInfoBtn.addEventListener('click', openInfo);
  els.modalClose.addEventListener('click', closeInfo);
  els.modal.addEventListener('click', (e) => {
    if (e.target === els.modal) closeInfo();
  });
  els.list.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const card = e.target.closest('.card');
    if (card) selectItem(card.dataset.id);
  });
  els.list.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.closest('a')) return;
    const card = e.target.closest('.card');
    if (card) {
      e.preventDefault();
      selectItem(card.dataset.id);
    }
  });
}

function applyMeta(meta) {
  state.meta = meta;
  const date = meta?.referenceDate || '기준일 미표기';
  const sample = Boolean(meta?.isSample);
  els.footerDate.textContent = `데이터 기준일 ${date}${sample ? ' (샘플)' : ''}`;
  els.modalDate.textContent = `${date}${sample ? ' (샘플 데이터)' : ''}`;
  if (sample) {
    els.sampleBanner.hidden = false;
    els.modalSample.hidden = false;
    els.modalSample.textContent = '이 화면은 개발·테스트용 샘플 데이터를 표시합니다. 실제 주차장 정보가 아닙니다.';
  } else {
    els.sampleBanner.hidden = true;
    els.modalSample.hidden = true;
  }
}

async function load() {
  buildChips();
  bindEvents();
  initMap();
  try {
    const res = await fetch(DATA_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.items = (data.items || []).map((it) => {
      const chargeType = classifyChargeType(it.chargeRaw || it.chargeType);
      return { ...it, chargeType, hasCoords: Boolean(it.hasCoords && Number.isFinite(it.lat) && Number.isFinite(it.lng)) };
    });
    applyMeta(data.meta || {});
    els.footerSource.textContent = data.meta?.isSample
      ? '샘플 데이터 (실제 공공데이터 아님)'
      : '공공데이터포털 전국주차장정보표준데이터';
    els.searchInput.disabled = false;
    render();
    document.documentElement.dataset.ready = 'true';
  } catch (err) {
    els.summary.textContent = '데이터를 불러오지 못했습니다';
    els.list.innerHTML = `<div class="empty"><strong>주차장 데이터를 불러오지 못했습니다.</strong>잠시 후 다시 시도해 주세요. (${escapeHtml(err.message)})</div>`;
    setStatus('데이터 파일(data/parking_kr.json)을 확인하세요.');
  }
}

load();
