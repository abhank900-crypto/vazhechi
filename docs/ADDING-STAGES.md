# افزودن مرحله
هر مرحله یک شیء JSON است (نمونه‌ها: `data/stages/stages-001-050.json`):
- `id` (۱ تا ۱۰۰۰)، `land` (سرزمین مطابق بازه‌ی `shared/lands.js`)، `kind` (letters/crossword/riddle/combo/special/boss)، `difficulty` (normal/combo/hard/boss)، `title`، اختیاری `timeLimit` (ثانیه).
- `parts[]`: `letters` {letters, targets, bonus, decoyIdx} · `crossword` {entries:[{answer, clue, dir, row, col}]} · `riddle` {question, answers[] (پاسخ‌های جایگزین)، hint}.
قوانین را اعتبارسنج اعمال می‌کند: هر کلمه‌ی هدف/اضافه باید با شمارش دقیق حروف ساخته شود، جدول باید متصل و بدون کلمه‌ی ناخواسته باشد، چیستان‌ها پاسخ تکراری نداشته باشند.
برای کلمه‌سازی، واژه‌ها باید در `tools/lexicon.mjs` باشند (فهرست گزینش‌شده‌ی دستی). `npm run validate` پیش از انتشار اجباری است.
هر ۲۵ مرحله یک بخش داستانی: متن را در `CHAPTERS` (`shared/lands.js`) بیفزایید.
