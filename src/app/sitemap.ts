import { type MetadataRoute } from 'next'
import { getAppUrl } from '@/lib/app-url'
import { prisma } from '@/lib/prisma'

// The Docker build has no database, so the first render lists static pages only;
// it is regenerated with singer pages at runtime, at most once an hour.
export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getAppUrl()

  // Static pages
  const staticPages = [
    { url: `${baseUrl}/`, changeFrequency: 'daily' as const, priority: 1.0 },
    { url: `${baseUrl}/explore`, changeFrequency: 'hourly' as const, priority: 0.9 },
    { url: `${baseUrl}/about`, changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${baseUrl}/privacy`, changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${baseUrl}/terms`, changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${baseUrl}/contact`, changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${baseUrl}/guides`, changeFrequency: 'weekly' as const, priority: 0.7 },
  ]

  // Dynamic singer pages (only verified singers)
  try {
     const singers = await prisma.singer.findMany({
       where: { isVerified: true },
       select: { id: true },
     })

     const singerPages = singers.map(s => ({
       url: `${baseUrl}/singer/${s.id}`,
       changeFrequency: 'weekly' as const,
       priority: 0.6,
     }))

    return [...staticPages, ...singerPages]
  } catch (error) {
    console.error('Sitemap generation error:', error)
    return staticPages
  }
}
