import { randomBytes, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type {
  Ack,
  ActionResult,
  Answer,
  ClientToServerEvents,
  GamePhase,
  GuessVerdict,
  InterServerEvents,
  PublicPlayer,
  QuestionView,
  GuessView,
  Role,
  RoomSnapshot,
  ServerToClientEvents,
  SocketData,
  SoupPreview,
  SoupView,
} from '@turtlesoup/shared';
import {
  answerSchema,
  askSchema,
  createRoomSchema,
  guessSchema,
  joinRoomSchema,
  judgeSchema,
  pickCustomSoupSchema,
  pickSoupSchema,
  previewSoupSchema,
  resumeSchema,
  restartSchema,
  setRoleSchema,
  transferHostSchema,
} from '@turtlesoup/shared';
import { config } from './config.js';
import * as store from './db.js';

export type IO = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type IOSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

interface Member {
  id: string;
  token: string;
  nickname: string;
  role: Role;
  socketId: string | null;
  online: boolean;
  joinedAt: number;
  questionTimes: number[];
  guessTimes: number[];
}

interface SoupFull {
  id: string;
  title: string;
  surface: string;
  base: string;
  difficulty: number;
}

interface QuestionRec {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  answer: Answer | null;
  createdAt: number;
}

interface GuessRec {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  verdict: GuessVerdict | null;
  createdAt: number;
}

interface Room {
  code: string;
  createdAt: number;
  lastActive: number;
  phase: GamePhase;
  members: Map<string, Member>;
  soup: SoupFull | null;
  questions: QuestionRec[];
  guesses: GuessRec[];
  revealedBase: string | null;
  gameId: string | null;
  startedAt: number | null;
  hostTimer: NodeJS.Timeout | null;
  cleanupTimer: NodeJS.Timeout | null;
}

const rooms = new Map<string, Room>();
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function ok<T = undefined>(data?: T): ActionResult<T> {
  return { ok: true, data };
}

function fail<T = undefined>(error: string): ActionResult<T> {
  return { ok: false, error };
}

function makeRoomCode(): string {
  for (;;) {
    let code = '';
    const bytes = randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
}

function makeToken(): string {
  return randomBytes(24).toString('base64url');
}

function findHost(room: Room): Member | undefined {
  for (const member of room.members.values()) {
    if (member.role === 'host') return member;
  }
  return undefined;
}

function findMemberByToken(room: Room, token: string): Member | undefined {
  for (const member of room.members.values()) {
    if (member.token === token) return member;
  }
  return undefined;
}

function getContext(socket: IOSocket): { room: Room; member: Member } | null {
  const code = socket.data.roomCode;
  const playerId = socket.data.playerId;
  if (!code || !playerId) return null;
  const room = rooms.get(code);
  if (!room) return null;
  const member = room.members.get(playerId);
  if (!member) return null;
  return { room, member };
}

function attach(socket: IOSocket, room: Room, member: Member): void {
  socket.data.roomCode = room.code;
  socket.data.playerId = member.id;
  void socket.join(room.code);
  member.socketId = socket.id;
  member.online = true;
  room.lastActive = Date.now();
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
}

function destroyRoom(room: Room): void {
  if (room.hostTimer) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
  }
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  rooms.delete(room.code);
}

function scheduleCleanup(io: IO, room: Room): void {
  const anyOnline = [...room.members.values()].some((m) => m.online);
  if (anyOnline) {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    return;
  }
  if (room.cleanupTimer) return;
  room.cleanupTimer = setTimeout(() => {
    room.cleanupTimer = null;
    const stillOnline = [...room.members.values()].some((m) => m.online);
    if (!stillOnline) destroyRoom(room);
  }, config.roomTtlMs);
  room.cleanupTimer.unref?.();
}

function snapshot(room: Room, me: Member): RoomSnapshot {
  const host = findHost(room);
  const isHost = me.role === 'host';

  let soup: SoupView | null = null;
  if (room.soup && (isHost || room.phase === 'playing' || room.phase === 'revealed')) {
    soup = {
      id: room.soup.id,
      title: room.soup.title,
      surface: room.soup.surface,
      difficulty: room.soup.difficulty,
      ...(isHost || room.phase === 'revealed' ? { base: room.soup.base } : {}),
    };
  }

  const players: PublicPlayer[] = [...room.members.values()].map((m) => ({
    id: m.id,
    nickname: m.nickname,
    role: m.role,
    online: m.online,
    joinedAt: m.joinedAt,
  }));

  const questions: QuestionView[] = room.questions.map((q) => ({
    id: q.id,
    playerId: q.playerId,
    nickname: q.nickname,
    text: q.text,
    answer: q.answer,
    createdAt: q.createdAt,
  }));

  const guesses: GuessView[] = room.guesses.map((g) => ({
    id: g.id,
    playerId: g.playerId,
    nickname: g.nickname,
    text: g.text,
    verdict: g.verdict,
    createdAt: g.createdAt,
  }));

  return {
    code: room.code,
    phase: room.phase,
    hostId: host?.id ?? null,
    me: { id: me.id, nickname: me.nickname, role: me.role },
    players,
    soup,
    questions,
    guesses,
    revealedBase: room.phase === 'revealed' ? room.revealedBase : null,
    canAsk: room.phase === 'playing' && me.role === 'player',
    startedAt: room.startedAt,
    createdAt: room.createdAt,
  };
}

function broadcast(io: IO, room: Room): void {
  for (const member of room.members.values()) {
    if (!member.online || !member.socketId) continue;
    io.to(member.socketId).emit('room:state', snapshot(room, member));
  }
}

function requireHost(
  socket: IOSocket,
  ack: Ack<any>,
  phases?: GamePhase[]
): { room: Room; member: Member } | null {
  const ctx = getContext(socket);
  if (!ctx) {
    ack(fail('你不在房间中'));
    return null;
  }
  if (ctx.member.role !== 'host') {
    ack(fail('只有主持人可以进行这个操作'));
    return null;
  }
  if (phases && !phases.includes(ctx.room.phase)) {
    ack(fail('当前阶段不能进行这个操作'));
    return null;
  }
  return ctx;
}

function revealRoom(io: IO, room: Room): void {
  room.phase = 'revealed';
  room.revealedBase = room.soup?.base ?? null;
  if (room.gameId) {
    store.finishGame(room.gameId, true);
    room.gameId = null;
  }
  broadcast(io, room);
}

function removeMember(io: IO, socket: IOSocket, room: Room, member: Member): void {
  if (member.socketId === socket.id) member.socketId = null;
  room.members.delete(member.id);
  void socket.leave(room.code);
  if (socket.data.roomCode === room.code && socket.data.playerId === member.id) {
    delete socket.data.roomCode;
    delete socket.data.playerId;
  }

  if (member.role === 'host') {
    const next =
      [...room.members.values()].find((m) => m.online) ?? [...room.members.values()][0];
    if (next) {
      next.role = 'host';
      io.to(room.code).emit('notice', `${next.nickname} 成为新的主持人`);
    }
  }

  if (room.members.size === 0) {
    destroyRoom(room);
    return;
  }
  broadcast(io, room);
  scheduleCleanup(io, room);
}

function hasPendingQuestion(room: Room, memberId: string): boolean {
  return room.questions.some((q) => q.playerId === memberId && q.answer === null);
}

function hasPendingGuess(room: Room, memberId: string): boolean {
  return room.guesses.some((g) => g.playerId === memberId && g.verdict === null);
}

function underRate(times: number[], limit: number, windowMs: number): boolean {
  const now = Date.now();
  for (let i = times.length - 1; i >= 0; i--) {
    if (now - times[i]! > windowMs) times.splice(i, 1);
  }
  if (times.length >= limit) return false;
  times.push(now);
  return true;
}

export function registerRoomHandlers(io: IO): void {
  io.on('connection', (socket) => {
    socket.on('room:create', (payload, ack) => {
      const parsed = createRoomSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const current = getContext(socket);
      if (current) removeMember(io, socket, current.room, current.member);

      const code = makeRoomCode();
      const member: Member = {
        id: randomUUID(),
        token: makeToken(),
        nickname: parsed.data.nickname,
        role: 'host',
        socketId: null,
        online: false,
        joinedAt: Date.now(),
        questionTimes: [],
        guessTimes: [],
      };
      const room: Room = {
        code,
        createdAt: Date.now(),
        lastActive: Date.now(),
        phase: 'waiting',
        members: new Map([[member.id, member]]),
        soup: null,
        questions: [],
        guesses: [],
        revealedBase: null,
        gameId: null,
        startedAt: null,
        hostTimer: null,
        cleanupTimer: null,
      };
      rooms.set(code, room);
      attach(socket, room, member);
      broadcast(io, room);
      ack(ok({ code, token: member.token, playerId: member.id }));
    });

    socket.on('room:join', (payload, ack) => {
      const parsed = joinRoomSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const room = rooms.get(parsed.data.code);
      if (!room) {
        ack(fail('房间不存在或已关闭，请检查房间码'));
        return;
      }
      if (room.members.size >= 20) {
        ack(fail('房间人数已满'));
        return;
      }
      const nickname = parsed.data.nickname;
      const duplicated = [...room.members.values()].some(
        (m) => m.nickname.toLowerCase() === nickname.toLowerCase()
      );
      if (duplicated) {
        ack(fail('这个昵称已经有人在用了，换一个吧'));
        return;
      }

      const current = getContext(socket);
      if (current) removeMember(io, socket, current.room, current.member);

      const role: Role =
        room.phase === 'playing' || room.phase === 'revealed' ? 'spectator' : 'player';
      const member: Member = {
        id: randomUUID(),
        token: makeToken(),
        nickname,
        role,
        socketId: null,
        online: false,
        joinedAt: Date.now(),
        questionTimes: [],
        guessTimes: [],
      };
      room.members.set(member.id, member);
      attach(socket, room, member);
      broadcast(io, room);
      io.to(room.code).emit(
        'notice',
        `${nickname} 加入了房间${role === 'spectator' ? '（观战）' : ''}`
      );
      ack(ok({ code: room.code, token: member.token, playerId: member.id }));
    });

    socket.on('session:resume', (payload, ack) => {
      const parsed = resumeSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const room = rooms.get(parsed.data.code);
      if (!room) {
        ack(fail('房间不存在或已关闭'));
        return;
      }
      const member = findMemberByToken(room, parsed.data.token);
      if (!member) {
        ack(fail('会话已失效，请重新加入房间'));
        return;
      }

      const current = getContext(socket);
      if (current && (current.room !== room || current.member !== member)) {
        removeMember(io, socket, current.room, current.member);
      }

      const oldSocketId = member.socketId;
      attach(socket, room, member);
      if (oldSocketId && oldSocketId !== socket.id) {
        io.sockets.sockets.get(oldSocketId)?.disconnect(true);
      }
      if (member.role === 'host' && room.hostTimer) {
        clearTimeout(room.hostTimer);
        room.hostTimer = null;
      }
      broadcast(io, room);
      ack(ok({ code: room.code, playerId: member.id }));
    });

    socket.on('room:leave', (ack) => {
      const ctx = getContext(socket);
      if (!ctx) {
        ack(ok());
        return;
      }
      removeMember(io, socket, ctx.room, ctx.member);
      ack(ok());
    });

    socket.on('room:setRole', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['waiting', 'picking', 'playing', 'revealed']);
      if (!ctx) return;
      const parsed = setRoleSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const target = ctx.room.members.get(parsed.data.playerId);
      if (!target) {
        ack(fail('找不到该成员'));
        return;
      }
      if (target.role === 'host') {
        ack(fail('不能修改主持人的身份'));
        return;
      }
      target.role = parsed.data.role;
      broadcast(io, ctx.room);
      io.to(ctx.room.code).emit(
        'notice',
        `${target.nickname} 现在是${target.role === 'player' ? '玩家' : '观众'}`
      );
      ack(ok());
    });

    socket.on('room:transferHost', (payload, ack) => {
      const ctx = requireHost(socket, ack);
      if (!ctx) return;
      const parsed = transferHostSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const target = ctx.room.members.get(parsed.data.playerId);
      if (!target || target.id === ctx.member.id) {
        ack(fail('请选择另一位成员'));
        return;
      }
      if (!target.online) {
        ack(fail('对方当前离线，无法接任主持人'));
        return;
      }
      if (ctx.room.hostTimer) {
        clearTimeout(ctx.room.hostTimer);
        ctx.room.hostTimer = null;
      }
      ctx.member.role = 'player';
      target.role = 'host';
      broadcast(io, ctx.room);
      io.to(ctx.room.code).emit('notice', `${target.nickname} 成为新的主持人`);
      ack(ok());
    });

    socket.on('soup:preview', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['waiting', 'picking']);
      if (!ctx) return;
      const parsed = previewSoupSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const soup = store.getSoup(parsed.data.soupId);
      if (!soup) {
        ack(fail('题目不存在'));
        return;
      }
      const preview: SoupPreview = {
        id: soup.id,
        title: soup.title,
        surface: soup.surface,
        base: soup.base,
        difficulty: soup.difficulty,
      };
      ack(ok(preview));
    });

    socket.on('game:pickSoup', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['waiting', 'picking']);
      if (!ctx) return;
      const parsed = pickSoupSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const soup = store.getSoup(parsed.data.soupId);
      if (!soup) {
        ack(fail('题目不存在'));
        return;
      }
      ctx.room.soup = {
        id: soup.id,
        title: soup.title,
        surface: soup.surface,
        base: soup.base,
        difficulty: soup.difficulty,
      };
      ctx.room.phase = 'picking';
      ctx.room.lastActive = Date.now();
      broadcast(io, ctx.room);
      ack(ok());
    });

    socket.on('game:pickCustomSoup', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['waiting', 'picking']);
      if (!ctx) return;
      const parsed = pickCustomSoupSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const soup = store.insertCustomSoup(parsed.data.custom);
      ctx.room.soup = {
        id: soup.id,
        title: soup.title,
        surface: soup.surface,
        base: soup.base,
        difficulty: soup.difficulty,
      };
      ctx.room.phase = 'picking';
      ctx.room.lastActive = Date.now();
      broadcast(io, ctx.room);
      ack(ok());
    });

    socket.on('game:start', (ack) => {
      const ctx = requireHost(socket, ack, ['picking']);
      if (!ctx) return;
      if (!ctx.room.soup) {
        ack(fail('请先选择一道汤'));
        return;
      }
      ctx.room.phase = 'playing';
      ctx.room.questions = [];
      ctx.room.guesses = [];
      ctx.room.revealedBase = null;
      ctx.room.startedAt = Date.now();
      ctx.room.lastActive = Date.now();
      ctx.room.gameId = store.createGame(ctx.room.code, ctx.room.soup);
      broadcast(io, ctx.room);
      io.to(ctx.room.code).emit('notice', `游戏开始：《${ctx.room.soup.title}》`);
      ack(ok());
    });

    socket.on('question:ask', (payload, ack) => {
      const ctx = getContext(socket);
      if (!ctx) {
        ack(fail('你不在房间中'));
        return;
      }
      const { room, member } = ctx;
      if (room.phase !== 'playing') {
        ack(fail('当前不在提问阶段'));
        return;
      }
      if (member.role !== 'player') {
        ack(fail('只有玩家可以提问'));
        return;
      }
      const parsed = askSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      if (hasPendingQuestion(room, member.id)) {
        ack(fail('你还有一个问题在等主持人回答'));
        return;
      }
      if (!underRate(member.questionTimes, 12, 60_000)) {
        ack(fail('提问太快了，歇一会儿再问'));
        return;
      }
      const question: QuestionRec = {
        id: randomUUID(),
        playerId: member.id,
        nickname: member.nickname,
        text: parsed.data.text,
        answer: null,
        createdAt: Date.now(),
      };
      room.questions.push(question);
      room.lastActive = Date.now();
      if (room.gameId) {
        store.logQuestion({
          id: question.id,
          gameId: room.gameId,
          playerId: member.id,
          nickname: member.nickname,
          text: question.text,
        });
      }
      broadcast(io, room);
      ack(ok({ id: question.id }));
    });

    socket.on('question:answer', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['playing']);
      if (!ctx) return;
      const parsed = answerSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const question = ctx.room.questions.find((q) => q.id === parsed.data.questionId);
      if (!question) {
        ack(fail('问题不存在'));
        return;
      }
      if (question.answer !== null) {
        ack(fail('这个问题已经回答过了'));
        return;
      }
      question.answer = parsed.data.answer;
      ctx.room.lastActive = Date.now();
      if (ctx.room.gameId) store.answerQuestion(question.id, question.answer);
      broadcast(io, ctx.room);
      ack(ok());
    });

    socket.on('guess:submit', (payload, ack) => {
      const ctx = getContext(socket);
      if (!ctx) {
        ack(fail('你不在房间中'));
        return;
      }
      const { room, member } = ctx;
      if (room.phase !== 'playing') {
        ack(fail('当前不在猜底阶段'));
        return;
      }
      if (member.role !== 'player') {
        ack(fail('只有玩家可以猜底'));
        return;
      }
      const parsed = guessSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      if (hasPendingGuess(room, member.id)) {
        ack(fail('你还有一个猜测在等主持人判定'));
        return;
      }
      if (!underRate(member.guessTimes, 8, 60_000)) {
        ack(fail('猜得太快了，等一等'));
        return;
      }
      const guess: GuessRec = {
        id: randomUUID(),
        playerId: member.id,
        nickname: member.nickname,
        text: parsed.data.text,
        verdict: null,
        createdAt: Date.now(),
      };
      room.guesses.push(guess);
      room.lastActive = Date.now();
      if (room.gameId) {
        store.logGuess({
          id: guess.id,
          gameId: room.gameId,
          playerId: member.id,
          nickname: member.nickname,
          text: guess.text,
        });
      }
      broadcast(io, room);
      ack(ok({ id: guess.id }));
    });

    socket.on('guess:judge', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['playing']);
      if (!ctx) return;
      const parsed = judgeSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const guess = ctx.room.guesses.find((g) => g.id === parsed.data.guessId);
      if (!guess) {
        ack(fail('猜测不存在'));
        return;
      }
      if (guess.verdict !== null) {
        ack(fail('这个猜测已经判定过了'));
        return;
      }
      guess.verdict = parsed.data.verdict;
      ctx.room.lastActive = Date.now();
      if (ctx.room.gameId) store.judgeGuess(guess.id, guess.verdict);

      if (guess.verdict === 'correct') {
        io.to(ctx.room.code).emit('notice', `${guess.nickname} 猜中了汤底！`);
        revealRoom(io, ctx.room);
      } else {
        broadcast(io, ctx.room);
      }
      ack(ok());
    });

    socket.on('game:reveal', (ack) => {
      const ctx = requireHost(socket, ack, ['playing']);
      if (!ctx) return;
      revealRoom(io, ctx.room);
      ack(ok());
    });

    socket.on('game:restart', (payload, ack) => {
      const ctx = requireHost(socket, ack, ['revealed']);
      if (!ctx) return;
      const parsed = restartSchema.safeParse(payload);
      if (!parsed.success) {
        ack(fail(parsed.error.issues[0]?.message ?? '参数不合法'));
        return;
      }
      const keepSoup = parsed.data.keepSoup === true;
      const room = ctx.room;
      room.questions = [];
      room.guesses = [];
      room.revealedBase = null;
      room.startedAt = null;
      room.gameId = null;
      room.lastActive = Date.now();

      if (keepSoup && room.soup) {
        room.phase = 'playing';
        room.startedAt = Date.now();
        room.gameId = store.createGame(room.code, room.soup);
        broadcast(io, room);
        io.to(room.code).emit('notice', `新一局开始，还是《${room.soup.title}》`);
      } else {
        room.phase = 'picking';
        room.soup = null;
        broadcast(io, room);
        io.to(room.code).emit('notice', '主持人正在挑选下一道汤');
      }
      ack(ok());
    });

    socket.on('disconnect', () => {
      const ctx = getContext(socket);
      if (!ctx) return;
      const { room, member } = ctx;
      if (member.socketId !== socket.id) return;
      member.socketId = null;
      member.online = false;
      room.lastActive = Date.now();
      broadcast(io, room);

      if (member.role === 'host' && !room.hostTimer) {
        room.hostTimer = setTimeout(() => {
          room.hostTimer = null;
          const hostMember = room.members.get(member.id);
          if (!hostMember || hostMember.role !== 'host' || hostMember.online) return;
          const next = [...room.members.values()].find((m) => m.online);
          if (next) {
            hostMember.role = 'player';
            next.role = 'host';
            broadcast(io, room);
            io.to(room.code).emit('notice', `主持人离线，${next.nickname} 接任主持人`);
          }
        }, config.hostTransferMs);
        room.hostTimer.unref?.();
      }

      scheduleCleanup(io, room);
    });
  });
}
