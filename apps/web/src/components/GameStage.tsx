import { useState, type FormEvent } from 'react';
import type { Answer, GuessVerdict, RoomSnapshot } from '@turtlesoup/shared';
import { GUESS_MAX, QUESTION_MAX } from '@turtlesoup/shared';
import { useApp } from '../store';
import Modal from './Modal';
import SoupCard from './SoupCard';
import Timeline from './Timeline';

export default function GameStage() {
  const room = useApp((s) => s.room);
  if (!room || !room.soup) return null;
  const isHost = room.me.role === 'host';

  return (
    <div className="game-stage">
      <SoupCard soup={room.soup} isHost={isHost} />
      {isHost ? <HostConsole room={room} /> : null}

      <section className="panel feed-panel">
        <div className="panel-head">
          <h2>问答现场</h2>
          <span className="muted-count">
            {room.questions.length} 个问题 · {room.guesses.length} 次猜底
          </span>
        </div>
        <Timeline questions={room.questions} guesses={room.guesses} />
      </section>

      {isHost ? null : <Composer room={room} />}
    </div>
  );
}

function Composer({ room }: { room: RoomSnapshot }) {
  const ask = useApp((s) => s.ask);
  const guess = useApp((s) => s.guess);
  const [mode, setMode] = useState<'ask' | 'guess'>('ask');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const myPendingQuestion = room.questions.some(
    (q) => q.playerId === room.me.id && q.answer === null
  );
  const myPendingGuess = room.guesses.some(
    (g) => g.playerId === room.me.id && g.verdict === null
  );

  if (room.me.role === 'spectator') {
    return (
      <section className="panel composer">
        <p className="composer-note">
          你正在观战。等主持人把你转为玩家后，就可以提问和猜底了。
        </p>
      </section>
    );
  }

  const blocked = mode === 'ask' ? myPendingQuestion : myPendingGuess;
  const max = mode === 'ask' ? QUESTION_MAX : GUESS_MAX;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy || blocked) return;
    setBusy(true);
    const ok = mode === 'ask' ? await ask(value) : await guess(value);
    setBusy(false);
    if (ok) setText('');
  }

  return (
    <section className="panel composer">
      <div className="composer-head">
        <div className="seg">
          <button
            type="button"
            className={mode === 'ask' ? 'active' : ''}
            onClick={() => {
              setMode('ask');
              setText('');
            }}
          >
            提问
          </button>
          <button
            type="button"
            className={mode === 'guess' ? 'active' : ''}
            onClick={() => {
              setMode('guess');
              setText('');
            }}
          >
            猜底
          </button>
        </div>
        <span className="composer-hint">
          {mode === 'ask' ? '问一个只能被「是 / 否 / 无关」回答的问题' : '直接描述你推理出的完整真相'}
        </span>
      </div>

      <form className="composer-form" onSubmit={submit}>
        <input
          className="input"
          value={text}
          maxLength={max}
          placeholder={
            mode === 'ask' ? '比如：他是在室内遇害的吗？' : '比如：他为了骗保，伪造了自己的死亡……'
          }
          onChange={(event) => setText(event.target.value)}
          disabled={blocked || busy}
        />
        <button className="btn primary" type="submit" disabled={blocked || busy || !text.trim()}>
          {busy ? '发送中…' : mode === 'ask' ? '提问' : '提交猜测'}
        </button>
      </form>

      <div className="composer-foot">
        {blocked ? (
          <span className="pending-note">
            <span className="pulse-dot" />
            {mode === 'ask' ? '你的问题正在等主持人回答' : '你的猜测正在等主持人判定'}
          </span>
        ) : (
          <span>
            {text.length}/{max}
          </span>
        )}
      </div>
    </section>
  );
}

function HostConsole({ room }: { room: RoomSnapshot }) {
  const answer = useApp((s) => s.answer);
  const judge = useApp((s) => s.judge);
  const reveal = useApp((s) => s.reveal);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const pendingQuestions = room.questions.filter((q) => q.answer === null);
  const pendingGuesses = room.guesses.filter((g) => g.verdict === null);

  async function doAnswer(id: string, value: Answer) {
    setBusyId(id);
    await answer(id, value);
    setBusyId(null);
  }

  async function doJudge(id: string, value: GuessVerdict) {
    setBusyId(id);
    await judge(id, value);
    setBusyId(null);
  }

  async function doReveal() {
    setConfirmOpen(false);
    await reveal();
  }

  return (
    <section className="panel host-console">
      <div className="panel-head">
        <h2>主持人操作台</h2>
        <span className="tag amber">汤底仅你可见</span>
      </div>

      <div className="queue-grid">
        <div className="queue-col">
          <h3>
            待回答 <span className="count">{pendingQuestions.length}</span>
          </h3>
          {pendingQuestions.length === 0 ? (
            <p className="empty">暂时没有新问题。</p>
          ) : (
            pendingQuestions.map((question) => (
              <div className="queue-item" key={question.id}>
                <div className="queue-text">
                  <b>{question.nickname}</b>
                  <p>{question.text}</p>
                </div>
                <div className="queue-actions">
                  <button
                    className="btn sm yes"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doAnswer(question.id, 'yes')}
                  >
                    是
                  </button>
                  <button
                    className="btn sm no"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doAnswer(question.id, 'no')}
                  >
                    否
                  </button>
                  <button
                    className="btn sm irrelevant"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doAnswer(question.id, 'irrelevant')}
                  >
                    无关
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="queue-col">
          <h3>
            待判定猜底 <span className="count">{pendingGuesses.length}</span>
          </h3>
          {pendingGuesses.length === 0 ? (
            <p className="empty">还没有人提交猜底。</p>
          ) : (
            pendingGuesses.map((guess) => (
              <div className="queue-item" key={guess.id}>
                <div className="queue-text">
                  <b>{guess.nickname}</b>
                  <p>{guess.text}</p>
                </div>
                <div className="queue-actions">
                  <button
                    className="btn sm correct"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doJudge(guess.id, 'correct')}
                  >
                    猜中
                  </button>
                  <button
                    className="btn sm close"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doJudge(guess.id, 'close')}
                  >
                    接近
                  </button>
                  <button
                    className="btn sm wrong"
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void doJudge(guess.id, 'wrong')}
                  >
                    错误
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="host-footer">
        <span className="host-hint">判定「猜中」会立即揭晓汤底。</span>
        <button className="btn danger" type="button" onClick={() => setConfirmOpen(true)}>
          直接揭晓汤底
        </button>
      </div>

      <Modal
        open={confirmOpen}
        title="揭晓汤底？"
        onClose={() => setConfirmOpen(false)}
        footer={
          <>
            <button className="btn ghost" type="button" onClick={() => setConfirmOpen(false)}>
              再等等
            </button>
            <button className="btn danger" type="button" onClick={() => void doReveal()}>
              确认揭晓
            </button>
          </>
        }
      >
        <p className="modal-text">
          揭晓后本局立即结束，所有玩家都会看到完整汤底。确定现在揭晓吗？
        </p>
      </Modal>
    </section>
  );
}
