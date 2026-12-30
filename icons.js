const PATHS = {plus:'<path d="M12 5v14M5 12h14"/>',
  back:'<path d="M15 5l-7 7 7 7"/>',
  x:'<path d="M6 6l12 12M18 6L6 18"/>',
  ok:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
  tick:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  due:'<path d="M7 4h10v16l-5-4-5 4z"/>',
  off:'<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
  warn:'<path d="M12 4L2.8 20h18.4z"/><path d="M12 10v4.5M12 17.3v.1"/>',
  copy:'<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>',
  dots:'<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>',
  share:'<path d="M12 15V3.5M8 7l4-3.5L16 7M7 10.5H5.5v10h13v-10H17"/>'};

export const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
