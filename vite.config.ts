import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'netlify-public-cache',
      apply: 'build',
      generateBundle(_, bundle) {
        // Exact paths prevent SPA fallbacks for obsolete assets being cached for a year.
        const rules: string[] = []
        const cache = (path: string, policy: string) =>
          rules.push('/' + path + '\n  Cache-Control: ' + policy)

        for (const file of Object.keys(bundle)) {
          if (/^assets\/[\w.-]+-[\w-]{8,}\.(js|css)$/.test(file))
            cache(file, 'public, max-age=31536000, immutable')
        }
        for (const file of [
          'prime-monogram.webp', 'prime-logo.webp', 'prime-logo-dark.jpg',
          'prime-email-logo.png', 'prime-pass.png', 'prime-plus.png', 'prime-plus-duo.png',
          'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/prime-pass-192.png',
          'icons/prime-pass-512.png', 'icons/prime-pass-maskable-512.png',
        ]) cache(file, 'public, max-age=86400')

        for (const path of ['', 'index.html', 'souscription', 'souscription/', 'carte', 'carte/', 'sw.js', 'manifest.webmanifest'])
          cache(path, 'private, no-store')

        this.emitFile({ type: 'asset', fileName: '_headers', source: rules.join('\n') + '\n' })
      },
    },
  ],
})
