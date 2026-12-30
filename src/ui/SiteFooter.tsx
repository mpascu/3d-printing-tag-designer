import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../i18n';
import { pathForLanguage } from '../i18n/languages';

/** The small print: what is done with a visitor's data, and where the code is. */
export function SiteFooter({ className }: { className: string }) {
  const { t } = useTranslation();
  return (
    <footer className={className}>
      <a href={pathForLanguage(currentLanguage(), import.meta.env.BASE_URL, 'privacy')}>{t('privacy.link')}</a>
      <a href="https://github.com/mpascu/3d-printing-tag-designer" target="_blank" rel="noreferrer noopener">
        {t('topbar.github')}
      </a>
    </footer>
  );
}
