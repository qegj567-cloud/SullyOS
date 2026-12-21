const solo = { kind: 'motion', participants: 1, category: 'christmas' } as const;

export const christmasMotions = [
  { ...solo, id: 'christmas-curtsy', label: '圣夜行礼', duration: 4.5, defaultTime: 2.25 },
  { ...solo, id: 'christmas-gift', label: '双手送礼', duration: 5.1, defaultTime: 2.65 },
  { ...solo, id: 'christmas-snow', label: '掌心初雪', duration: 5.6, defaultTime: 3.25 },
];

export function isChristmasMotion(id: string) {
  return christmasMotions.some(motion => motion.id === id);
}
