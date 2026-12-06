import type { CSSProperties } from 'react';
import { t } from '@/i18n';
import { useReveal } from '../useReveal';

/** One featured sample project card. */
export interface InspirationProject {
  id: string;
  title: string;
  /** Small line under the title, e.g. "Designed by ArcnSync Studio". */
  subtitle: string;
  /** Image URL or an imported asset. */
  image: string;
  /** Design style tag, e.g. "Japandi". */
  styleTag: string;
  /** Floor area in m². */
  areaSize: number;
  /** Two-sentence design idea, shown over the image on hover. */
  description: string;
}

interface InspirationsSectionProps {
  projects: InspirationProject[];
}

const tag = 'rounded-full px-3 py-1 text-xs font-semibold';

/** Section 4: featured sample projects. Not links: there is no gallery page. */
export function InspirationsSection({ projects }: InspirationsSectionProps) {
  const intro = useReveal<HTMLDivElement>();
  const cards = useReveal<HTMLUListElement>();

  return (
    <section id="inspiration" className="w-full scroll-mt-16 bg-canvas px-6 py-20 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <div {...intro} className="reveal mb-10">
          <p className="text-xs font-bold uppercase tracking-widest text-brand">{t('home.inspiration.eyebrow')}</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-ink md:text-4xl">{t('home.inspiration.title')}</h2>
          <p className="mt-2 text-sm text-slate-500">{t('home.inspiration.intro')}</p>
        </div>

        <ul {...cards} className="reveal-group grid grid-cols-1 gap-7 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((project, i) => (
            <li
              key={project.id}
              style={{ '--i': i } as CSSProperties}
              className="reveal-item flex flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card"
            >
              {/* Image: hovering it shows the design idea on a frosted overlay */}
              <figure className="group/media relative h-64 overflow-hidden">
                <img
                  src={project.image}
                  alt={project.title}
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-500 group-hover/media:scale-105 motion-reduce:transition-none"
                />
                <figcaption className="absolute inset-0 flex items-end bg-stone-900/50 p-6 opacity-0 backdrop-blur-md transition-opacity duration-300 group-hover/media:opacity-100 motion-reduce:transition-none">
                  <p className="translate-y-2 text-sm leading-6 text-white opacity-0 transition duration-300 ease-out group-hover/media:translate-y-0 group-hover/media:opacity-100 group-hover/media:delay-75 motion-reduce:translate-y-0 motion-reduce:transition-none">
                    {project.description}
                  </p>
                </figcaption>
              </figure>

              <div className="flex flex-1 flex-col justify-between p-6">
                <div>
                  <div className="mb-3.5 flex items-center gap-2">
                    <span className={`${tag} bg-sand-100 text-ink`}>{project.styleTag}</span>
                    <span className={`${tag} bg-slate-100 text-slate-600`}>{project.areaSize} m²</span>
                  </div>
                  <h3 className="mb-1 text-lg font-bold text-ink">{project.title}</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">{project.subtitle}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default InspirationsSection;
