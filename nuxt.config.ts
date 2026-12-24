// https://nuxt.com/docs/api/configuration/nuxt-config

// A browser that opens the live site needs klive.dev at once: the site's first request goes there. Only in
// a production build, and never in one made for tests (KM_TEST_BUILD=1): a test cannot intercept it.
const preconnectToApi = process.env.NODE_ENV === 'production' && !process.env.KM_TEST_BUILD;

export default defineNuxtConfig({
  compatibilityDate: '2024-04-03',
  devtools: { enabled: true },
  ssr: true,
  nitro: {
    experimental: {
      websocket: true
    }
  },
  experimental: {
    defaults: {
      nuxtLink: {
        // By default every link on screen fetches and runs its page's code at once, 160 files at the first
        // load. Here pointing at one does; plugins/preload-pages.client.ts loads the rest one at a time.
        prefetchOn: { visibility: false, interaction: true },
      },
    },
  },
  routeRules: {
    '/': {prerender: true},
    '/administration/**': {ssr: false}, // Disable SSR for admin routes
    '/admin': {ssr: false}, // Live console: polled, teleported layers, per-browser preferences
    '/dashboard': {ssr: false}, // Disable SSR for dashboard to avoid hydration issues
    '/profilepage': {ssr: false}, // Disable SSR for profilepage
    '/account': {ssr: false}, // Your sessions and permissions: client-driven, never cached HTML
    '/omnidefence': {ssr: false}, // Live security console is client-driven
    '/omniscience': {ssr: false}, // Client-fetched behind auth, live stream, browser time zones
    '/omniscience/**': {ssr: false},
    '/kliveagent': {ssr: false}, // Live agent console: long-polled runs, talk mode, per-browser layout
    '/klivecloud': {ssr: false}, // The drive: authenticated thumbnails, tickets, drag and drop, per-browser layout
    '/klivetech': {ssr: false}, // Telemetry needs WebSocket, object URLs and ResizeObserver
    '/schemery/omnitumblr': {ssr: false}, // Authenticated blob previews, popups and local-time rendering
    '/schemery/omnitumblr/**': {ssr: false},
    '/schemery/memescraper': {ssr: false}, // Live console: authenticated thumbnails and video blobs, per-browser layout
    '/schemery/memescraper/**': {ssr: false},
    '/schemery/omniblox': {ssr: false}, // Authenticated renders and media are fetched as blobs
    '/schemery/omniblox/**': {ssr: false},
    '/omnitrader': {ssr: false}, // Terminal: client-fetched behind auth, persisted per-browser layout, live charts
    '/omnitrader/**': {ssr: false},
    // Projects became Demiurge: old /projects links (Discord, bookmarks) keep landing.
    '/projects': {redirect: {to: '/demiurge', statusCode: 301}},
    '/projects/**': {redirect: {to: '/demiurge/**', statusCode: 301}},
    '/*': {cors: true},
  },
  vite: {
    // Pre-bundled so the first chart or editor does not trigger a dev-server re-optimise and reload.
    optimizeDeps: {
      include: ['chart.js/auto', 'lightweight-charts', '@codemirror/state', '@codemirror/view', '@codemirror/commands', '@codemirror/language',
        '@codemirror/legacy-modes/mode/clike', '@codemirror/autocomplete', '@codemirror/lint', '@codemirror/search', '@lezer/highlight',
        'markdown-it', 'highlight.js/lib/common', 'highlight.js'],
    },
    build: {
      // A font inside the stylesheet is sent to everyone; as a file, only to pages with its characters.
      assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
    },
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: '@use "~/assets/scss/_colors.scss" as *;'
        }
      }
    }
  },
  app: {
    head: {
      title: 'Klives Management',
      meta: [
        { name: 'A website for Klives to manage all his amazing inventions', content: "Klives's amazing website." }
      ],
      link: preconnectToApi ? [{ rel: 'preconnect', href: 'https://klive.dev', crossorigin: '' }] : [],
    },
    layoutTransition: { name: 'layout', mode: 'out-in' },
    pageTransition: { name: 'page', mode: 'out-in' },
  },
  css: ['~/assets/scss/main.scss',
    '~/assets/scss/button.scss',
    '~/assets/scss/inputbox.scss',
    '~/assets/scss/navbar.scss',
    '~/assets/scss/klivetech-os.scss',
    '~/assets/scss/omnitrader-os.scss',
    '~/assets/scss/omnitrader-terminal.scss',
    '~/assets/scss/klivechat.scss',
    '~/assets/scss/access-ui.scss'],
  modules: [],
  // Playwright writes videos, traces and screenshots into the project while tests run; without
  // this, every new artifact makes the dev server regenerate its templates mid-test.
  // .claude holds whole checkouts of this site (worktrees, with their own test results): watching
  // them put a file watcher on some 11,000 more files, and the dev server sat at "Starting Nuxt"
  // for over ten minutes before it answered anything.
  ignore: ['test-results/**', 'playwright-report/**', '.claude/**'],
})
