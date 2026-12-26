/* Inline icon set — stroke icons on a 24px grid, sized by CSS.
   Kept as strings so page templates stay plain template literals. */

const P = (paths, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra ? ` ${extra}` : ''}>${paths}</svg>`;

export const icons = {
  home: P('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.6V21h14V9.6"/><path d="M9.5 21v-6h5v6"/>'),
  history: P('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v4h4"/><path d="M12 7.5V12l3 2"/>'),
  lists: P('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3.5 6h.01"/><path d="M3.5 12h.01"/><path d="M3.5 18h.01"/>'),
  compass: P('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13.8 13.8 8.5 15.5l1.7-5.3z"/>'),
  chart: P('<path d="M3 3v16.5a1.5 1.5 0 0 0 1.5 1.5H21"/><path d="M7.5 15.5 11 11l3 2.6 4.5-5.6"/>'),
  tv: P('<rect x="2.5" y="6.5" width="19" height="12.5" rx="2.5"/><path d="M8 3.5 12 6.5l4-3"/>'),
  film: P('<rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M7.5 4v16M16.5 4v16M2.5 12h19M2.5 8h5M2.5 16h5M16.5 8h5M16.5 16h5"/>'),
  calendar: P('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  settings: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 14.5a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.04 1.56V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.05H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1.05 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.05z"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
  play: P('<path d="M6.5 4.6 19 12 6.5 19.4z" fill="currentColor" stroke-linejoin="round"/>'),
  playCircle: P('<circle cx="12" cy="12" r="9"/><path d="M10 8.5 16 12l-6 3.5z" fill="currentColor"/>'),
  check: P('<path d="m4.5 12.5 5 5 10-11"/>'),
  checkCircle: P('<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.7 2.8L16 9.5"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  more: P('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.2"/>'),
  library: P('<path d="M5 4v16M10 4v16"/><path d="m14.5 4.8 5 14.6"/>'),
  book: P('<path d="M5 19.5V5a1.5 1.5 0 0 1 1.5-1.5H19v14H6.5A1.5 1.5 0 0 0 5 19a1.5 1.5 0 0 0 1.5 1.5H19"/>'),
  minus: P('<path d="M5 12h14"/>'),
  close: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  star: P('<path d="m12 3.6 2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 17l-5.25 2.75 1-5.85L3.5 9.75l5.9-.85z"/>'),
  starFill: P('<path d="m12 3.6 2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 17l-5.25 2.75 1-5.85L3.5 9.75l5.9-.85z" fill="currentColor"/>'),
  bookmark: P('<path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4-6.5 4v-16a1 1 0 0 1 1-1z"/>'),
  image: P('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.7" cy="10" r="1.6"/><path d="m4 17.5 4.8-4.6a2 2 0 0 1 2.7 0l3 2.9m0 0 1.5-1.4a2 2 0 0 1 2.7 0l2.3 2.2"/>'),
  edit: P('<path d="M4 20h4l10.5-10.5a2.4 2.4 0 0 0-3.4-3.4L4.6 16.6z"/><path d="m14.5 6.5 3 3"/>'),
  trash: P('<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l1 13h9l1-13"/>'),
  power: P('<path d="M12 3.5v8"/><path d="M7.2 6.6a8 8 0 1 0 9.6 0"/>'),
  sun: P('<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.2M12 19.8V22M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2 12h2.2M19.8 12H22M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/>'),
  moon: P('<path d="M20.5 13.3A8.5 8.5 0 1 1 10.7 3.5a6.8 6.8 0 0 0 9.8 9.8z"/>'),
  chevLeft: P('<path d="m14.5 5.5-7 6.5 7 6.5"/>'),
  chevRight: P('<path d="m9.5 5.5 7 6.5-7 6.5"/>'),
  chevDown: P('<path d="m6 9.5 6 6 6-6"/>'),
  arrowRight: P('<path d="M4.5 12h15"/><path d="m13.5 6 6 6-6 6"/>'),
  external: P('<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7.5A1.5 1.5 0 0 1 5 6h4.5"/>'),
  refresh: P('<path d="M20.5 11a8.5 8.5 0 0 0-14.8-4.6L3 9"/><path d="M3.5 13a8.5 8.5 0 0 0 14.8 4.6L21 15"/><path d="M3 4v5h5M21 20v-5h-5"/>'),
  download: P('<path d="M12 3.5v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 19.5h16"/>'),
  upload: P('<path d="M12 20.5v-11"/><path d="M7.5 13.5 12 9l4.5 4.5"/><path d="M4 4.5h16"/>'),
  link: P('<path d="M10.5 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 1 0-5.7-5.7l-1.6 1.6"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0L5 13.3a4 4 0 1 0 5.7 5.7l1.6-1.6"/>'),
  clock: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 1.9"/>'),
  flame: P('<path d="M12 3s5.5 4 5.5 9a5.5 5.5 0 0 1-11 0c0-1.8.9-3.3 1.8-4.3 0 1.6.9 2.6 1.9 2.6 1.4 0 1.8-1.9 1.8-7.3z"/>'),
  users: P('<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16.5 5.3a3.5 3.5 0 0 1 0 6.6"/><path d="M18 20h3.5a5.6 5.6 0 0 0-3.8-5.3"/>'),
  grid: P('<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>'),
  filter: P('<path d="M3.5 5.5h17l-6.6 7.6V19l-3.8 2v-7.9z"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6h.01"/>'),
  alert: P('<path d="M12 3.8 21 19.5H3z"/><path d="M12 9.5V14"/><path d="M12 17h.01"/>'),
  note: P('<path d="M5 3.5h9.5L19 8v12.5H5z"/><path d="M14 3.5V8h5"/><path d="M8.5 13h7M8.5 16.5h4.5"/>'),
  archive: P('<rect x="3" y="4" width="18" height="4.5" rx="1.3"/><path d="M4.5 8.5V20h15V8.5"/><path d="M10 12.5h4"/>'),
  ban: P('<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>'),
  eye: P('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  sparkle: P('<path d="M12 3.2 13.8 9l5.8 1.8-5.8 1.8L12 18.4l-1.8-5.8L4.4 10.8 10.2 9z"/><path d="M18.5 3v3M20 4.5h-3"/>'),
  command: P('<path d="M6 3.5A2.5 2.5 0 1 1 8.5 6v12A2.5 2.5 0 1 1 6 20.5"/><path d="M18 3.5A2.5 2.5 0 1 0 15.5 6v12a2.5 2.5 0 1 0 2.5 2.5"/>'),
  layers: P('<path d="m12 3 9 4.7-9 4.7-9-4.7z"/><path d="m3 12.5 9 4.7 9-4.7"/><path d="m3 17 9 4.7L21 17"/>'),
  trophy: P('<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 5.5H5a2.5 2.5 0 0 0 2.5 4.4M16.5 5.5H19a2.5 2.5 0 0 1-2.5 4.4"/><path d="M12 13.5V17M8.5 20.5h7"/>'),
};

export const icon = (name, extra = '') => {
  const svg = icons[name] || icons.info;
  return extra ? svg.replace('<svg ', `<svg ${extra} `) : svg;
};
