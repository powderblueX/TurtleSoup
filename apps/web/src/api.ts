import type {
  ActionResult,
  Answer,
  GuessVerdict,
  SessionInfo,
  SoupPreview,
} from '@turtlesoup/shared';
import { socket } from './socket';

function withAck<T = undefined>(
  send: (cb: (res: ActionResult<T>) => void) => void,
  timeoutMs = 8000
): Promise<ActionResult<T>> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: '服务器没有响应，请检查网络后重试' });
    }, timeoutMs);
    send((res) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(res);
    });
  });
}

export const api = {
  createRoom: (nickname: string) =>
    withAck<SessionInfo>((cb) => socket.emit('room:create', { nickname }, cb)),
  joinRoom: (code: string, nickname: string) =>
    withAck<SessionInfo>((cb) => socket.emit('room:join', { code, nickname }, cb)),
  resume: (code: string, token: string) =>
    withAck<{ code: string; playerId: string }>((cb) =>
      socket.emit('session:resume', { code, token }, cb)
    ),
  leave: () => withAck((cb) => socket.emit('room:leave', cb)),
  previewSoup: (soupId: string) =>
    withAck<SoupPreview>((cb) => socket.emit('soup:preview', { soupId }, cb)),
  pickSoup: (soupId: string) =>
    withAck((cb) => socket.emit('game:pickSoup', { soupId }, cb)),
  pickCustomSoup: (custom: { title: string; surface: string; base: string }) =>
    withAck((cb) => socket.emit('game:pickCustomSoup', { custom }, cb)),
  startGame: () => withAck((cb) => socket.emit('game:start', cb)),
  ask: (text: string) => withAck<{ id: string }>((cb) => socket.emit('question:ask', { text }, cb)),
  answer: (questionId: string, answer: Answer) =>
    withAck((cb) => socket.emit('question:answer', { questionId, answer }, cb)),
  guess: (text: string) =>
    withAck<{ id: string }>((cb) => socket.emit('guess:submit', { text }, cb)),
  judge: (guessId: string, verdict: GuessVerdict) =>
    withAck((cb) => socket.emit('guess:judge', { guessId, verdict }, cb)),
  reveal: () => withAck((cb) => socket.emit('game:reveal', cb)),
  restart: (keepSoup: boolean) =>
    withAck((cb) => socket.emit('game:restart', { keepSoup }, cb)),
  transferHost: (playerId: string) =>
    withAck((cb) => socket.emit('room:transferHost', { playerId }, cb)),
  setRole: (playerId: string, role: 'player' | 'spectator') =>
    withAck((cb) => socket.emit('room:setRole', { playerId, role }, cb)),
};
