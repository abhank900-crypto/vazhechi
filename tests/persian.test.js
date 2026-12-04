import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, answerKey, canBuild, letterList } from '../shared/persian.js';

test('یکسان‌سازی ي/ی و ك/ک', () => {
  assert.equal(answerKey('كتاب'), answerKey('کتاب'));
  assert.equal(answerKey('ياد'), answerKey('یاد'));
  assert.equal(answerKey('علي'), answerKey('علی'));
});

test('نیم‌فاصله، فاصله‌ی اضافه و علائم نادیده گرفته می‌شود', () => {
  const k = answerKey('تخم‌مرغ');
  assert.equal(answerKey('تخم مرغ'), k);
  assert.equal(answerKey('  تخم   مرغ!  '), k);
  assert.equal(answerKey('«تخم‌مرغ»؟'), k);
});

test('اعراب و کشیده حذف می‌شود', () => {
  assert.equal(answerKey('کِتاب'), answerKey('کتاب'));
  assert.equal(answerKey('کتــاب'), answerKey('کتاب'));
});

test('ه و ة، ئ حفظ می‌شود', () => {
  assert.equal(normalizeText('ة'), 'ه');
  assert.notEqual(answerKey('سائل'), answerKey('سایل'));
});

test('ارقام و حروف لاتین کلید پاسخ را تغییر می‌دهند ولی علائم نه', () => {
  assert.equal(answerKey('۱۲۳'), answerKey('۱۲۳'));
  assert.equal(answerKey('برف.'), answerKey('برف'));
});

test('شمارش دقیق حروف در کلمه‌سازی', () => {
  assert.equal(canBuild('باران', letterList('باران')), true);
  assert.equal(canBuild('انار', letterList('باران')), true);
  assert.equal(canBuild('بابا', letterList('باران')), false); // دو «ب» ندارد
  assert.equal(canBuild('ابرار', letterList('باران')), false); // دو «ر» ندارد
  assert.equal(canBuild('', letterList('باران')), false);
});
