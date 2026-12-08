import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../store';

const CODE_RE = /^[A-Z0-9]{6}$/;

export default function Home() {
  const nickname = useApp((s) => s.nickname);
  const setNickname = useApp((s) => s.setNickname);
  const createRoom = useApp((s) => s.createRoom);
  const joinRoom = useApp((s) => s.joinRoom);
  const connected = useApp((s) => s.connected);
  const stats = useApp((s) => s.stats);

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const room = new URLSearchParams(window.location.search).get('room');
    if (room) {
      setCode(room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
    }
  }, []);

  const name = nickname.trim();

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!name) {
      setError('先给自己起个昵称吧');
      return;
    }
    if (!connected) {
      setError('还没有连上服务器，请稍等几秒');
      return;
    }
    setBusy('create');
    const ok = await createRoom(name);
    setBusy(null);
    if (!ok) setError('创建失败，请重试');
  }

  async function handleJoin(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!name) {
      setError('先给自己起个昵称吧');
      return;
    }
    if (!CODE_RE.test(code)) {
      setError('房间码是 6 位字母或数字');
      return;
    }
    if (!connected) {
      setError('还没有连上服务器，请稍等几秒');
      return;
    }
    setBusy('join');
    const ok = await joinRoom(name, code);
    setBusy(null);
    if (!ok) setError('加入失败，请检查房间码');
  }

  return (
    <div className="home-shell">
      <header className="home-top">
        <div className="brand">
          <span className="brand-mark">汤</span>
          <span className="brand-name">TurtleSoup</span>
        </div>
        <div className={`status-pill ${connected ? 'online' : 'offline'}`}>
          <span className="dot" />
          {connected ? '已连接' : '连接中…'}
        </div>
      </header>

      <main className="home-main">
        <section className="hero">
          <p className="eyebrow">多人实时推理 · 海龟汤</p>
          <h1>
            一碗汤，
            <br />
            <em>藏着一个故事。</em>
          </h1>
          <p className="lede">
            主持人掌握汤底，玩家用「是 / 否 / 无关」的问题逼近真相。有人负责守住秘密，有人负责把故事拼回来。
          </p>

          <label className="field nickname-field">
            <span>你的昵称</span>
            <input
              className="input"
              value={nickname}
              maxLength={16}
              placeholder="比如：福尔摩斯"
              onChange={(event) => {
                setNickname(event.target.value);
                setError('');
              }}
            />
          </label>

          {error ? <p className="form-error">{error}</p> : null}

          <div className="home-actions">
            <form className="action-card accent" onSubmit={handleCreate}>
              <div className="card-index">01</div>
              <h2>创建房间</h2>
              <p>成为主持人，选题、回答、判定，带一桌人破案。</p>
              <button className="btn primary block" type="submit" disabled={busy !== null}>
                {busy === 'create' ? '正在创建…' : '创建房间'}
              </button>
            </form>

            <form className="action-card" onSubmit={handleJoin}>
              <div className="card-index">02</div>
              <h2>加入房间</h2>
              <p>输入六位房间码，或者直接打开朋友发来的邀请链接。</p>
              <div className="join-row">
                <input
                  className="input code-input"
                  value={code}
                  maxLength={6}
                  placeholder="房间码"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  onChange={(event) => {
                    setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                    setError('');
                  }}
                />
                <button className="btn ghost" type="submit" disabled={busy !== null}>
                  {busy === 'join' ? '加入中…' : '加入'}
                </button>
              </div>
            </form>
          </div>
        </section>

        <aside className="home-side">
          <div className="side-card">
            <h3>怎么玩</h3>
            <ol className="rules-list">
              <li>
                <b>主持人选题</b>
                <span>汤面给所有人，汤底只有主持人知道。</span>
              </li>
              <li>
                <b>玩家提问</b>
                <span>问题只会得到「是 / 否 / 无关」三种回答。</span>
              </li>
              <li>
                <b>拼出真相</b>
                <span>随时提交猜底，主持人判定对错。</span>
              </li>
              <li>
                <b>揭晓汤底</b>
                <span>猜中或主持人揭底，完整的故事浮出水面。</span>
              </li>
            </ol>
          </div>

          <div className="side-card stats-card">
            <div>
              <b>{stats?.soups ?? '—'}</b>
              <span>道汤</span>
            </div>
            <div>
              <b>{stats?.games ?? '—'}</b>
              <span>场对局</span>
            </div>
            <div>
              <b>{stats?.questions ?? '—'}</b>
              <span>个问题</span>
            </div>
          </div>

          <p className="side-note">不需要注册。房间码就是钥匙，昵称就是身份。</p>
        </aside>
      </main>
    </div>
  );
}
