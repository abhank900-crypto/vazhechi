// خطای HTTP با کد ماشینی و پیام فارسی برای کاربر.
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export const bad = (code, msg) => new HttpError(400, code, msg);
export const unauthorized = (msg = 'ابتدا وارد شوید.') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'دسترسی ندارید.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'پیدا نشد.') => new HttpError(404, 'not_found', msg);
export const conflict = (code, msg) => new HttpError(409, code, msg);
export const tooMany = (msg = 'درخواست‌ها بیش از حد است؛ کمی صبر کنید.') => new HttpError(429, 'rate_limited', msg);

export class InsufficientFunds extends HttpError {
  constructor(need, have) {
    super(402, 'insufficient_coins', `سکه‌ی کافی نیست (نیاز: ${need}، موجودی: ${have}).`);
    this.need = need;
    this.have = have;
  }
}
