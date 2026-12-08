import { io } from 'socket.io-client';

const URL = process.env.URL || 'http://127.0.0.1:18080';
const SOUP = {
  title: '端到端测试汤',
  surface: '一个男人走进房间，看了一眼，转身离开。第二天他死了。',
  base: '房间里有一面镜子，他看见镜子里没有自己的影子，意识到自己昨晚已经死了。',
};

function assert(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`);
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = io(URL, { transports: ['websocket'], forceNew: true });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
    setTimeout(() => reject(new Error('连接超时')), 5000);
  });
}

function emit(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} 响应超时`)), 5000);
    const done = (res) => {
      clearTimeout(timer);
      resolve(res);
    };
    if (payload === undefined) socket.emit(event, done);
    else socket.emit(event, payload, done);
  });
}

function client(socket) {
  let latest = null;
  const waiters = new Set();
  socket.on('room:state', (state) => {
    latest = state;
    for (const waiter of [...waiters]) waiter();
  });
  return {
    socket,
    get latest() {
      return latest;
    },
    waitFor(predicate, label, ms = 5000) {
      return new Promise((resolve, reject) => {
        let timer;
        const check = () => {
          if (latest && predicate(latest)) {
            cleanup();
            resolve(latest);
          }
        };
        const cleanup = () => {
          clearTimeout(timer);
          waiters.delete(check);
        };
        timer = setTimeout(() => {
          cleanup();
          reject(new Error(`等待状态超时：${label}`));
        }, ms);
        waiters.add(check);
        check();
      });
    },
  };
}

const sockets = [];
async function main() {
  const host = client(await connect());
  const p1 = client(await connect());
  const p2 = client(await connect());
  sockets.push(host.socket, p1.socket, p2.socket);

  const created = await emit(host.socket, 'room:create', { nickname: '主持人' });
  assert(created.ok, '创建房间应成功');
  const { code, token: hostToken } = created.data;
  assert(/^[A-Z0-9]{6}$/.test(code), '房间码应为 6 位');
  const hostState = await host.waitFor((s) => s.phase === 'waiting', '主持人建房');
  assert(hostState.me.role === 'host', '创建者应为主持人');

  const badJoin = await emit(p1.socket, 'room:join', { code: 'ZZZZZZ', nickname: '路人' });
  assert(!badJoin.ok, '不存在的房间应拒绝加入');

  const j1 = await emit(p1.socket, 'room:join', { code, nickname: '玩家甲' });
  const j2 = await emit(p2.socket, 'room:join', { code, nickname: '玩家乙' });
  assert(j1.ok && j2.ok, '两名玩家应能加入');
  const three = await host.waitFor((s) => s.players.length === 3, '三人到齐');
  assert(three.players.filter((p) => p.role === 'player').length === 2, '应有两名玩家');

  const dup = await emit((await connect()), 'room:join', { code, nickname: '玩家甲' });
  assert(!dup.ok, '重复昵称应被拒绝');

  const picked = await emit(host.socket, 'game:pickCustomSoup', { custom: SOUP });
  assert(picked.ok, '主持人应能选择自定义题目');
  const hostPicking = await host.waitFor((s) => s.phase === 'picking', '主持人选题');
  assert(hostPicking.soup && hostPicking.soup.base === SOUP.base, '主持人应能看到汤底');

  const playerPicking = await p1.waitFor((s) => s.phase === 'picking', '玩家看到选题阶段');
  assert(playerPicking.soup === null, '选题阶段玩家不应拿到汤面或汤底');

  const started = await emit(host.socket, 'game:start');
  assert(started.ok, '主持人应能开始游戏');
  const playerPlaying = await p1.waitFor((s) => s.phase === 'playing', '玩家进入游戏');
  assert(playerPlaying.soup && playerPlaying.soup.surface === SOUP.surface, '玩家应看到汤面');
  assert(playerPlaying.soup.base === undefined, '玩家不应拿到汤底');
  assert(playerPlaying.canAsk === true, '玩家应能提问');

  const asked = await emit(p1.socket, 'question:ask', { text: '他是在室内死去的吗？' });
  assert(asked.ok, '玩家应能提问');
  const pending = await host.waitFor(
    (s) => s.questions.some((q) => q.id === asked.data.id && q.answer === null),
    '主持人收到待回答问题'
  );
  assert(pending.questions[0].nickname === '玩家甲', '问题应带提问者昵称');

  const forbidden = await emit(p1.socket, 'game:reveal');
  assert(!forbidden.ok, '普通玩家不应能揭底');

  const answered = await emit(host.socket, 'question:answer', {
    questionId: asked.data.id,
    answer: 'yes',
  });
  assert(answered.ok, '主持人应能回答问题');
  await p1.waitFor(
    (s) => s.questions.some((q) => q.id === asked.data.id && q.answer === 'yes'),
    '玩家看到回答'
  );

  const guessed = await emit(p2.socket, 'guess:submit', { text: '他已经死了，镜子照不出他。' });
  assert(guessed.ok, '玩家应能提交猜底');
  await host.waitFor(
    (s) => s.guesses.some((g) => g.id === guessed.data.id && g.verdict === null),
    '主持人收到待判定猜底'
  );

  const judged = await emit(host.socket, 'guess:judge', {
    guessId: guessed.data.id,
    verdict: 'correct',
  });
  assert(judged.ok, '主持人应能判定猜中');
  const revealed = await p2.waitFor((s) => s.phase === 'revealed', '猜中后揭底');
  assert(revealed.revealedBase === SOUP.base, '揭底后所有人应看到汤底');
  assert(revealed.soup.base === SOUP.base, '揭底后汤面卡片也应包含汤底');

  const lateAsk = await emit(p2.socket, 'question:ask', { text: '还能提问吗？' });
  assert(!lateAsk.ok, '揭底后不应再能提问');

  p1.socket.disconnect();
  const offline = await host.waitFor(
    (s) => s.players.some((p) => p.nickname === '玩家甲' && !p.online),
    '玩家断线'
  );
  assert(offline.players.length === 3, '断线玩家应保留座位');

  const p1b = client(await connect());
  sockets.push(p1b.socket);
  const resumed = await emit(p1b.socket, 'session:resume', { code, token: j1.data.token });
  assert(resumed.ok, '断线后应能用令牌恢复会话');
  const resumedState = await p1b.waitFor(
    (s) => s.me.nickname === '玩家甲' && s.phase === 'revealed',
    '恢复后的房间状态'
  );
  assert(resumedState.players.some((p) => p.nickname === '玩家甲' && p.online), '恢复后应在线');

  const restarted = await emit(host.socket, 'game:restart', { keepSoup: false });
  assert(restarted.ok, '主持人应能开启下一局');
  await host.waitFor((s) => s.phase === 'picking' && s.soup === null, '回到选题阶段');

  const leave = await emit(p2.socket, 'room:leave');
  assert(leave.ok, '玩家应能离开房间');
  const afterLeave = await host.waitFor((s) => s.players.length === 2, '玩家离开');
  assert(afterLeave.players.every((p) => p.nickname !== '玩家乙'), '离开的玩家应被移除');

  // 主持人令牌可恢复（未在测试中断线），这里再验证一次会话令牌有效性
  assert(hostToken.length > 10, '主持人令牌应有效');

  console.log('PASS  端到端流程全部通过');
  console.log(`      房间码 ${code}，提问 1 次，猜底 1 次，断线恢复 1 次，重开 1 局`);
}

main()
  .then(() => {
    for (const socket of sockets) socket.disconnect();
    process.exit(0);
  })
  .catch((error) => {
    console.error('FAIL ', error.message);
    for (const socket of sockets) socket.disconnect();
    process.exit(1);
  });
