import { useEffect } from 'react';
import Home from './components/Home';
import Room from './components/Room';
import Toasts from './components/Toasts';
import { useApp } from './store';

export default function App() {
  const screen = useApp((s) => s.screen);
  const init = useApp((s) => s.init);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="app">
      <div className="backdrop" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="grain" />
      </div>
      {screen === 'home' ? <Home /> : <Room />}
      <Toasts />
    </div>
  );
}
