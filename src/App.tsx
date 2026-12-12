import { useState } from 'react';
import { useDayState } from './state/useDayState';
import { CameraView } from './views/CameraView';
import { FamilyView } from './views/FamilyView';
import { SeniorView } from './views/SeniorView';

export function App() {
  const store = useDayState();
  const [view, setView] = useState<'senior' | 'family' | 'camera'>('senior');
  // Show the full-screen photo screensaver on first open, but stay awake when returning from Family or Camera.
  const [startAwake, setStartAwake] = useState(false);

  const returnToSenior = () => {
    setStartAwake(true);
    setView('senior');
  };

  if (view === 'family') return <FamilyView store={store} onClose={returnToSenior} />;
  if (view === 'camera') return <CameraView seniorName={store.state.seniorName} onClose={returnToSenior} />;

  return (
    <SeniorView
      seniorName={store.state.seniorName}
      getState={store.getState}
      recordCheckIn={store.recordCheckIn}
      onOpenFamily={() => setView('family')}
      onOpenCamera={() => setView('camera')}
      initialAwake={startAwake}
    />
  );
}
