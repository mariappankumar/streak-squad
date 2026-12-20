// Personas: each person picks one. It re-skins THEIR app and how everyone sees their avatar, colours and level titles.
const base = ['Couch Potato', 'Rookie', 'Hustler', 'Grinder', 'Machine', 'Beast', 'Legend', 'Mythic'];

export const THEMES = {
  classic: { n: 'Classic', e: '🔥', ac: '#b7f542', on: '#10160a', bg: '#0a0c0f', s1: '#12161b', s2: '#1a2027', s3: '#232b34', line: '#2a323c',
    av: ['🦊', '🐼', '🦁', '🐯', '🐸', '🦄', '🐙', '🦉'], titles: base,
    w: { streak: 'day streak', perfect: 'Perfect day! 💯', win: 'You crushed today', habits: 'Today’s habits' } },
  batman: { n: 'Dark Knight', e: '🦇', ac: '#f5c518', on: '#0a0a0a', bg: '#06070a', s1: '#0e1015', s2: '#161922', s3: '#1f232e', line: '#262b38',
    av: ['🦇', '🌃', '🕵️', '🥷', '🦉', '🌑', '🃏', '🦹'],
    titles: ['Street Rookie', 'Night Watcher', 'Vigilante', 'Detective', 'Caped Crusader', 'Dark Knight', 'Guardian of the City', 'Legend of the Night'],
    w: { streak: 'night watch', perfect: 'The city sleeps safe 🦇', win: 'Mission complete', habits: 'Tonight’s missions' } },
  spider: { n: 'Web Slinger', e: '🕷️', ac: '#ff3b4e', on: '#ffffff', bg: '#070a14', s1: '#0e1424', s2: '#161d33', s3: '#1f2842', line: '#27325a',
    av: ['🕷️', '🕸️', '🦸', '🏙️', '🧗', '🔴', '⚡', '🦂'],
    titles: ['Rookie Swinger', 'Web Spinner', 'Wall Crawler', 'Friendly Neighbour', 'Spider Sense', 'Web Master', 'Multiverse Hero', 'Amazing Legend'],
    w: { streak: 'web streak', perfect: 'Great power, great day! 🕷️', win: 'Swing complete', habits: 'Today’s swings' } },
  armor: { n: 'Armored Genius', e: '🤖', ac: '#ffa41b', on: '#1a1100', bg: '#0d0807', s1: '#170f0d', s2: '#221715', s3: '#2e201c', line: '#3a2924',
    av: ['🤖', '🦾', '⚙️', '🔧', '🚀', '💡', '🛠️', '🔋'],
    titles: ['Garage Tinkerer', 'Prototype', 'Mark I', 'Mark V', 'Mark XX', 'Arc Reactor', 'Genius Billionaire', 'Legendary Armor'],
    w: { streak: 'power streak', perfect: 'Systems at 100% ⚡', win: 'Upgrade installed', habits: 'Today’s upgrades' } },
  amazon: { n: 'Warrior Princess', e: '⚔️', ac: '#4cc9f0', on: '#04141c', bg: '#070a14', s1: '#0f1426', s2: '#171e38', s3: '#212a4b', line: '#2b3663',
    av: ['⚔️', '🛡️', '🏹', '👸', '🦅', '🌟', '🔱', '🐎'],
    titles: ['Initiate', 'Shield Bearer', 'Warrior', 'Champion', 'Lasso Bearer', 'Warrior Princess', 'Immortal', 'Goddess of War'],
    w: { streak: 'battle streak', perfect: 'Victory is yours! ⚔️', win: 'Battle won', habits: 'Today’s battles' } },
  giant: { n: 'Gamma Giant', e: '💚', ac: '#a66bff', on: '#ffffff', bg: '#070c08', s1: '#0e1710', s2: '#152119', s3: '#1d2d22', line: '#274030',
    av: ['💚', '💪', '🦍', '🥦', '🌋', '🪨', '😤', '🐊'],
    titles: ['Calm Scientist', 'Getting Angry', 'Big Guy', 'Smasher', 'Gamma Brute', 'Green Giant', 'Strongest There Is', 'Gamma Legend'],
    w: { streak: 'rage streak', perfect: 'HULK SMASH today! 💚', win: 'Smash complete', habits: 'Today’s smashes' } },
  ninja: { n: 'Shadow Ninja', e: '🥷', ac: '#ff7a1a', on: '#150a00', bg: '#0a0a0a', s1: '#131313', s2: '#1c1c1c', s3: '#262626', line: '#303030',
    av: ['🥷', '🗡️', '🍥', '🌀', '🐸', '🔥', '🌕', '🏯'],
    titles: ['Academy Student', 'Genin', 'Chunin', 'Jonin', 'Anbu', 'Shadow Master', 'Hokage', 'Ninja Legend'],
    w: { streak: 'chakra streak', perfect: 'Believe it — perfect! 🌀', win: 'Jutsu complete', habits: 'Today’s training' } },
  wizard: { n: 'Wizard', e: '🧙', ac: '#ffd84d', on: '#1a1300', bg: '#0b0713', s1: '#140e22', s2: '#1d1530', s3: '#291d42', line: '#38295a',
    av: ['🧙', '🔮', '📜', '🦉', '🪄', '⚡', '🐉', '🏰'],
    titles: ['Muggle', 'First-Year', 'Apprentice', 'Spellcaster', 'Enchanter', 'Wizard', 'Archmage', 'Legendary Sorcerer'],
    w: { streak: 'spell streak', perfect: 'Magical day! 🪄', win: 'Spell cast', habits: 'Today’s spells' } },
  zen: { n: 'Zen Master', e: '🧘', ac: '#2ee6c5', on: '#03130f', bg: '#06100f', s1: '#0c1a18', s2: '#122421', s3: '#1a322e', line: '#22403b',
    av: ['🧘', '🍃', '🌿', '🪷', '🌊', '☯️', '🏔️', '🕊️'],
    titles: ['Restless Mind', 'Breather', 'Seeker', 'Steady Soul', 'Balanced', 'Zen Master', 'Enlightened', 'One With All'],
    w: { streak: 'calm streak', perfect: 'Perfect harmony 🪷', win: 'Balance restored', habits: 'Today’s practice' } },
  space: { n: 'Space Cadet', e: '🚀', ac: '#6ea8ff', on: '#020a1a', bg: '#05060f', s1: '#0c0f1d', s2: '#131828', s3: '#1c2237', line: '#252d48',
    av: ['🚀', '🪐', '👨‍🚀', '🌌', '🛸', '☄️', '🌙', '⭐'],
    titles: ['Ground Crew', 'Cadet', 'Pilot', 'Navigator', 'Commander', 'Star Captain', 'Galaxy Guardian', 'Cosmic Legend'],
    w: { streak: 'orbit streak', perfect: 'Mission accomplished 🚀', win: 'Launch successful', habits: 'Today’s mission' } },
};
THEMES.custom = { ...THEMES.classic, n: 'Custom', e: '🎨' };

export const themeOf = (member) => {
  const t = THEMES[member?.theme] || THEMES.classic;
  return member?.theme === 'custom' && /^#[0-9a-f]{6}$/i.test(member.color || '') ? { ...t, ac: member.color } : t;
};
export const colorOf = (member) => (/^#[0-9a-f]{6}$/i.test(member?.color || '') ? member.color : themeOf(member).ac);
