import { useEffect, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { connected } from '../backend/mode';
import { brand, logoDataUri } from '../brand';
import { currentLanguage } from '../i18n';
import { formatDate } from '../i18n/format';
import { pathForLanguage } from '../i18n/languages';
import { STORED } from '../state/stored';
import { useStore } from '../state/store';
import { LanguageMenu } from './LanguageMenu';

/** The day the page last changed what it says. Move it on whenever its meaning changes. */
const UPDATED = '2027-01-01';
/** Whether this build sends analytics: the same test as the one that starts them in `src/main.tsx`. */
const analytics = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
/** Whether this build loads the Google tag: the same test as the one that puts it in the page in `vite.config.ts`. */
const ads = Boolean(import.meta.env.VITE_GOOGLE_TAG_ID);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/**
 * The privacy and cookies page, at an address of its own in every language
 * (`/privacy/`, `/de/privacy/`). It says what this build does and no more: a
 * static build has no section about accounts, and a build without analytics
 * says there are none. Whoever changes what the app stores or sends changes
 * this page with it.
 */
export default function PrivacyPage() {
  const { t } = useTranslation();
  const theme = useStore((s) => s.theme);
  const home = pathForLanguage(currentLanguage(), import.meta.env.BASE_URL);
  const stored = STORED.filter((item) => connected || !item.connected);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="policy-page">
      <header className="topbar">
        <a className="brandmark" href={home}>
          <img className="logo" src={logoDataUri(brand.palette[theme])} alt="" width={40} height={40} />
          <div>
            <p className="brand-name">{brand.name}</p>
            <p className="tagline">{t('brand.tagline')}</p>
          </div>
        </a>
        <div className="topbar-actions">
          <a className="ghost" href={home} aria-label={t('privacy.back')} title={t('privacy.back')}>
            <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13 8H3m0 0 4-4M3 8l4 4" />
            </svg>
            <span className="ghost-label">{t('privacy.back')}</span>
          </a>
          <LanguageMenu />
        </div>
      </header>

      <main className="policy">
        <div className="policy-head">
          <h1>{t('privacy.title')}</h1>
          <p className="hint">{t('privacy.updated', { date: formatDate(UPDATED, { dateStyle: 'long', timeZone: 'UTC' }) })}</p>
        </div>

        <section>
          <p>
            {t('privacy.intro.local', { name: brand.name })} {t(connected ? 'privacy.intro.online' : 'privacy.intro.static')} {analytics && t('privacy.intro.recorded')}
          </p>
        </section>

        <Section title={t('privacy.who.title')}>
          <p>
            <Trans
              i18nKey="privacy.who.body"
              values={{ name: brand.name, operator: brand.operator, email: brand.contactEmail }}
              components={{ a: <a href={`mailto:${brand.contactEmail}`} /> }}
            />
          </p>
        </Section>

        <Section title={t('privacy.device.title')}>
          <p>{t('privacy.device.intro')}</p>
          <dl className="policy-stored">
            {stored.map((item) => (
              <div key={item.key}>
                <dt>
                  <code>{item.key}</code>
                </dt>
                <dd>{t(`privacy.device.items.${item.what}`)}</dd>
              </div>
            ))}
          </dl>
          <p>{t('privacy.device.clear')}</p>
        </Section>

        {/* "None" also says there are no cookies, which the Google tag would make untrue. */}
        {(analytics || !ads) && (
          <Section title={t('privacy.analytics.title')}>
            {analytics ? (
              <>
                <p>{t('privacy.analytics.what')}</p>
                <p>{t('privacy.analytics.replay')}</p>
                <p>
                  <Trans i18nKey="privacy.analytics.cookie" components={{ code: <code /> }} />
                </p>
                <p>{t('privacy.analytics.limits')}</p>
                <p>{t('privacy.analytics.refuse')}</p>
              </>
            ) : (
              <p>{t('privacy.analytics.none')}</p>
            )}
          </Section>
        )}

        {ads && (
          <Section title={t('privacy.ads.title')}>
            <p>{t('privacy.ads.what')}</p>
            <p>
              <Trans i18nKey="privacy.ads.cookie" components={{ code: <code /> }} />
            </p>
          </Section>
        )}

        {connected && (
          <>
            <Section title={t('privacy.online.title')}>
              <p>{t('privacy.online.anonymous')}</p>
              <ul>
                <li>{t('privacy.online.designs')}</li>
                <li>{t('privacy.online.share')}</li>
                <li>{t('privacy.online.gallery')}</li>
                <li>{t('privacy.online.ai')}</li>
                <li>{t('privacy.online.photo')}</li>
                <li>{t('privacy.online.account')}</li>
              </ul>
            </Section>

            <Section title={t('privacy.where.title')}>
              <p>{t('privacy.where.body')}</p>
            </Section>

            <Section title={t('privacy.keep.title')}>
              <ul>
                <li>{t('privacy.keep.anonymous')}</li>
                <li>{t('privacy.keep.ai')}</li>
                <li>{t('privacy.keep.gallery')}</li>
                <li>{t('privacy.keep.account')}</li>
                <li>{t('privacy.keep.stats')}</li>
              </ul>
            </Section>
          </>
        )}

        {/* A build that collects nothing has no uses to give reasons for, and holds nothing to ask for. */}
        {(connected || analytics) && (
          <>
            <Section title={t('privacy.why.title')}>
              <p>{t('privacy.why.intro')}</p>
              <ul>
                {connected && <li>{t('privacy.why.service')}</li>}
                {connected && <li>{t('privacy.why.protect')}</li>}
                {analytics && <li>{t('privacy.why.improve')}</li>}
              </ul>
            </Section>

            <Section title={t('privacy.rights.title')}>
              <p>{t('privacy.rights.body')}</p>
              {connected && <p>{t('privacy.rights.delete')}</p>}
            </Section>
          </>
        )}

        <Section title={t('privacy.changes.title')}>
          <p>{t('privacy.changes.body')}</p>
        </Section>
      </main>
    </div>
  );
}
