import { useState } from 'react';
import { useDayState } from './state/useDayState';
import { CameraView } from './views/CameraView';
import { FamilyView } from './views/FamilyView';
import { SeniorView } from './views/SeniorView';

export function App() {
  const store = useDayState();
  const [view, setView] = useState<'senior' | 'family' | 'camera'>('senior');

  if (view === 'family') return <FamilyView store={store} onClose={() => setView('senior')} />;
  if (view === 'camera') return <CameraView onClose={() => setView('senior')} />;

  return (
    <SeniorView
      seniorName={store.state.seniorName}
      getState={store.getState}
      recordCheckIn={store.recordCheckIn}
      onOpenFamily={() => setView('family')}
      onOpenCamera={() => setView('camera')}
    />
  );
}
