import { t } from '@/i18n';
import minimalistKitchen from '@/assets/minimalist-kitchen.jpg';
import type { InspirationProject } from './components/InspirationsSection';

const subtitle = t('home.inspiration.designedBy', { name: t('home.inspiration.studio') });

/** Featured sample projects on the home page; copy in home.inspiration.<key>. */
export const SAMPLE_PROJECTS: InspirationProject[] = [
  {
    id: 'minimalist',
    title: t('home.inspiration.minimalist.title'),
    subtitle,
    image: minimalistKitchen,
    styleTag: t('home.inspiration.minimalist.style'),
    areaSize: 35,
    description: t('home.inspiration.minimalist.description'),
  },
  {
    id: 'japandi',
    title: t('home.inspiration.japandi.title'),
    subtitle,
    image: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?q=80&w=800&auto=format&fit=crop',
    styleTag: t('home.inspiration.japandi.style'),
    areaSize: 42,
    description: t('home.inspiration.japandi.description'),
  },
  {
    id: 'modern',
    title: t('home.inspiration.modern.title'),
    subtitle,
    image: 'https://images.unsplash.com/photo-1524758631624-e2822e304c36?q=80&w=800&auto=format&fit=crop',
    styleTag: t('home.inspiration.modern.style'),
    areaSize: 18,
    description: t('home.inspiration.modern.description'),
  },
];
