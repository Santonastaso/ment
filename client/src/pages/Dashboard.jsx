import { useAuth } from '../context/AuthContext.jsx';
import { useT } from '../i18n/index.jsx';
import DiscoveryFlow from '../components/discovery/DiscoveryFlow.jsx';
import TesterJourney, { isTester } from '../components/TesterJourney.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const { lang } = useT();
  return <>
    {isTester(user?.id) && <TesterJourney userId={user.id} lang={lang} />}
    <DiscoveryFlow />
  </>;
}
