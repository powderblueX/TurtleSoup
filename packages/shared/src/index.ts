import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* 常量与校验                                                          */
/* ------------------------------------------------------------------ */

export const NICKNAME_MAX = 16;
export const QUESTION_MAX = 200;
export const GUESS_MAX = 300;
export const SOUP_TITLE_MAX = 40;
export const SOUP_SURFACE_MAX = 600;
export const SOUP_BASE_MAX = 2000;
export const MAX_MEMBERS = 20;

export const nicknameSchema = z
  .string()
  .trim()
  .min(1, '昵称不能为空')
  .max(NICKNAME_MAX, `昵称最多 ${NICKNAME_MAX} 个字符`);

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, '房间码是 6 位字母或数字');

export const createRoomSchema = z.object({ nickname: nicknameSchema });
export const joinRoomSchema = z.object({
  code: roomCodeSchema,
  nickname: nicknameSchema,
});
export const resumeSchema = z.object({
  code: roomCodeSchema,
  token: z.string().min(10, '会话令牌无效'),
});

export const askSchema = z.object({
  text: z.string().trim().min(2, '问题至少 2 个字').max(QUESTION_MAX, `问题最多 ${QUESTION_MAX} 个字符`),
});
export const guessSchema = z.object({
  text: z.string().trim().min(1, '猜测不能为空').max(GUESS_MAX, `猜测最多 ${GUESS_MAX} 个字符`),
});
export const answerSchema = z.object({
  questionId: z.string().min(1),
  answer: z.enum(['yes', 'no', 'irrelevant']),
});
export const judgeSchema = z.object({
  guessId: z.string().min(1),
  verdict: z.enum(['correct', 'close', 'wrong']),
});
export const pickSoupSchema = z.object({ soupId: z.string().min(1) });
export const previewSoupSchema = z.object({ soupId: z.string().min(1) });
export const customSoupSchema = z.object({
  title: z.string().trim().min(1, '请填写标题').max(SOUP_TITLE_MAX, `标题最多 ${SOUP_TITLE_MAX} 个字符`),
  surface: z.string().trim().min(5, '汤面至少 5 个字').max(SOUP_SURFACE_MAX, `汤面最多 ${SOUP_SURFACE_MAX} 个字符`),
  base: z.string().trim().min(5, '汤底至少 5 个字').max(SOUP_BASE_MAX, `汤底最多 ${SOUP_BASE_MAX} 个字符`),
});
export const pickCustomSoupSchema = z.object({ custom: customSoupSchema });
export const restartSchema = z.object({ keepSoup: z.boolean().optional() });
export const setRoleSchema = z.object({
  playerId: z.string().min(1),
  role: z.enum(['player', 'spectator']),
});
export const transferHostSchema = z.object({ playerId: z.string().min(1) });

/* ------------------------------------------------------------------ */
/* 领域类型                                                            */
/* ------------------------------------------------------------------ */

export type Role = 'host' | 'player' | 'spectator';
export type GamePhase = 'waiting' | 'picking' | 'playing' | 'revealed';
export type Answer = 'yes' | 'no' | 'irrelevant';
export type GuessVerdict = 'correct' | 'close' | 'wrong';

export interface SessionInfo {
  code: string;
  token: string;
  playerId: string;
}

export interface PublicPlayer {
  id: string;
  nickname: string;
  role: Role;
  online: boolean;
  joinedAt: number;
}

export interface SoupListItem {
  id: string;
  title: string;
  difficulty: number;
  builtin: boolean;
}

export interface SoupView {
  id: string;
  title: string;
  surface: string;
  difficulty: number;
  /** 仅主持人、以及揭底后所有人可见 */
  base?: string;
}

export interface SoupPreview {
  id: string;
  title: string;
  surface: string;
  base: string;
  difficulty: number;
}

export interface QuestionView {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  answer: Answer | null;
  createdAt: number;
}

export interface GuessView {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  verdict: GuessVerdict | null;
  createdAt: number;
}

export interface RoomSnapshot {
  code: string;
  phase: GamePhase;
  hostId: string | null;
  me: { id: string; nickname: string; role: Role };
  players: PublicPlayer[];
  soup: SoupView | null;
  questions: QuestionView[];
  guesses: GuessView[];
  revealedBase: string | null;
  canAsk: boolean;
  startedAt: number | null;
  createdAt: number;
}

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string };

export type Ack<T = undefined> = (res: ActionResult<T>) => void;

/* ------------------------------------------------------------------ */
/* Socket 事件协议                                                     */
/* ------------------------------------------------------------------ */

export interface ClientToServerEvents {
  'room:create': (payload: { nickname: string }, ack: Ack<SessionInfo>) => void;
  'room:join': (payload: { code: string; nickname: string }, ack: Ack<SessionInfo>) => void;
  'session:resume': (payload: { code: string; token: string }, ack: Ack<{ code: string; playerId: string }>) => void;
  'room:leave': (ack: Ack) => void;
  'room:setRole': (payload: { playerId: string; role: 'player' | 'spectator' }, ack: Ack) => void;
  'room:transferHost': (payload: { playerId: string }, ack: Ack) => void;
  'soup:preview': (payload: { soupId: string }, ack: Ack<SoupPreview>) => void;
  'game:pickSoup': (payload: { soupId: string }, ack: Ack) => void;
  'game:pickCustomSoup': (
    payload: { custom: { title: string; surface: string; base: string } },
    ack: Ack
  ) => void;
  'game:start': (ack: Ack) => void;
  'question:ask': (payload: { text: string }, ack: Ack<{ id: string }>) => void;
  'question:answer': (payload: { questionId: string; answer: Answer }, ack: Ack) => void;
  'guess:submit': (payload: { text: string }, ack: Ack<{ id: string }>) => void;
  'guess:judge': (payload: { guessId: string; verdict: GuessVerdict }, ack: Ack) => void;
  'game:reveal': (ack: Ack) => void;
  'game:restart': (payload: { keepSoup?: boolean }, ack: Ack) => void;
}

export interface ServerToClientEvents {
  'room:state': (snapshot: RoomSnapshot) => void;
  'room:closed': (reason: string) => void;
  'notice': (message: string) => void;
}

export interface InterServerEvents {
  // 单实例部署，无跨进程事件
}

export interface SocketData {
  roomCode?: string;
  playerId?: string;
}

export interface Stats {
  soups: number;
  games: number;
  questions: number;
}
