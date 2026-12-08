import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  port: num(process.env.PORT, 8080),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(here, '../../../data'),
  webDist: process.env.WEB_DIST_DIR
    ? path.resolve(process.env.WEB_DIST_DIR)
    : path.resolve(here, '../../web/dist'),
  corsOrigin: process.env.CORS_ORIGIN ?? '',
  /** 房间没有在线成员后保留多久（毫秒） */
  roomTtlMs: num(process.env.ROOM_TTL_MS, 30 * 60 * 1000),
  /** 主持人掉线多久后自动转让（毫秒） */
  hostTransferMs: num(process.env.HOST_TRANSFER_MS, 120 * 1000),
};
