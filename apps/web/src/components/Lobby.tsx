import { useState, type FormEvent } from 'react';
import type { RoomSnapshot, SoupListItem, SoupPreview } from '@turtlesoup/shared';
import { SOUP_BASE_MAX, SOUP_SURFACE_MAX, SOUP_TITLE_MAX } from '@turtlesoup/shared';
import { useApp } from '../store';
import { difficultyDots } from '../utils';
import Modal from './Modal';

export default function Lobby() {
  const room = useApp((s) => s.room);
  if (!room) return null;
  return room.me.role === 'host' ? <HostLobby room={room} /> : <WaitingPanel room={room} />;
}

function SoupGrid({
  soups,
  loadingId,
  onPreview,
}: {
  soups: SoupListItem[];
  loadingId: string | null;
  onPreview: (id: string) => void;
}) {
  if (soups.length === 0) return <p className="empty">题库加载中…</p>;
  return (
    <div className="soup-grid">
      {soups.map((soup) => (
        <button
          key={soup.id}
          type="button"
          className="soup-tile"
          onClick={() => onPreview(soup.id)}
          disabled={loadingId === soup.id}
        >
          <div className="tile-top">
            <span className={`tag${soup.builtin ? '' : ' teal'}`}>
              {soup.builtin ? '经典' : '原创'}
            </span>
            <span className="diff">{difficultyDots(soup.difficulty)}</span>
          </div>
          <h3>{soup.title}</h3>
          <span className="tile-link">
            {loadingId === soup.id ? '读取中…' : '查看汤面与汤底 →'}
          </span>
        </button>
      ))}
    </div>
  );
}

function HostLobby({ room }: { room: RoomSnapshot }) {
  const soups = useApp((s) => s.soups);
  const previewSoup = useApp((s) => s.previewSoup);
  const pickSoup = useApp((s) => s.pickSoup);
  const pickCustomSoup = useApp((s) => s.pickCustomSoup);
  const startGame = useApp((s) => s.startGame);

  const [preview, setPreview] = useState<SoupPreview | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState({ title: '', surface: '', base: '' });
  const [formError, setFormError] = useState('');

  async function openPreview(soupId: string) {
    setLoadingId(soupId);
    const result = await previewSoup(soupId);
    setLoadingId(null);
    if (result) setPreview(result);
  }

  async function choose(soupId: string) {
    setBusy(true);
    const ok = await pickSoup(soupId);
    setBusy(false);
    if (ok) setPreview(null);
  }

  async function handleStart() {
    setBusy(true);
    await startGame();
    setBusy(false);
  }

  async function submitCustom(event: FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!custom.title.trim() || !custom.surface.trim() || !custom.base.trim()) {
      setFormError('标题、汤面、汤底都要填');
      return;
    }
    setBusy(true);
    const ok = await pickCustomSoup({
      title: custom.title.trim(),
      surface: custom.surface.trim(),
      base: custom.base.trim(),
    });
    setBusy(false);
    if (ok) {
      setCustomOpen(false);
      setCustom({ title: '', surface: '', base: '' });
    }
  }

  return (
    <div className="lobby">
      {room.soup ? (
        <section className="panel selected-soup">
          <div className="panel-head">
            <h2>已选题目</h2>
            <span className="tag amber">汤底仅主持人可见</span>
          </div>
          <h3 className="selected-title">
            {room.soup.title}
            <span className="diff">{difficultyDots(room.soup.difficulty)}</span>
          </h3>
          <div className="soup-block">
            <h4>汤面</h4>
            <p>{room.soup.surface}</p>
          </div>
          <div className="soup-block base">
            <h4>汤底</h4>
            <p>{room.soup.base}</p>
          </div>
          <div className="row-actions">
            <button className="btn primary lg" type="button" onClick={handleStart} disabled={busy}>
              {busy ? '正在开局…' : '开始游戏'}
            </button>
            <button className="btn ghost" type="button" onClick={() => setCustomOpen(true)}>
              自定义新题
            </button>
          </div>

          <details className="library-details">
            <summary>更换题目</summary>
            <div className="library-details-body">
              <SoupGrid soups={soups} loadingId={loadingId} onPreview={openPreview} />
            </div>
          </details>
        </section>
      ) : (
        <section className="panel">
          <div className="panel-head">
            <h2>选择一道汤</h2>
            <button
              className="btn ghost sm"
              type="button"
              onClick={() => setCustomOpen(true)}
            >
              自定义题目
            </button>
          </div>
          <p className="panel-sub">
            选中后你会看到汤底。玩家只会看到汤面，直到你揭底或有人猜中。
          </p>
          <SoupGrid soups={soups} loadingId={loadingId} onPreview={openPreview} />
        </section>
      )}

      <Modal
        open={preview !== null}
        title={preview?.title ?? '题目预览'}
        onClose={() => setPreview(null)}
        footer={
          <>
            <button className="btn ghost" type="button" onClick={() => setPreview(null)}>
              取消
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={busy || !preview}
              onClick={() => preview && choose(preview.id)}
            >
              {busy ? '选择中…' : '选择这道题'}
            </button>
          </>
        }
      >
        {preview ? (
          <>
            <div className="soup-block">
              <h4>汤面</h4>
              <p>{preview.surface}</p>
            </div>
            <div className="soup-block base">
              <h4>汤底（仅主持人可见）</h4>
              <p>{preview.base}</p>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal
        open={customOpen}
        title="自定义一道汤"
        onClose={() => setCustomOpen(false)}
        wide
        footer={
          <>
            <button className="btn ghost" type="button" onClick={() => setCustomOpen(false)}>
              取消
            </button>
            <button className="btn primary" type="submit" form="custom-soup-form" disabled={busy}>
              {busy ? '保存中…' : '使用这道题'}
            </button>
          </>
        }
      >
        <form id="custom-soup-form" className="form-stack" onSubmit={submitCustom}>
          <label className="field">
            <span>标题</span>
            <input
              className="input"
              value={custom.title}
              maxLength={SOUP_TITLE_MAX}
              placeholder="给这道汤起个名字"
              onChange={(e) => setCustom({ ...custom, title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>
              汤面 <em>{custom.surface.length}/{SOUP_SURFACE_MAX}</em>
            </span>
            <textarea
              className="textarea"
              rows={5}
              value={custom.surface}
              maxLength={SOUP_SURFACE_MAX}
              placeholder="给玩家的谜面，只描述现象，不解释原因。"
              onChange={(e) => setCustom({ ...custom, surface: e.target.value })}
            />
          </label>
          <label className="field">
            <span>
              汤底 <em>{custom.base.length}/{SOUP_BASE_MAX}</em>
            </span>
            <textarea
              className="textarea"
              rows={6}
              value={custom.base}
              maxLength={SOUP_BASE_MAX}
              placeholder="完整真相。只有你和游戏结束时才会公开。"
              onChange={(e) => setCustom({ ...custom, base: e.target.value })}
            />
          </label>
          {formError ? <p className="form-error">{formError}</p> : null}
        </form>
      </Modal>
    </div>
  );
}

function WaitingPanel({ room }: { room: RoomSnapshot }) {
  const picking = room.phase === 'picking';
  return (
    <section className="panel waiting-panel">
      <div className="waiting-orbit" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <h2>{picking ? '主持人已经选好题目' : '等待主持人选题'}</h2>
      <p>
        {picking
          ? '汤面马上就会揭晓，准备好你的第一个问题。'
          : '趁现在，想一个能一刀切开故事的问题。'}
      </p>
      <div className="waiting-tips">
        <div>
          <b>能问什么</b>
          <span>「他是在室内吗？」「她认识死者吗？」</span>
        </div>
        <div>
          <b>回答规则</b>
          <span>主持人只会回答：是 / 否 / 无关。</span>
        </div>
        <div>
          <b>怎么赢</b>
          <span>随时可以提交猜底，猜中即揭底。</span>
        </div>
      </div>
    </section>
  );
}
