export const TYPE_COLORS: Record<string, [string, string]> = {
  Sight: ['#DCE2F3', '#2E3F75'],
  Restaurant: ['#F9DCC6', '#7A3510'],
  'Café': ['#EBDDCB', '#5A3B1E'],
  Show: ['#EAD6E8', '#5E2A55'],
  Bar: ['#F6D3D3', '#7A2020'],
  Market: ['#F6E3A6', '#5E4A0F'],
  Museum: ['#E7EFC8', '#3F4622'],
  Park: ['#DDEBC9', '#34461C'],
  Other: ['#E4E0D6', '#3A3A30'],
};

export const FILTERS: [string, string][] = [
  ['All', 'All'], ['Sight', 'Sights'], ['Restaurant', 'Restaurants'], ['Café', 'Cafés'], ['Museum', 'Museums'],
  ['Market', 'Markets'], ['Park', 'Parks'], ['Bar', 'Bars'], ['Show', 'Shows'],
];

export const SLOT_COLORS = ['#CBD183', '#EFCE7B', '#F8CABA', '#D3C2CD', '#E1903E', '#9AA8D6'];

export function chipStyle(type: string) {
  const [bg, fg] = TYPE_COLORS[type] || TYPE_COLORS.Other;
  return `background:${bg};color:${fg}`;
}

export function stars(n: number) {
  if (!n) return '';
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
}

export function formatDate(iso: string) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
