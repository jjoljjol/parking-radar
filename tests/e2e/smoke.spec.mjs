import { test, expect } from '@playwright/test';

test.describe('주차레이더 모바일 390px 스모크', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
  });

  test('첫 화면: 브랜드·샘플 고지·기준일·지도·목록', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await expect(page).toHaveTitle(/주차레이더/);
    await expect(page.locator('.brand-series')).toHaveText('AIorSI Radar');
    await expect(page.locator('#sample-banner')).toBeVisible();
    await expect(page.locator('#sample-banner')).toContainText('샘플 데이터');
    await expect(page.locator('#footer-date')).toContainText('2026-11-30');
    await expect(page.locator('.app-footer')).toContainText('실제 운영시간·만차 여부와 다를 수 있습니다');
    await expect(page.locator('#sheet-summary')).toContainText('주변');
    await expect(page.locator('#list .card').first()).toBeVisible();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();

    // 가로 스크롤(오버플로) 없음
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test('내 위치·반경·필터·예상 요금 계산기', async ({ page }) => {
    await page.getByRole('button', { name: '내 위치' }).click();
    await expect(page.locator('#sheet-center')).toContainText('내 위치');

    // 반경 1km 기본 → 2km
    const before = await page.locator('#list .card').count();
    await page.getByRole('button', { name: '2km' }).click();
    const after = await page.locator('#list .card').count();
    expect(after).toBeGreaterThanOrEqual(before);

    // 예상 요금 2시간: 샘플 종로3가(30분 1500원 + 10분 500원) → 6,000원
    await page.getByRole('button', { name: '2시간' }).click();
    const card = page.locator('#list .card', { hasText: '샘플 종로3가 공영주차장' });
    await expect(card).toContainText('2시간 예상');
    await expect(card).toContainText('6,000원');
    await expect(card).toContainText('1일 15,000원');

    // 요금 미표기 카드 (명동: basicCharge 누락)
    const unknownCard = page.locator('#list .card', { hasText: '샘플 명동 주차장' });
    await expect(unknownCard).toContainText('요금 미표기');

    // 무료 필터
    await page.getByRole('button', { name: '무료', exact: true }).click();
    await expect(page.locator('#list .card').first()).toBeVisible();
    const badges = await page.locator('#list .card .card-top .badge').allTextContents();
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.every((b) => b.trim() === '무료')).toBe(true);

    // 공휴일운영 필터
    await page.getByRole('button', { name: '공휴일운영' }).click();
    const holidayCards = page.locator('#list .card');
    await expect(holidayCards.first()).toBeVisible();
    expect(await holidayCards.count()).toBeGreaterThan(0);

    // 전체로 복귀, 30분 선택
    await page.getByRole('button', { name: '전체', exact: true }).click();
    await page.getByRole('button', { name: '30분' }).click();
    await expect(page.locator('#list .card', { hasText: '샘플 종로3가 공영주차장' })).toContainText('1,500원');
  });

  test('목록/시트 토글·카드 선택·외부 길찾기 링크', async ({ page }) => {
    const toggle = page.locator('#sheet-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(page.locator('#sheet')).toHaveClass(/open/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(page.locator('#sheet')).not.toHaveClass(/open/);

    // 카드에 카카오/네이버/구글 링크
    const card = page.locator('#list .card').first();
    await expect(card.locator('a.nav-link.kakao')).toHaveAttribute('href', /map\.kakao\.com/);
    await expect(card.locator('a.nav-link.naver')).toHaveAttribute('href', /map\.naver\.com/);
    await expect(card.locator('a.nav-link.google')).toHaveAttribute('href', /google\.com\/maps/);

    // 카드 클릭 → 선택 표시
    await card.locator('.card-title').click();
    await expect(page.locator('#list .card.selected')).toHaveCount(1);

    // 핀 클릭 → 카드 선택 유지
    const pin = page.locator('.leaflet-marker-icon').first();
    await pin.click({ force: true });
    await expect(page.locator('#list .card.selected')).toHaveCount(1);
  });

  test('좌표 없는 주차장은 목록에 남고 지도 핀에서는 제외', async ({ page }) => {
    await page.locator('#search-input').fill('성북');
    await page.getByRole('button', { name: '검색', exact: true }).click();
    const card = page.locator('#list .card', { hasText: '샘플 성북 주차장' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('좌표 없음');
    await expect(card).toContainText('지도 미표시');
    // 해당 항목은 좌표가 없어 지도 핀으로 그려지지 않는다
    const pinTitles = await page.locator('.leaflet-marker-icon').evaluateAll((els) => els.map((e) => e.getAttribute('title')));
    expect(pinTitles).not.toContain('샘플 성북 주차장');
  });

  test('위치 권한 거부 시 폴백 안내와 구/동 검색', async ({ page, context }) => {
    await context.clearPermissions();
    // 권한 거부 시뮬레이션
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_ok, err) => err({ code: 1, message: 'denied' });
    });
    await page.reload();
    await page.waitForSelector('html[data-ready="true"]');
    await page.getByRole('button', { name: '내 위치' }).click();
    await expect(page.locator('#status-msg')).toContainText('위치 권한이 거부되었습니다');
    await expect(page.locator('#sheet-center')).toContainText('서울시청');

    await page.locator('#search-input').fill('강남');
    await page.getByRole('button', { name: '검색', exact: true }).click();
    await expect(page.locator('#sheet-center')).toContainText('검색: 강남');
    await expect(page.locator('#list .card', { hasText: '샘플 강남역 공영주차장' })).toBeVisible();
  });

  test('안내 모달: 기준일·출처·한계 고지', async ({ page }) => {
    await page.locator('#info-btn').click();
    const modal = page.locator('#info-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('데이터 기준일');
    await expect(modal).toContainText('2026-11-30');
    await expect(modal).toContainText('전국주차장정보표준데이터');
    await expect(modal).toContainText('저작자표시');
    await expect(modal).toContainText('실제 운영시간·요금·만차 여부와 다를 수 있으므로');
    await page.locator('#modal-close').click();
    await expect(modal).not.toBeVisible();
  });
});
