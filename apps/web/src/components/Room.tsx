import { useState } from 'react';
import type { GamePhase } from '@turtlesoup/shared';
import { useApp } from '../store';
import { copyText } from '../utils';
import GameStage from './GameStage';
import Lobby from './Lobby';
import Modal from './Modal';
import PlayerList from './PlayerList';
import RevealStage from './RevealStage';

const PHASE_LABEL: Record<GamePhase, string> = {
  waiting: '等待玩家',
  picking: '选题中',
  playing: '推理中',
  revealed: '已揭底',
};

function phaseNote(phase: GamePhase, isHost: boolean): string {
  switch (phase) {
    case 'waiting':
      return isHost ? '把房间码发给朋友，等人齐了再选题。' : '等主持人选题，顺便想好第一个问题。';
    case 'picking':
      return isHost ? '确认汤面与汤底，然后开始游戏。' : '主持人正在选题，马上开始。';
    case 'playing':
      return isHost ? '回答提问、判定猜底，或直接揭底。' : '用「是 / 否 / 无关」逼近真相。';
    case 'revealed':
      return isHost ? '可以选择再来一局，或换一道题。' : '看看完整的故事，等待下一局。';
  }
}

export default function Room() {
  const room = useApp((s) => s.room);
  const connected = useApp((s) => s.connected);
  const leaveRoom = useApp((s) => s.leaveRoom);
  const toast = useApp((s) => s.toast);
  const [confirmLeave, setConfirmLeave] = useState(false);

  if (!room) {
    return (
      <div className="screen-center">
        <div className="loading-card">
          <span className="spinner" />
          <p>正在进入房间…</p>
        </div>
      </div>
    );
  }

  const isHost = room.me.role === 'host';
  const inviteLink = `${window.location.origin}${window.location.pathname}?room=${room.code}`;

  async function copy(value: string, label: string) {
    const ok = await copyText(value);
    toast(ok ? `${label}已复制` : '复制失败，请手动复制', ok ? 'success' : 'error');
  }

  return (
    <div className="room-shell">
      <header className="room-top">
        <div className="brand small">
          <span className="brand-mark">汤</span>
          <span className="brand-name">TurtleSoup</span>
        </div>

        <div className="room-code-box">
          <span className="room-code-label">房间码</span>
          <b className="room-code">{room.code}</b>
          <button className="mini" type="button" onClick={() => void copy(room.code, '房间码')}>
            复制
          </button>
          <button
            className="mini"
            type="button"
            onClick={() => void copy(inviteLink, '邀请链接')}
          >
            邀请链接
          </button>
        </div>

        <div className={`status-pill ${connected ? 'online' : 'offline'}`}>
          <span className="dot" />
          {connected ? '已连接' : '重连中…'}
        </div>

        <button className="btn ghost sm" type="button" onClick={() => setConfirmLeave(true)}>
          离开
        </button>
      </header>

      {!connected ? (
        <div className="conn-banner">
          连接已断开，正在尝试重连。你的座位会保留 30 分钟。
        </div>
      ) : null}

      <div className="room-grid">
        <main className="stage">
          <div className="phase-strip">
            <span className={`phase-badge phase-${room.phase}`}>{PHASE_LABEL[room.phase]}</span>
            <span className="phase-note">{phaseNote(room.phase, isHost)}</span>
          </div>

          {room.phase === 'waiting' || room.phase === 'picking' ? <Lobby /> : null}
          {room.phase === 'playing' ? <GameStage /> : null}
          {room.phase === 'revealed' ? <RevealStage /> : null}
        </main>

        <PlayerList />
      </div>

      <Modal
        open={confirmLeave}
        title="离开房间？"
        onClose={() => setConfirmLeave(false)}
        footer={
          <>
            <button className="btn ghost" type="button" onClick={() => setConfirmLeave(false)}>
              留下
            </button>
            <button
              className="btn danger"
              type="button"
              onClick={() => {
                setConfirmLeave(false);
                void leaveRoom();
              }}
            >
              确认离开
            </button>
          </>
        }
      >
        <p className="modal-text">
          {isHost
            ? '你是主持人。离开后，主持权会自动交给下一位在线成员。'
            : '你的座位会立即释放，之后可以用房间码重新加入。'}
        </p>
      </Modal>
    </div>
  );
}
