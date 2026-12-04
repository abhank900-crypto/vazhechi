import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

test('ربات بازیکن: هر ۱۰۰۰ مرحله را از طریق API به‌ترتیب حل می‌کند و جایزه‌ی سرزمین را می‌گیرد', async () => {
  const t = await startTestServer({ ANSWER_RATE_PER_MIN: '100000', GLOBAL_RATE_PER_MIN: '100000' });
  const token = await t.login('bot');
  let expectedCoins = 0;
  for (let id = 1; id <= 1000; id++) {
    const stage = t.app.store.get(id);
    const open = await t.call('GET', `/api/stages/${id}`, { token });
    assert.equal(open.status, 200, `باز کردن مرحله ${id}`);
    if (stage.timeLimit) assert.equal((await t.call('POST', `/api/stages/${id}/start`, { token })).status, 200);
    let last;
    for (const [pi, part] of stage.parts.entries()) {
      if (part.type === 'letters') for (const w of part.targets) last = await t.call('POST', `/api/stages/${id}/answer`, { token, body: { part: pi, word: w } });
      if (part.type === 'crossword') for (const [ei, e] of part.entries.entries()) last = await t.call('POST', `/api/stages/${id}/answer`, { token, body: { part: pi, entry: ei, word: e.answer } });
      if (part.type === 'riddle') last = await t.call('POST', `/api/stages/${id}/answer`, { token, body: { part: pi, word: part.answers.at(-1) } }); // آخرین پاسخ جایگزین هم معتبر است
      assert.ok(['target', 'correct'].includes(last.result), `مرحله ${id} بخش ${pi + 1}: ${last.result}`);
    }
    assert.equal(last.stage.done, true, `مرحله ${id} کامل نشد`);
    assert.equal(last.reward.firstTime, true);
    expectedCoins += last.reward.coins;
  }
  // پاداش مراحل + جایزه‌ی سرزمین
  const me = await t.call('GET', '/api/me', { token });
  const bonus = t.app.db.prepare("SELECT COALESCE(SUM(delta),0) AS n FROM ledger WHERE user_id='dev_bot' AND kind='bonus_word'").get().n;
  assert.equal(me.user.coins, expectedCoins + bonus, 'سکه‌ها با مجموع پاداش‌ها برابر است');
  assert.equal(me.stats.completed, 1000);
  for (const land of [1, 2, 3, 4, 5, 6, 7]) {
    const claim = await t.call('POST', `/api/lands/${land}/claim`, { token });
    assert.equal(claim.amount, [0, 300, 400, 500, 600, 700, 800, 1000][land], `جایزه‌ی سرزمین ${land}`);
  }
  assert.equal(me.achievements.find((a) => a.key === 'stages_50').unlockedAt != null, true);
  // دفتر کل با موجودی می‌خواند
  const sum = t.app.db.prepare("SELECT SUM(delta) AS n FROM ledger WHERE user_id='dev_bot'").get().n;
  assert.equal(sum, t.app.db.prepare("SELECT coins FROM users WHERE id='dev_bot'").get().coins);
  await t.close();
});
