import type { Metadata } from 'next';

import { Projection } from './projection';

export const metadata: Metadata = { title: 'Direct' };

/**
 * Dashboard en direct d'un tournoi (#51), à projeter : sans en-tête du site, en gros caractères,
 * mis à jour tout seul.
 */
export default async function ProjectionPage({
  params,
}: PageProps<'/tournois/voir/[slug]/direct'>) {
  const { slug } = await params;
  return <Projection slug={slug} />;
}
