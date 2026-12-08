import { create } from 'zustand';
import type {
  Answer,
  GuessVerdict,
  RoomSnapshot,
  SoupListItem,
  SoupPreview,
  Stats,
} from '@turtlesoup/shared';
import { api } from './api';
import { socket } from './socket';

export type Screen = 'home' | 'room';
export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

export interface Session {
  code: string;
  token: string;
  playerId: string;
}

const SESSION_KEY = 'turtlesoup.session';
const NICKNAME_KEY = 'turtlesoup.nickname';

function readSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.code || !parsed.token || !parsed.playerId) return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

function writeSession(session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
}

function readNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeNickname(nickname: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, nickname);
  } catch {
    /* storage unavailable */
  }
}

interface AppState {
  screen: Screen;
  connected: boolean;
  resuming: boolean;
  nickname: string;
  session: Session | null;
  room: RoomSnapshot | null;
  soups: SoupListItem[];
  stats: Stats | null;
  toasts: Toast[];

  init: () => void;
  setNickname: (nickname: string) => void;
  createRoom: (nickname: string) => Promise<boolean>;
  joinRoom: (nickname: string, code: string) => Promise<boolean>;
  leaveRoom: () => Promise<void>;
  refreshSoups: () => Promise<void>;
  previewSoup: (soupId: string) => Promise<SoupPreview | null>;
  pickSoup: (soupId: string) => Promise<boolean>;
  pickCustomSoup: (custom: { title: string; surface: string; base: string }) => Promise<boolean>;
  startGame: () => Promise<boolean>;
  ask: (text: string) => Promise<boolean>;
  answer: (questionId: string, answer: Answer) => Promise<boolean>;
  guess: (text: string) => Promise<boolean>;
  judge: (guessId: string, verdict: GuessVerdict) => Promise<boolean>;
  reveal: () => Promise<boolean>;
  restart: (keepSoup: boolean) => Promise<boolean>;
  transferHost: (playerId: string) => Promise<boolean>;
  setRole: (playerId: string, role: 'player' | 'spectator') => Promise<boolean>;
  toast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

let bootstrapped = false;
let toastSeq = 0;

export const useApp = create<AppState>((set, get) => ({
  screen: 'home',
  connected: false,
  resuming: false,
  nickname: readNickname(),
  session: readSession(),
  room: null,
  soups: [],
  stats: null,
  toasts: [],

  init: () => {
    if (bootstrapped) return;
    bootstrapped = true;

    const resume = async (session: Session): Promise<void> => {
      set({ resuming: true });
      const res = await api.resume(session.code, session.token);
      if (res.ok) {
        set({ resuming: false });
        return;
      }
      writeSession(null);
      set({ session: null, room: null, screen: 'home', resuming: false });
      get().toast('上次的房间已失效，请重新加入', 'error');
    };

    socket.on('connect', () => {
      set({ connected: true });
      const session = get().session;
      if (session) void resume(session);
    });
    socket.on('disconnect', () => set({ connected: false }));
    socket.on('connect_error', () => set({ connected: false }));
    socket.on('room:state', (room) => set({ room, screen: 'room' }));
    socket.on('room:closed', (reason) => {
      writeSession(null);
      set({ room: null, session: null, screen: 'home' });
      get().toast(reason || '房间已关闭', 'error');
    });
    socket.on('notice', (message) => get().toast(message, 'info'));

    socket.connect();
    void get().refreshSoups();

    fetch('/api/stats')
      .then((res) => (res.ok ? (res.json() as Promise<Stats>) : null))
      .then((stats) => {
        if (stats) set({ stats });
      })
      .catch(() => undefined);

    if (socket.connected) {
      set({ connected: true });
      const session = get().session;
      if (session) void resume(session);
    }
  },

  setNickname: (nickname) => set({ nickname }),

  createRoom: async (nickname) => {
    const res = await api.createRoom(nickname.trim());
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    if (!res.data) {
      get().toast('创建房间失败，请重试', 'error');
      return false;
    }
    const session: Session = {
      code: res.data.code,
      token: res.data.token,
      playerId: res.data.playerId,
    };
    writeSession(session);
    writeNickname(nickname.trim());
    set({ session, nickname: nickname.trim(), screen: 'room' });
    return true;
  },

  joinRoom: async (nickname, code) => {
    const res = await api.joinRoom(code.trim().toUpperCase(), nickname.trim());
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    if (!res.data) {
      get().toast('加入房间失败，请重试', 'error');
      return false;
    }
    const session: Session = {
      code: res.data.code,
      token: res.data.token,
      playerId: res.data.playerId,
    };
    writeSession(session);
    writeNickname(nickname.trim());
    set({ session, nickname: nickname.trim(), screen: 'room' });
    return true;
  },

  leaveRoom: async () => {
    const res = await api.leave();
    writeSession(null);
    set({ session: null, room: null, screen: 'home' });
    if (!res.ok) get().toast(res.error, 'error');
  },

  refreshSoups: async () => {
    try {
      const res = await fetch('/api/soups');
      if (!res.ok) return;
      const data = (await res.json()) as { soups?: SoupListItem[] };
      set({ soups: data.soups ?? [] });
    } catch {
      /* offline */
    }
  },

  previewSoup: async (soupId) => {
    const res = await api.previewSoup(soupId);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return null;
    }
    return res.data ?? null;
  },

  pickSoup: async (soupId) => {
    const res = await api.pickSoup(soupId);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  pickCustomSoup: async (custom) => {
    const res = await api.pickCustomSoup(custom);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    void get().refreshSoups();
    return true;
  },

  startGame: async () => {
    const res = await api.startGame();
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  ask: async (text) => {
    const res = await api.ask(text);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  answer: async (questionId, answer) => {
    const res = await api.answer(questionId, answer);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  guess: async (text) => {
    const res = await api.guess(text);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  judge: async (guessId, verdict) => {
    const res = await api.judge(guessId, verdict);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  reveal: async () => {
    const res = await api.reveal();
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  restart: async (keepSoup) => {
    const res = await api.restart(keepSoup);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  transferHost: async (playerId) => {
    const res = await api.transferHost(playerId);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  setRole: async (playerId, role) => {
    const res = await api.setRole(playerId, role);
    if (!res.ok) {
      get().toast(res.error, 'error');
      return false;
    }
    return true;
  },

  toast: (text, kind = 'info') => {
    const id = ++toastSeq;
    set((state) => ({ toasts: [...state.toasts, { id, text, kind }].slice(-4) }));
    window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
