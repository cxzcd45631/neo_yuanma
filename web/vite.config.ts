import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: mode === 'standalone' ? false : 'public',
  plugins:
    mode === 'standalone'
      ? [
          {
            name: 'omit-install-manifest',
            transformIndexHtml(html: string) {
              return html.replace(/<link rel="manifest"[^>]*>/, '')
            },
          },
          viteSingleFile(),
        ]
      : [],
  server: {
    fs: {
      allow: ['.', '../img', '../assets/sounds', '../companion_100x77.png'],
    },
  },
}))
