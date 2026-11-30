import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryMetrics, totalDelivery, budgetSummary, safeCreativeUrl, deliveryState } from './analytics.mjs';

test('14. alias d’actions sans double compte, CTR pondéré, hook/body, objectifs mélangés', () => {
  const m = deliveryMetrics({ spend: '100', impressions: '10000', inline_link_clicks: '200', reach: '5000', actions: [{ action_type: 'offsite_conversion.fb_pixel_purchase', value: '4' }, { action_type: 'omni_purchase', value: '4' }, { action_type: 'purchase', value: '4' }, { action_type: 'video_view', value: '2500' }], video_15_sec_watched_actions: [{ value: '500' }], video_p25_watched_actions: [{ value: '750' }], video_play_actions: [{ value: '6000' }] });
  assert.equal(m.results, 4); assert.equal(m.ctr, 2); assert.equal(m.cpc, 0.5); assert.equal(m.cpm, 10); assert.equal(m.frequency, 2);
  assert.equal(m.hookRate, 25); assert.equal(m.bodyRate, 20); assert.equal(m.bodyRate25, 30);
  const t = totalDelivery([{ metrics: { ...m } }, { metrics: { ...deliveryMetrics({ spend: 10, impressions: 90000, inline_link_clicks: 100 }) } }]);
  assert.ok(Math.abs(t.ctr - 300 / 100000 * 100) < 1e-12, 'CTR recalculé, pas moyenné');
  const mixed = deliveryMetrics({ results: [{ indicator: 'actions:lead', values: [{ value: 2 }] }, { indicator: 'actions:offsite_conversion.fb_pixel_purchase', values: [{ value: 1 }] }] });
  assert.equal(mixed.mixedResults, true); assert.equal(mixed.results, null);
  assert.equal(deliveryMetrics({}).ctr, null);
});
test('13. budgets CBO/ABO sans double compte, programmés et terminés exclus', () => {
  const now = new Date('2026-03-10T12:00:00Z');
  const c = [{ id: '1', shopId: 's', status: 'ACTIVE', dailyBudget: 50 }, { id: '2', shopId: 's', status: 'ACTIVE' }, { id: '3', shopId: 's', status: 'ACTIVE', startTime: '2026-03-12T00:00:00Z', dailyBudget: 99 }, { id: '4', shopId: 's', status: 'ACTIVE', dailyBudget: 40, endTime: '2026-03-01T00:00:00Z' }, { id: '5', shopId: 'other', status: 'ACTIVE' }];
  const a = [{ id: 'a', campaignId: '1', shopId: 's', status: 'ACTIVE', dailyBudget: 20 }, { id: 'b', campaignId: '2', shopId: 's', status: 'ACTIVE', dailyBudget: 15 }, { id: 'c', campaignId: '2', shopId: 's', status: 'ACTIVE' }, { id: 'd', campaignId: '2', shopId: 's', status: 'PAUSED', dailyBudget: 999 }, { id: 'e', campaignId: '5', shopId: 's', status: 'ACTIVE', dailyBudget: 7 }];
  const b = budgetSummary(c, a, now);
  assert.equal(b.daily, 65); assert.equal(b.unknown, 2, 'ensemble sans budget + collision d’ID entre shops');
  assert.equal(deliveryState(c[2], now), 'SCHEDULED'); assert.equal(deliveryState(c[3], now), 'FINISHED');
});
test('14. aperçu HTTPS autorisé / refusé', () => {
  assert.ok(safeCreativeUrl('https://scontent.xx.fbcdn.net/v/t.jpg'));
  assert.equal(safeCreativeUrl('http://scontent.fbcdn.net/a.jpg'), null);
  assert.equal(safeCreativeUrl('https://fbcdn.net.evil.com/a.jpg'), null);
  assert.equal(safeCreativeUrl('javascript:alert(1)'), null);
});
