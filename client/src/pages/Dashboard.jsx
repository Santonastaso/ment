import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import DiscoveryFlow from '../components/discovery/DiscoveryFlow.jsx';

const sprintEightTesters = new Set([
  '29ca4fa4-fa60-4693-b100-1910efd45f09',
  '04c047eb-aa6c-43f4-bc54-c18e84e2f88e',
]);

// These shortcuts use ordinary app routes and permissions. The two testers
// already share a completed meeting and a past meeting needing reflection.
export default function Dashboard() {
  const { user } = useAuth();

  return <>
    {sprintEightTesters.has(user?.id) && <section className="mx-auto mb-6 max-w-4xl rounded-[var(--panel-radius)] border border-[var(--border)] bg-[var(--card)] p-4" aria-label="Sprint 8 test flows">
      <h2 className="font-semibold">Sprint 8 test flows</h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">Use your normal account to check each flow. Changes you make here are real.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/explorer">Send a new invitation</Link>
        {user.id === '04c047eb-aa6c-43f4-bc54-c18e84e2f88e' && <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/conversations?session=119">Meeting needing reflection</Link>}
        <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/conversations?session=110">Completed meeting and chat cleanup</Link>
        <Link className="inline-flex rounded-[var(--control-radius)] border border-[var(--border)] px-3 py-2 text-sm" to="/groups">Create and manage a group</Link>
      </div>
    </section>}
    <DiscoveryFlow />
  </>;
}
