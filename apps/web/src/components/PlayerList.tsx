import { useEffect, useState } from 'react';
import type { Role } from '@turtlesoup/shared';
import { useApp } from '../store';
import { avatarTone } from '../utils';

const ROLE_LABEL: Record<Role, string> = {
  host: '主持人',
  player: '玩家',
  spectator: '观众',
};

const ROLE_ORDER: Record<Role, number> = {
  host: 0,
  player: 1,
  spectator: 2,
};

export default function PlayerList() {
  const room = useApp((s) => s.room);
  const transferHost = useApp((s) => s.transferHost);
  const setRole = useApp((s) => s.setRole);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmId) return;
    const timer = window.setTimeout(() => setConfirmId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmId]);

  if (!room) return null;

  const isHost = room.me.role === 'host';
  const players = [...room.players].sort(
    (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt - b.joinedAt
  );
  const online = players.filter((p) => p.online).length;

  return (
    <aside className="sidebar">
      <section className="panel players-panel">
        <div className="panel-head">
          <h2>房间里的人</h2>
          <span className="muted-count">
            {online}/{players.length} 在线
          </span>
        </div>
        <div className="player-list">
          {players.map((player) => {
            const isMe = player.id === room.me.id;
            return (
              <div key={player.id} className={`player-row${player.online ? '' : ' offline'}`}>
                <div className={`avatar tone-${avatarTone(player.id)}`}>
                  {player.nickname.slice(0, 1)}
                </div>
                <div className="player-info">
                  <div className="player-name">
                    {player.nickname}
                    {isMe ? <span className="me-tag">你</span> : null}
                  </div>
                  <div className="player-meta">
                    <span className={`role role-${player.role}`}>{ROLE_LABEL[player.role]}</span>
                    <span className={`online-dot${player.online ? ' on' : ''}`} />
                    {player.online ? '在线' : '离线'}
                  </div>
                </div>
                {isHost && !isMe && player.online ? (
                  <div className="player-actions">
                    {player.role !== 'host' ? (
                      confirmId === player.id ? (
                        <button
                          className="mini danger"
                          type="button"
                          onClick={() => {
                            void transferHost(player.id);
                            setConfirmId(null);
                          }}
                        >
                          确认
                        </button>
                      ) : (
                        <button
                          className="mini"
                          type="button"
                          onClick={() => setConfirmId(player.id)}
                        >
                          转让
                        </button>
                      )
                    ) : null}
                    {player.role === 'spectator' ? (
                      <button
                        className="mini"
                        type="button"
                        onClick={() => void setRole(player.id, 'player')}
                      >
                        转玩家
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel side-info">
        <h3>本局提示</h3>
        <p>主持人可以随时揭底；有人猜中时也会直接揭底。</p>
        <p>掉线后回到本页面，会自动恢复你的座位和身份。</p>
        <p className="mono">房间码 {room.code}</p>
      </section>
    </aside>
  );
}
