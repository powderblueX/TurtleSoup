import { useState } from 'react';
import { useApp } from '../store';
import { formatDuration } from '../utils';
import Timeline from './Timeline';

export default function RevealStage() {
  const room = useApp((s) => s.room);
  const restart = useApp((s) => s.restart);
  const [busy, setBusy] = useState(false);
  const [endedAt] = useState(() => Date.now());

  if (!room || !room.soup) return null;

  const isHost = room.me.role === 'host';
  const answered = room.questions.filter((q) => q.answer !== null).length;
  const duration = room.startedAt ? formatDuration(endedAt - room.startedAt) : null;

  async function doRestart(keepSoup: boolean) {
    setBusy(true);
    await restart(keepSoup);
    setBusy(false);
  }

  return (
    <div className="reveal-stage">
      <section className="panel reveal-card">
        <p className="eyebrow">汤底揭晓</p>
        <h1>{room.soup.title}</h1>
        <p className="reveal-surface">{room.soup.surface}</p>
        <div className="reveal-divider" />
        <div className="reveal-base">
          <span className="quote">“</span>
          <p>{room.revealedBase ?? room.soup.base}</p>
        </div>

        <div className="reveal-stats">
          <div>
            <b>{answered}</b>
            <span>个问题</span>
          </div>
          <div>
            <b>{room.guesses.length}</b>
            <span>次猜底</span>
          </div>
          {duration ? (
            <div>
              <b>{duration}</b>
              <span>用时</span>
            </div>
          ) : null}
        </div>

        {isHost ? (
          <div className="row-actions center">
            <button
              className="btn primary"
              type="button"
              disabled={busy}
              onClick={() => void doRestart(true)}
            >
              同一道题再来
            </button>
            <button
              className="btn ghost"
              type="button"
              disabled={busy}
              onClick={() => void doRestart(false)}
            >
              换一道题
            </button>
          </div>
        ) : (
          <p className="waiting-note">等待主持人开启下一局…</p>
        )}
      </section>

      <details className="panel review-panel">
        <summary>复盘本局问答（{room.questions.length}）</summary>
        <Timeline questions={room.questions} guesses={room.guesses} />
      </details>
    </div>
  );
}
