/** The line icons the pages share, on a grid of 16. */
const LINES = {
  heart: 'M8 13.6 2.9 8.5a3.3 3.3 0 0 1 4.7-4.7l.4.5.4-.5a3.3 3.3 0 0 1 4.7 4.7Z',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM10.4 10.4l3.4 3.4',
  close: 'M4 4l8 8M12 4l-8 8',
  arrow: 'M3 8h10M9 4l4 4-4 4',
  back: 'M13 8H3M7 4 3 8l4 4',
  send: 'M8 13V3M4 7l4-4 4 4',
  image: 'M2.5 3.5h11v9h-11ZM3 11l3-3 2.4 2.4L10.5 8.5l3 3M6 6.5v.01',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c2.2 1.8 2.2 10.2 0 12M8 2c-2.2 1.8-2.2 10.2 0 12',
  plus: 'M8 3v10M3 8h10',
} as const;
const SPARKLE = 'M6.5 1.5l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7L1.5 6.5l3.7-1.3ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z';

export function Icon({ name, solid = name === 'sparkle' }: { name: keyof typeof LINES | 'sparkle'; solid?: boolean }) {
  return (
    <svg className={solid ? 'icon icon-solid' : 'icon icon-stroke'} viewBox="0 0 16 16" aria-hidden="true">
      <path d={name === 'sparkle' ? SPARKLE : LINES[name]} />
    </svg>
  );
}
