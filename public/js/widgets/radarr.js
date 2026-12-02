import { makeRenderer } from './_arr-view.js';
import { t } from '../i18n.js';

export const render = makeRenderer({ none: t('No upcoming movies'), soon: t('Movies this fortnight') });
