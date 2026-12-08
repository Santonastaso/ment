import { createContext, useContext, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { useT } from '../i18n/index.jsx';
import { Button } from './ui/button.jsx';

const query = '(max-width: 700px)';
export function usePhoneLayout() {
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setPhone(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return phone;
}

export const MobileNavigationContext = createContext(null);

export function MobileNavigationButton() {
  const navigation = useContext(MobileNavigationContext);
  const { t } = useT();
  return navigation ? (
    <Button type="button" variant="ghost" size="icon" className="mobile-nav-trigger"
      aria-label={t('nav.openNavigation')} aria-controls="app-sidebar" aria-expanded={navigation.open}
      onClick={event => navigation.show(event.currentTarget)}>
      <Menu aria-hidden="true" />
    </Button>
  ) : null;
}
