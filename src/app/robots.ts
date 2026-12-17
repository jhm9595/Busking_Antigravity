import { type MetadataRoute } from 'next'
import { getAppUrl } from '@/lib/app-url'

export const dynamic = 'force-static'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: 'Googlebot',
        allow: ['/'],
        disallow: ['/dashboard', '/singer/dashboard', '/singer/live', '/admin', '/api/'],
      },
      {
        userAgent: 'Mediapartners-Google',
        allow: ['/'],
      },
      {
        userAgent: 'Google-Adsbot',
        allow: ['/'],
      },
      {
        userAgent: '*',
        allow: ['/'],
        disallow: ['/dashboard', '/singer/dashboard', '/singer/live', '/admin', '/api/'],
      },
    ],
    sitemap: `${getAppUrl()}/sitemap.xml`,
  }
}
