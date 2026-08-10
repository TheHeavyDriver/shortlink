import { useState } from 'react';
import { CreateForm } from '../components/CreateForm';
import { LinkList } from '../components/LinkList';

export function HomePage() {
  // Bumped after every successful create so the list reflects the new link.
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="page">
      <CreateForm onCreated={() => setRefreshKey((k) => k + 1)} />
      <LinkList refreshKey={refreshKey} />
    </div>
  );
}