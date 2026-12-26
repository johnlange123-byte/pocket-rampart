// Single unified 16px stroke-1.5 line icon set (zero emojis)

const BASE = 'width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

export const ICONS = Object.freeze({
  clock: `<svg ${BASE}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  supply: `<svg ${BASE}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>`,
  shield: `<svg ${BASE}><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/></svg>`,
  ballista: `<svg ${BASE}><path d="M4 12h16M14 5l6 7-6 7M7 8c-2 2.5-2 5.5 0 8"/></svg>`,
  catapult: `<svg ${BASE}><path d="M4 19h16M7 19l5-10 6 4M17 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>`,
  barracks: `<svg ${BASE}><path d="M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5"/></svg>`,
  hammer: `<svg ${BASE}><path d="M13 4l7 7-2.5 2.5-7-7L13 4z"/><path d="M13 9L4.5 17.5a1.5 1.5 0 0 0 2.1 2.1L15 11"/></svg>`,
  pause: `<svg ${BASE}><path d="M8 5v14M16 5v14"/></svg>`,
  play: `<svg ${BASE}><path d="M7 5l12 7-12 7V5z"/></svg>`,
  vibrate: `<svg ${BASE}><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M3 8v8M21 8v8"/></svg>`,
  info: `<svg ${BASE}><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>`,
  close: `<svg ${BASE}><path d="M6 6l12 12M18 6L6 18"/></svg>`
});
