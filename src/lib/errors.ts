/** Errors that are safe to show to users. Anything else becomes a generic 500 (SRS 21.6). */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const unauthorized = () => new AppError("UNAUTHORIZED", "กรุณาเข้าสู่ระบบ", 401);
export const forbidden = (what = "ทำรายการนี้") =>
  new AppError("FORBIDDEN", `คุณไม่มีสิทธิ์${what}`, 403);
export const notFound = (what: string) => new AppError("NOT_FOUND", `ไม่พบ${what}`, 404);
export const conflict = (code: string, message: string, details?: unknown) =>
  new AppError(code, message, 409, details);
export const invalid = (message: string, details?: unknown) =>
  new AppError("VALIDATION_ERROR", message, 400, details);
